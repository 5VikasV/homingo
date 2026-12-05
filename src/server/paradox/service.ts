import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { createHash } from "node:crypto";
import type { ScenarioId } from "@/lib/types";
import type {
  SandboxVerification,
  SandboxVerificationResponse,
} from "@/lib/paradox/isolation-types";
import { runParadoxCore } from "@/lib/paradox/engine";
import {
  buildPassportFiles,
  passportTestCount,
  type PassportKernelSources,
} from "@/lib/paradox/passport-build";
import type { ParadoxReport } from "@/lib/paradox/types";
import { IsolationError, type IsolationConfig } from "./config";
import { IsolationQuota } from "./quota";
import { N8nIsolationQuotaStore } from "./store";
import { runTrustedSandbox } from "./sandbox-runner";

export async function readPassportKernels(): Promise<PassportKernelSources> {
  const [checkout, commerce, oracle] = await Promise.all([
    readFile(join(process.cwd(), "public/replay-runtime.mjs"), "utf8"),
    readFile(join(process.cwd(), "public/paradox-commerce.mjs"), "utf8"),
    readFile(join(process.cwd(), "public/paradox-oracle.mjs"), "utf8"),
  ]);
  return { checkout, commerce, oracle };
}

export interface IsolationDependencies {
  quota: IsolationQuota;
  kernels?: typeof readPassportKernels;
  report?: typeof runParadoxCore;
  execute?: typeof runTrustedSandbox;
}

function validateCached(
  verification: SandboxVerification,
  report: ParadoxReport,
  sources: Record<string, string>,
) {
  if (
    verification.provider !== "Vercel Sandbox" ||
    verification.scope !== "isolated-reference-execution" ||
    verification.scenario !== report.scenario ||
    verification.seed !== report.seed ||
    verification.configurationHash !== report.configHash ||
    verification.modelVersion !== report.modelVersion ||
    verification.oracleVersion !== report.oracleVersion ||
    verification.runtimeVersion !== report.runtimeVersion ||
    !Number.isFinite(Date.parse(verification.completedAt)) ||
    !/^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/.test(verification.sandboxId) ||
    Object.entries(sources).some(
      ([name, hash]) => verification.sourceHashes[name] !== hash,
    ) ||
    (verification.status === "passed" &&
      (!verification.complete ||
        verification.exitCode !== 0 ||
        verification.testsFailed !== 0 ||
        verification.testsPassed !== passportTestCount(report)))
  )
    throw new IsolationError(
      502,
      "ISOLATION_RECEIPT_MISMATCH",
      "The retained isolated receipt does not match this execution corpus.",
    );
}

export async function performIsolatedVerification(
  scenario: ScenarioId,
  seed: number,
  config: IsolationConfig,
  dependencies: IsolationDependencies = {
    quota: new IsolationQuota(new N8nIsolationQuotaStore(config)),
  },
): Promise<SandboxVerificationResponse> {
  const report = await (dependencies.report ?? runParadoxCore)(scenario, seed, {
    maxMs: 15_000,
  });
  if (report.status !== "complete")
    throw new IsolationError(
      409,
      "INVESTIGATION_INCOMPLETE",
      "The bounded investigation did not finish. No isolated execution was started.",
    );
  const bundle = await buildPassportFiles(
    report,
    await (dependencies.kernels ?? readPassportKernels)(),
    undefined,
    { includeTraces: false },
  );
  const key = createHash("sha256")
    .update(
      JSON.stringify({
        scenario,
        seed,
        modelVersion: report.modelVersion,
        runtimeVersion: report.runtimeVersion,
        configHash: report.configHash,
        sourceHashes: bundle.sourceHashes,
      }),
    )
    .digest("hex");
  const reservation = await dependencies.quota.reserve(key);
  if (reservation.reused) {
    validateCached(reservation.verification, report, bundle.sourceHashes);
    return { verification: reservation.verification, reused: true };
  }
  let verification: SandboxVerification;
  try {
    verification = await (dependencies.execute ?? runTrustedSandbox)(
      report,
      bundle.files,
      bundle.sourceHashes,
      config,
    );
    validateCached(verification, report, bundle.sourceHashes);
  } catch {
    const message =
      "The isolated provider execution could not finish. No passing Sandbox result was recorded.";
    await dependencies.quota.finish(reservation, { error: message });
    throw new IsolationError(502, "SANDBOX_EXECUTION_UNAVAILABLE", message);
  }
  await dependencies.quota.finish(reservation, { verification });
  return { verification, reused: false };
}
