#!/usr/bin/env node
/** Explicit cloud validation. Never invoked by a normal test run or application startup. */
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { loadPrivateEnvironment } from "./check-account-access";
import { accessPool, initializeAccessDatabase } from "../src/server/access-db";
import { getAuth } from "../src/server/auth";
import { finishAccess, getAccessUser, requireUser } from "../src/server/access";
import { AccessInvitations } from "../src/server/invitations";
import {
  AI_LIMITS,
  AI_MODEL,
  requireAiConfiguration,
} from "../src/server/ai-repair/config";
import {
  aiService,
  aiStore,
  startAiRun,
} from "../src/server/ai-repair/runtime";
import {
  fixtureHash,
  portableRuntimeFiles,
  sourceHash,
} from "../src/server/ai-repair/executor";
import { targetContract } from "../src/lib/ai-repair/contracts";
import type { StoredAiRun } from "../src/server/ai-repair/store";
import type {
  AiRepairInput,
  AiRepairReadiness,
  AiRepairVerification,
} from "../src/lib/ai-repair/run-types";
import { finalFixtures, newAiRun } from "../src/server/ai-repair/service";

export type CloudCanaryOptions = { contractId?: "payments" | "custom-json" };
/** Custom input is authored here; it does not select a built-in repair or starter handler. */
export function cloudCanaryInput(
  contractId: CloudCanaryOptions["contractId"] = "payments",
): AiRepairInput {
  if (contractId === "custom-json")
    return {
      contractId: "custom-json",
      source: `export async function handle(event, state, api) {\n  const first = event.items[0];\n  return { totalCents: first.unitPriceCents * first.quantity };\n}`,
      description:
        "Repair the supplied JSON handler to satisfy the declared weighted-item totals. Every item's quantity contributes to the result and item order must not change that result. Scope is limited to the supplied examples and declared order-independent relationship; no unspecified business rules are inferred.",
      examples: [
        {
          input: {
            items: [
              { unitPriceCents: 1299, quantity: 2 },
              { unitPriceCents: 450, quantity: 3 },
            ],
          },
          expected: { totalCents: 3948 },
        },
        {
          input: {
            items: [
              { unitPriceCents: 199, quantity: 5 },
              { unitPriceCents: 875, quantity: 1 },
              { unitPriceCents: 320, quantity: 2 },
            ],
          },
          expected: { totalCents: 2510 },
        },
      ],
      relations: ["order-independent"],
      validationExamples: [
        {
          input: {
            items: [
              { unitPriceCents: 100, quantity: 0 },
              { unitPriceCents: 37, quantity: 4 },
            ],
          },
          expected: { totalCents: 148 },
        },
      ],
    };
  check(contractId === "payments");
  const target = targetContract("payments");
  return {
    contractId: "payments",
    source: target.source,
    examples: target.examples,
    description:
      "Investigate the supplied payment handler using observed evidence. Preserve legitimate captures while preventing duplicate charges under retries, lost replies and independent customer identities.",
  };
}

const hash = (value: string) =>
  createHash("sha256").update(value).digest("hex");
const pause = (ms: number) =>
  new Promise((resolvePause) => setTimeout(resolvePause, ms));
function check(value: unknown): asserts value {
  if (!value)
    throw new Error("Cloud validation did not establish all required evidence");
}
function summary(value?: AiRepairVerification) {
  if (!value) return undefined;
  return {
    passed: value.passed,
    complete: value.complete,
    provider: value.provider,
    testsPassed: value.testsPassed,
    testsFailed: value.testsFailed,
    testsTotal: value.testsTotal,
    sourceHash: value.sourceHash,
    installedSourceHash: value.installedSourceHash,
    fixtureHash: value.fixtureHash,
    runnerHash: value.execution.receipt.runnerHash,
    sandboxId: value.sandboxId,
    runtimeVersion: value.execution.receipt.runtimeVersion,
  };
}
async function workflowStatus(executionId: string) {
  check(/^[A-Za-z0-9_-]{1,100}$/.test(executionId));
  const url = new URL(
    `/api/v1/executions/${encodeURIComponent(executionId)}`,
    process.env.N8N_BASE_URL!,
  );
  url.searchParams.set("includeData", "false");
  const response = await fetch(url, {
    headers: { "X-N8N-API-KEY": process.env.N8N_API_KEY! },
    redirect: "error",
    signal: AbortSignal.timeout(10_000),
  });
  check(response.ok);
  const body = (await response.json()) as {
    id?: string | number;
    status?: string;
    finished?: boolean;
  };
  check(String(body.id) === executionId);
  return { status: body.status ?? "unknown", finished: body.finished === true };
}

/** One real, charged, account-owned n8n run. No injected model or execution implementation. */
export async function runAiCloudCanary(
  confirmation: "actual-ai-cloud" | "actual-cloud",
  options: CloudCanaryOptions = {},
) {
  check(confirmation === "actual-ai-cloud" || confirmation === "actual-cloud");
  const input = cloudCanaryInput(options.contractId),
    plan = newAiRun(input, "canary-plan", "canary-owner", "canary-reservation"),
    initialFixtureCount = plan.private.training.length,
    finalFixtureCount = finalFixtures(plan, 0).length,
    label =
      input.contractId === "custom-json"
        ? "Custom weighted-item total"
        : "Payment retry idempotency";
  loadPrivateEnvironment();
  requireAiConfiguration(true);
  check(
    process.env.NIGHTSHIFT_AI_REPAIR_ENABLED !== "true" &&
      process.env.N8N_API_KEY,
  );
  check(
    AI_LIMITS.attempts <= 6 &&
      AI_LIMITS.attemptMicros * AI_LIMITS.attempts <= 180_000,
  );
  const origin = new URL(process.env.BETTER_AUTH_URL || process.env.APP_URL!)
    .origin;
  const readinessResponse = await fetch(
    new URL("/api/ai-runs/status", origin),
    {
      redirect: "error",
      signal: AbortSignal.timeout(15_000),
    },
  );
  check(readinessResponse.ok);
  const readiness = (await readinessResponse.json()) as AiRepairReadiness;
  check(
    readiness.configured && !readiness.enabled && readiness.model === AI_MODEL,
  );
  const auth = getAuth();
  check(auth);
  await initializeAccessDatabase();
  const tag = randomUUID(),
    invitationId = randomUUID(),
    email = `nightshift-cloud-canary-${tag}@example.invalid`,
    password = randomBytes(32).toString("base64url"),
    directory = resolve(process.cwd(), ".local-data", "cloud-validation", tag),
    accountFile = resolve(directory, "private-account.json"),
    evidenceFile = resolve(directory, "redacted-evidence.json");
  let userId: string | undefined,
    cookie = "",
    admissionAttempted = false,
    completed = false,
    record: StoredAiRun | undefined,
    workflowExecutionId: string | undefined,
    workflow: { status: string; finished: boolean } | undefined;
  const request = (path: string, body?: unknown) =>
    new Request(origin + path, {
      method: body === undefined ? "GET" : "POST",
      headers: {
        origin,
        ...(cookie ? { cookie } : {}),
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  await mkdir(directory, { recursive: true, mode: 0o700 });
  try {
    const signup = await auth.handler(
      request("/api/auth/sign-up/email", {
        name: "Synthetic cloud validation",
        email,
        password,
      }),
    );
    check(signup.ok);
    const body = (await signup.json()) as {
      user?: { id?: string; emailVerified?: boolean };
    };
    check(body.user?.id && body.user.emailVerified === false);
    userId = body.user.id;
    cookie = signup.headers
      .getSetCookie()
      .map((value) => value.split(";", 1)[0])
      .join("; ");
    check(cookie);
    await writeFile(
      accountFile,
      JSON.stringify(
        { userId, email, password, createdAt: new Date().toISOString() },
        null,
        2,
      ),
      { flag: "wx", mode: 0o600 },
    );
    const invite = await new AccessInvitations(
      accessPool(),
      process.env.BETTER_AUTH_SECRET!,
      undefined,
      () => invitationId,
    ).create(email, 1);
    const account = await getAccessUser(request("/api/access"));
    check(account?.id === userId);
    await new AccessInvitations(accessPool()).redeem(account, invite.code);
    const approved = await requireUser(request("/api/access"));
    check(approved.id === userId);
    const deployedAccess = await fetch(new URL("/api/access", origin), {
      headers: { cookie },
      redirect: "error",
      signal: AbortSignal.timeout(15_000),
    });
    check(deployedAccess.ok);
    const deployedAccount = (await deployedAccess.json()) as {
      user?: { id?: string };
      approved?: boolean;
      configured?: boolean;
      authMethod?: string;
    };
    check(
      deployedAccount.user?.id === userId &&
        deployedAccount.approved === true &&
        deployedAccount.configured === true &&
        deployedAccount.authMethod === "email-password",
    );
    admissionAttempted = true;
    const started = await startAiRun(input, approved.id, randomUUID());
    check(!started.reused);
    const deadline = Date.now() + AI_LIMITS.runMs + 60_000;
    let lastProgress = "";
    while (Date.now() < deadline) {
      record = await aiStore.read(started.run.id, userId);
      const progress = `${record.revision}:${record.run.currentStage}:${record.run.status}`;
      if (progress !== lastProgress) {
        console.info(
          JSON.stringify({
            mode: "cloud-validation-progress",
            stage: record.run.currentStage,
            status: record.run.status,
            revision: record.revision,
          }),
        );
        lastProgress = progress;
      }
      if (record.private.nextAction === "done") break;
      await pause(3_000);
    }
    check(record && record.private.nextAction === "done");
    record.run.modelAttempts = await aiStore.attempts(record.run.id);
    const workflowRow = await accessPool().query<{
      workflow_execution_id: string | null;
    }>(
      "SELECT workflow_execution_id FROM ns_ai_runs WHERE id=$1 AND owner_id=$2",
      [record.run.id, userId],
    );
    workflowExecutionId =
      workflowRow.rows[0]?.workflow_execution_id ?? undefined;
    check(workflowExecutionId);
    for (let i = 0; i < 6; i++) {
      workflow = await workflowStatus(workflowExecutionId);
      if (workflow.status === "success" && workflow.finished) break;
      await pause(3_000);
    }
    check(workflow?.status === "success" && workflow.finished);
    check(
      record.run.status === "verified" &&
        record.run.contractId === input.contractId,
    );
    check(
      record.private.training.length === initialFixtureCount &&
        record.run.baseline?.execution.results.length === initialFixtureCount,
    );
    const candidate = record.run.candidates.at(-1),
      final = record.run.finalVerification,
      frozen = record.run.certification;
    check(
      candidate &&
        candidate.source !== record.run.originalSource &&
        sourceHash(candidate.source) === candidate.sourceHash,
    );
    check(
      record.run.baseline?.testsFailed &&
        record.run.baseline.provider === "Vercel Sandbox",
    );
    check(
      candidate.verification?.passed &&
        candidate.verification.complete &&
        candidate.verification.provider === "Vercel Sandbox",
    );
    check(
      final?.passed &&
        final.complete &&
        final.testsTotal > 0 &&
        final.testsFailed === 0 &&
        final.provider === "Vercel Sandbox",
    );
    check(
      frozen &&
        final.sourceHash === candidate.sourceHash &&
        final.installedSourceHash === candidate.sourceHash &&
        frozen.candidateHash === candidate.sourceHash,
    );
    check(
      final.fixtureHash === frozen.fixtureHash &&
        fixtureHash(record.private.finalFixtures) === frozen.fixtureHash,
    );
    check(
      record.private.finalFixtures.length === finalFixtureCount &&
        record.private.finalFixtures.every(
          (fixture) => fixture.provenance === "withheld",
        ),
    );
    const sandboxId = record.private.sandboxId;
    check(sandboxId && record.run.providerEvidence === "observed");
    const receipts = [
      record.run.baseline,
      ...record.run.experiments.map((experiment) => experiment.verification),
      ...record.run.candidates.flatMap((item) => [
        item.verification,
        item.certification,
      ]),
      final,
    ].filter((value): value is AiRepairVerification => Boolean(value));
    const runtime = await portableRuntimeFiles();
    const runnerHash = hash(
      JSON.stringify(
        [...runtime].map(([name, content]) => [name, hash(content)]),
      ),
    );
    check(
      receipts.every(
        (value) =>
          value.provider === "Vercel Sandbox" &&
          value.sandboxId === sandboxId &&
          value.execution.executionProvider === "Vercel Sandbox" &&
          value.execution.receipt.provider === "Vercel Sandbox" &&
          value.execution.receipt.sandboxId === sandboxId &&
          value.execution.receipt.runnerHash === runnerHash &&
          value.execution.receipt.completed &&
          value.execution.receipt.exitCode === 0 &&
          value.sourceHash === value.installedSourceHash,
      ),
    );
    const attempts = record.run.modelAttempts;
    check(
      attempts.length > 0 &&
        attempts.length <= 6 &&
        attempts.reduce((sum, attempt) => sum + attempt.chargedMicros, 0) <=
          180_000,
    );
    check(
      attempts.some(
        (attempt) =>
          attempt.status === "completed" &&
          attempt.provider === "OpenAI" &&
          attempt.model === AI_MODEL &&
          Boolean(attempt.responseId),
      ),
    );
    check(
      attempts.some(
        (attempt) =>
          attempt.status === "completed" &&
          attempt.toolActions.some((action) => action.name === "propose_patch"),
      ),
    );
    const charges = await accessPool().query<{ resource: string }>(
      "SELECT resource FROM ns_access_charges WHERE reservation_id=$1 AND user_id=$2 ORDER BY resource",
      [record.reservationId, userId],
    );
    check(
      charges.rows.length === 2 &&
        charges.rows[0].resource === "ai" &&
        charges.rows[1].resource === "sandbox",
    );
    const budget = await accessPool().query<{ charged_micros: string }>(
      "SELECT charged_micros FROM ns_ai_model_budget WHERE id='validation-v1'",
    );
    check(
      Number(budget.rows[0]?.charged_micros) <= AI_LIMITS.totalMicros &&
        Number(budget.rows[0]?.charged_micros) >=
          attempts.reduce((sum, attempt) => sum + attempt.chargedMicros, 0),
    );
    completed = true;
  } finally {
    const cleanupErrors: string[] = [];
    let sessionsCleared = false;
    if (admissionAttempted && userId) {
      try {
        // startAiRun may fail after reservation but before returning its server-generated identity.
        if (!record) record = (await aiStore.list(userId))[0];
        if (record) {
          if (record.private.nextAction !== "done")
            record = await aiStore.terminate(
              record.run.id,
              "failed",
              "Cloud validation ended without all required proof.",
              userId,
            );
          await aiService.stop(record);
          await finishAccess(
            record.reservationId,
            record.run.status === "verified" ? "completed" : "failed",
          );
          record.run.modelAttempts = await aiStore.attempts(record.run.id);
        }
      } catch {
        cleanupErrors.push("run-finalization");
      }
    }
    if (cookie)
      await auth
        .handler(request("/api/auth/sign-out", {}))
        .catch(() => undefined);
    if (userId) {
      try {
        await accessPool().query(
          "DELETE FROM ns_auth_sessions WHERE user_id=$1",
          [userId],
        );
        sessionsCleared = true;
      } catch {
        cleanupErrors.push("session-revocation");
      }
      if (!admissionAttempted) {
        try {
          await accessPool().query(
            "DELETE FROM ns_auth_users WHERE id=$1 AND email=$2",
            [userId, email],
          );
          await accessPool().query(
            "DELETE FROM ns_access_invites WHERE id=$1",
            [invitationId],
          );
          await rm(accountFile, { force: true });
        } catch {
          cleanupErrors.push("unused-account-cleanup");
        }
      }
    }
    if (cleanupErrors.length) completed = false;
    const attempts = record?.run.modelAttempts ?? [];
    await writeFile(
      evidenceFile,
      JSON.stringify(
        {
          passed: completed,
          mode: "actual-ai-cloud-validation",
          contractId: input.contractId,
          label,
          scope: plan.run.scope,
          declaredExampleCount: input.examples?.length ?? 0,
          declaredRelations: input.relations ?? [],
          expectedInitialFixtureCount: initialFixtureCount,
          expectedFinalFixtureCount: finalFixtureCount,
          initialFixtureCount: record?.private.training.length ?? 0,
          finalFixtureCount: record?.private.finalFixtures.length ?? 0,
          runId: record?.run.id,
          status: record?.run.status ?? "not-started",
          model: AI_MODEL,
          rolloutEnabledByCanary: false,
          cloudCertificateEstablished: completed,
          workflow: { executionId: workflowExecutionId, ...workflow },
          sandboxId: record?.private.sandboxId,
          baseline: summary(record?.run.baseline),
          originalSourceHash: record
            ? sourceHash(record.run.originalSource)
            : undefined,
          candidates:
            record?.run.candidates.map((candidate) => ({
              sourceHash: candidate.sourceHash,
              sourceCharacters: candidate.source.length,
              diagnostic: summary(candidate.verification),
              final: summary(candidate.certification),
            })) ?? [],
          final: summary(record?.run.finalVerification),
          modelAttempts: attempts.map((attempt) => ({
            id: attempt.id,
            provider: attempt.provider,
            model: attempt.model,
            status: attempt.status,
            responseIdPresent: Boolean(attempt.responseId),
            responseIdHash: attempt.responseId
              ? hash(attempt.responseId)
              : undefined,
            inputTokens: attempt.inputTokens,
            outputTokens: attempt.outputTokens,
            chargedMicros: attempt.chargedMicros,
            toolNames: attempt.toolActions.map((action) => action.name),
          })),
          chargedMicros: attempts.reduce(
            (sum, attempt) => sum + attempt.chargedMicros,
            0,
          ),
          retainedSyntheticAccount: admissionAttempted && Boolean(userId),
          sessionsCleared,
          chargedQuotaRowsRetained: admissionAttempted,
          modelBudgetNeverReset: true,
          cleanupErrors,
          observedAt: new Date().toISOString(),
        },
        null,
        2,
      ),
      { flag: "wx", mode: 0o600 },
    );
  }
  return {
    passed: completed,
    mode: "actual-ai-cloud-validation",
    contractId: input.contractId,
    label,
    evidenceFile,
    rolloutEnabledByCanary: false,
  };
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  if (!process.argv.includes("--canary"))
    console.log(
      "Explicit paid cloud validation: node --import tsx scripts/check-ai-cloud.ts --canary [--custom]. Requires deployed routes and published n8n workflow. Up to six actual model requests ($0.18 allowance), one Vercel Sandbox VM. Never enables rollout or resets charges.",
    );
  else
    try {
      const report = await runAiCloudCanary("actual-ai-cloud", {
        contractId: process.argv.includes("--custom")
          ? "custom-json"
          : "payments",
      });
      console.log(JSON.stringify(report));
      if (!report.passed) process.exitCode = 1;
    } catch {
      console.error(
        JSON.stringify({
          passed: false,
          mode: "actual-ai-cloud-validation",
          error:
            "Cloud evidence was not established. No automatic retry or budget reset was performed.",
        }),
      );
      process.exitCode = 1;
    } finally {
      if (process.env.DATABASE_URL) await accessPool().end();
    }
}
