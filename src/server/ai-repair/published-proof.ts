import { aiStore } from "./runtime";
import { digest } from "./service";
import {
  fixtureHash,
  sourceHash,
  supportedSourceRuntime,
  SOURCE_RUNTIME_VERSION,
} from "./executor";
import { AI_MODEL } from "./config";
import type { StoredAiRun } from "./store";
import type { AiRepairVerification } from "@/lib/ai-repair/run-types";
import type { RepairFixture } from "@/lib/ai-repair/types";

function validExecution(
  value: AiRepairVerification | undefined,
  source: string,
  fixtures: RepairFixture[],
  sandboxId: string,
  passed: boolean,
): boolean {
  if (!value || !fixtures.length) return false;
  const execution = value.execution,
    receipt = execution?.receipt,
    expectedSource = sourceHash(source),
    expectedFixtures = fixtureHash(fixtures);
  if (
    !execution ||
    !receipt ||
    value.provider !== "Vercel Sandbox" ||
    execution.executionProvider !== "Vercel Sandbox" ||
    receipt.provider !== "Vercel Sandbox" ||
    value.sandboxId !== sandboxId ||
    receipt.sandboxId !== sandboxId ||
    !value.complete ||
    !receipt.completed ||
    receipt.exitCode !== 0 ||
    !supportedSourceRuntime(receipt.runtimeVersion) ||
    !/^[a-f0-9]{64}$/.test(receipt.runnerHash) ||
    [
      value.sourceHash,
      value.installedSourceHash,
      execution.sourceHash,
      execution.installedSourceHash,
      receipt.sourceHash,
      receipt.installedSourceHash,
    ].some((hash) => hash !== expectedSource) ||
    [value.fixtureHash, execution.fixtureHash, receipt.fixtureHash].some(
      (hash) => hash !== expectedFixtures,
    ) ||
    value.passed !== passed ||
    execution.passed !== passed ||
    execution.results.length !== fixtures.length ||
    execution.results.some(
      (result, index) => result.fixtureId !== fixtures[index].id,
    ) ||
    value.testsTotal <= 0 ||
    value.testsTotal !== value.checks.length ||
    value.testsPassed !== value.checks.filter((check) => check.passed).length ||
    value.testsFailed !== value.checks.filter((check) => !check.passed).length
  )
    return false;
  const checks = execution.results.flatMap((result) =>
    result.checks.map((check) => ({
      ...check,
      id: `${result.fixtureId}:${check.id}`,
    })),
  );
  if (
    checks.length !== value.testsTotal ||
    checks.some(
      (check, index) =>
        check.id !== value.checks[index].id ||
        check.passed !== value.checks[index].passed,
    )
  )
    return false;
  return passed
    ? value.testsFailed === 0 &&
        execution.results.every((result) => result.passed && !result.error)
    : value.testsFailed > 0;
}

/** Read-only validation of stored evidence; it does not execute source or call a provider. */
export function hasPublishedProofEvidence(record: StoredAiRun): boolean {
  const run = record.run,
    candidate = run.candidates.at(-1),
    frozen = run.certification,
    sandboxId = record.private.sandboxId;
  if (
    run.status !== "verified" ||
    record.private.nextAction !== "done" ||
    run.providerEvidence !== "observed" ||
    !sandboxId ||
    !/^nightshift-ai-[A-Za-z0-9_-]{1,100}$/.test(sandboxId) ||
    !candidate ||
    !frozen ||
    candidate.source === run.originalSource ||
    candidate.sourceHash !== sourceHash(candidate.source) ||
    frozen.candidateHash !== candidate.sourceHash ||
    record.private.candidateFrozenHash !== candidate.sourceHash ||
    frozen.fixtureHash !== fixtureHash(record.private.finalFixtures) ||
    !run.modelAttempts.some(
      (attempt) =>
        attempt.status === "completed" &&
        attempt.provider === "OpenAI" &&
        attempt.model === AI_MODEL &&
        typeof attempt.responseId === "string" &&
        /^resp_[A-Za-z0-9_-]{8,200}$/.test(attempt.responseId) &&
        attempt.toolActions.some((action) => action.name === "propose_patch"),
    )
  )
    return false;
  return (
    validExecution(
      run.baseline,
      run.originalSource,
      record.private.training,
      sandboxId,
      false,
    ) &&
    validExecution(
      candidate.verification,
      candidate.source,
      record.private.training,
      sandboxId,
      true,
    ) &&
    validExecution(
      run.finalVerification,
      candidate.source,
      record.private.finalFixtures,
      sandboxId,
      true,
    ) &&
    run.finalVerification?.sourceHash === frozen.candidateHash &&
    run.finalVerification.fixtureHash === frozen.fixtureHash
  );
}

/** Only an owner-configured, same-origin, live read-only share may appear in public readiness. */
export async function publishedProofUrl(): Promise<string | undefined> {
  try {
    const raw = process.env.NIGHTSHIFT_PUBLIC_PROOF_URL,
      appValue = process.env.APP_URL;
    if (!raw || !appValue || raw !== raw.trim() || /[?#\r\n\t]/.test(raw))
      return undefined;
    const app = new URL(appValue),
      proof = new URL(raw);
    if (
      app.username ||
      app.password ||
      app.search ||
      app.hash ||
      !(
        app.protocol === "https:" ||
        (app.protocol === "http:" &&
          ["localhost", "127.0.0.1"].includes(app.hostname))
      ) ||
      proof.origin !== app.origin ||
      proof.username ||
      proof.password ||
      proof.search ||
      proof.hash
    )
      return undefined;
    const match = /^\/share\/ai\/([A-Za-z0-9_-]{43})$/.exec(proof.pathname);
    if (!match) return undefined;
    const record = await aiStore.shared(digest(match[1]));
    return hasPublishedProofEvidence(record) &&
      record.run.finalVerification?.execution.receipt.runtimeVersion ===
        SOURCE_RUNTIME_VERSION
      ? proof.href
      : undefined;
  } catch {
    // Expired/revoked shares, missing setup and database errors must not affect readiness.
    return undefined;
  }
}
