#!/usr/bin/env node
/** Explicit paid model validation. Execution stays local and cannot produce a cloud certificate. */
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { loadPrivateEnvironment } from "./check-account-access";
import { accessPool, initializeAccessDatabase } from "../src/server/access-db";
import { getAuth } from "../src/server/auth";
import {
  getAccessUser,
  requireUser,
  reserveAccess,
  finishAccess,
} from "../src/server/access";
import { AccessInvitations } from "../src/server/invitations";
import { AI_LIMITS, AI_MODEL } from "../src/server/ai-repair/config";
import {
  AiRunStore,
  descriptor,
  type StoredAiRun,
} from "../src/server/ai-repair/store";
import { AiRepairService, newAiRun } from "../src/server/ai-repair/service";
import { sourceHash } from "../src/server/ai-repair/executor";
import { targetContract } from "../src/lib/ai-repair/contracts";
import { createLocalSourceRunner } from "../tests/helpers/ai-source-runner";
import type { AiRepairVerification } from "../src/lib/ai-repair/run-types";

function check(value: unknown): asserts value {
  if (!value)
    throw new Error(
      "Actual-model local validation did not establish all required evidence",
    );
}
const hash = (value: string) =>
  createHash("sha256").update(value).digest("hex");
function verificationSummary(value?: AiRepairVerification) {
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
  };
}

/** Never called by ordinary tests. The explicit opt-in permits at most one charged run. */
export async function runActualModelLocalCanary(
  confirmation: "actual-model-local",
) {
  check(confirmation === "actual-model-local");
  loadPrivateEnvironment();
  const auth = getAuth();
  check(auth && process.env.OPENAI_API_KEY);
  check(
    AI_LIMITS.attempts <= 6 &&
      AI_LIMITS.attemptMicros * AI_LIMITS.attempts <= 180_000,
  );
  await initializeAccessDatabase();
  const id = randomUUID(),
    email = `nightshift-model-canary-${id}@example.invalid`,
    password = randomBytes(32).toString("base64url"),
    invitationId = randomUUID(),
    directory = resolve(process.cwd(), ".local-data", "model-validation", id),
    accountFile = resolve(directory, "private-account.json"),
    evidenceFile = resolve(directory, "redacted-evidence.json"),
    origin = new URL(process.env.BETTER_AUTH_URL || process.env.APP_URL!)
      .origin,
    local = createLocalSourceRunner(),
    store = new AiRunStore();
  let userId: string | undefined,
    reservationId: string | undefined,
    cookie = "",
    completed = false,
    record: StoredAiRun | undefined;
  const request = (path: string, body?: unknown, session = cookie) =>
    new Request(origin + path, {
      method: body === undefined ? "GET" : "POST",
      headers: {
        origin,
        ...(session ? { cookie: session } : {}),
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  await mkdir(directory, { recursive: true, mode: 0o700 });
  try {
    const signup = await auth.handler(
      request("/api/auth/sign-up/email", {
        name: "Synthetic model validation",
        email,
        password,
      }),
    );
    check(signup.ok);
    const signupBody = (await signup.json()) as {
      user?: { id?: string; emailVerified?: boolean };
    };
    check(signupBody.user?.id && signupBody.user.emailVerified === false);
    userId = signupBody.user.id;
    cookie = signup.headers
      .getSetCookie()
      .map((value) => value.split(";", 1)[0])
      .join("; ");
    check(cookie);
    // Keep the synthetic account privately so its charged admission and durable proof retain an owner.
    await writeFile(
      accountFile,
      JSON.stringify(
        { userId, email, password, createdAt: new Date().toISOString() },
        null,
        2,
      ),
      { flag: "wx", mode: 0o600 },
    );
    const invitation = await new AccessInvitations(
      accessPool(),
      process.env.BETTER_AUTH_SECRET!,
      undefined,
      () => invitationId,
    ).create(email, 1);
    const user = await getAccessUser(request("/api/access"));
    check(user?.id === userId);
    await new AccessInvitations(accessPool()).redeem(user, invitation.code);
    check((await requireUser(request("/api/access"))).id === userId);
    const reservation = await reserveAccess({
      userId,
      resource: "ai",
      key: `actual-model-local:${id}`,
      runId: id,
    });
    reservationId = reservation.id;
    check(!reservation.reused);
    const target = targetContract("payments");
    record = await store.create(
      newAiRun(
        {
          contractId: "payments",
          source: target.source,
          examples: target.examples,
          description:
            "Investigate the supplied payment handler using the observed failure. Preserve legitimate captures while preventing duplicate charges under retries, lost replies and independent customer identities.",
        },
        id,
        userId,
        reservationId,
      ),
    );
    const service = new AiRepairService({
      store,
      // This is the real portable SES runner. Its receipt explicitly says local-process.
      session: async () => ({
        sandboxId: `local-model-canary-${id}`,
        runner: local.runner,
        stop: local.cleanup,
      }),
      finish: finishAccess,
    });
    let next = descriptor(record);
    for (let steps = 0; steps < 48 && next.action !== "done"; steps++) {
      next = await service.advance(id, next.action, next.revision);
    }
    check(next.action === "done");
    record = await store.read(id, userId);
    record.run.modelAttempts = await store.attempts(id);
    const attempts = record.run.modelAttempts,
      candidate = record.run.candidates.at(-1);
    check(record.run.baseline && record.run.baseline.testsFailed > 0);
    check(attempts.length > 0 && attempts.length <= 6);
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
      attempts.reduce((sum, attempt) => sum + attempt.chargedMicros, 0) <=
        180_000,
    );
    check(
      candidate &&
        candidate.source !== record.run.originalSource &&
        candidate.sourceHash === sourceHash(candidate.source),
    );
    check(
      candidate.verification?.passed &&
        candidate.verification.complete &&
        candidate.verification.provider === "local-process",
    );
    check(
      record.run.finalVerification?.passed &&
        record.run.finalVerification.complete &&
        record.run.finalVerification.provider === "local-process",
    );
    // A real model and passing local checks still do not establish a cloud-backed certificate.
    check(
      record.run.status === "rejected" && record.private.nextAction === "done",
    );
    completed = true;
  } finally {
    const cleanupErrors: string[] = [];
    let sessionsCleared = false;
    if (reservationId) {
      if (!completed) {
        try {
          record = await store.terminate(
            id,
            "failed",
            "Local model validation did not establish its required evidence.",
            userId,
          );
        } catch {
          /* May precede durable run creation. */
        }
      }
      try {
        await finishAccess(reservationId, completed ? "completed" : "failed");
      } catch {
        cleanupErrors.push("access-finalization");
      }
      if (record) {
        try {
          record.run.modelAttempts = await store.attempts(id);
        } catch {
          cleanupErrors.push("durable-usage-read");
        }
      }
    }
    try {
      await local.cleanup();
    } catch {
      cleanupErrors.push("local-runtime-cleanup");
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
      if (!reservationId) {
        // No paid admission occurred. Remove only this unused synthetic account and invitation.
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
    const evidence = {
      passed: completed,
      mode: "actual-model-local-validation",
      runId: id,
      model: AI_MODEL,
      executionProvider: "local-process",
      cloudCertificateEstablished: false,
      workflowProviderCalled: false,
      sandboxProviderCalled: false,
      status: record?.run.status ?? "not-started",
      chargedMicros: attempts.reduce(
        (sum, attempt) => sum + attempt.chargedMicros,
        0,
      ),
      modelAttempts: attempts.map((attempt) => ({
        id: attempt.id,
        status: attempt.status,
        provider: attempt.provider,
        model: attempt.model,
        responseIdPresent: Boolean(attempt.responseId),
        responseIdHash: attempt.responseId
          ? hash(attempt.responseId)
          : undefined,
        inputTokens: attempt.inputTokens,
        outputTokens: attempt.outputTokens,
        chargedMicros: attempt.chargedMicros,
        toolNames: attempt.toolActions.map((action) => action.name),
      })),
      originalSourceHash: record
        ? sourceHash(record.run.originalSource)
        : undefined,
      baseline: verificationSummary(record?.run.baseline),
      candidates:
        record?.run.candidates.map((candidate) => ({
          sourceHash: candidate.sourceHash,
          sourceCharacters: candidate.source.length,
          diagnostic: verificationSummary(candidate.verification),
          final: verificationSummary(candidate.certification),
        })) ?? [],
      final: verificationSummary(record?.run.finalVerification),
      retainedSyntheticAccount: Boolean(reservationId && userId),
      sessionsCleared,
      cleanupErrors,
      chargedQuotaRowsRetained: Boolean(reservationId),
      modelBudgetNeverReset: true,
      observedAt: new Date().toISOString(),
    };
    await writeFile(evidenceFile, JSON.stringify(evidence, null, 2), {
      flag: "wx",
      mode: 0o600,
    });
  }
  return {
    passed: completed,
    executionProvider: "local-process",
    cloudCertificateEstablished: false,
    workflowProviderCalled: false,
    sandboxProviderCalled: false,
    evidenceFile,
  };
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  if (!process.argv.includes("--canary"))
    console.log(
      "Explicit paid local validation: node --import tsx scripts/check-ai-model-local.ts --canary. Up to six actual model requests ($0.18 reserved); no n8n or Vercel Sandbox request. Normal tests never run this.",
    );
  else
    try {
      const report = await runActualModelLocalCanary("actual-model-local");
      console.log(JSON.stringify(report));
      if (!report.passed) process.exitCode = 1;
    } catch {
      console.error(
        JSON.stringify({
          passed: false,
          mode: "actual-model-local-validation",
          error:
            "Required evidence was not established. Inspect the private redacted artifact; no retry or budget reset was performed.",
        }),
      );
      process.exitCode = 1;
    } finally {
      if (process.env.DATABASE_URL) await accessPool().end();
    }
}
