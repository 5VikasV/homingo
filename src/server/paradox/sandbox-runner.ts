import { Sandbox } from "@vercel/sandbox";
import { randomUUID } from "node:crypto";
import type { ParadoxReport } from "@/lib/paradox/types";
import type { SandboxVerification } from "@/lib/paradox/isolation-types";
import { passportTestCount } from "@/lib/paradox/passport-build";
import {
  ISOLATION_LIMITS,
  IsolationError,
  sandboxCredentials,
  type IsolationConfig,
} from "./config";

export interface SandboxVM {
  name: string;
  writeFiles(
    files: { path: string; content: Buffer }[],
    opts?: { signal?: AbortSignal },
  ): Promise<void>;
  runCommand(
    command: string,
    args: string[],
    opts: { signal?: AbortSignal; timeoutMs?: number },
  ): Promise<{
    exitCode: number;
    stdout(): Promise<string>;
    stderr(): Promise<string>;
  }>;
  stop(opts?: { signal?: AbortSignal }): Promise<unknown>;
}
export type SandboxFactory = (
  options: Parameters<typeof Sandbox.create>[0],
) => Promise<SandboxVM>;

export async function runTrustedSandbox(
  report: ParadoxReport,
  files: ReadonlyMap<string, string>,
  sourceHashes: Record<string, string>,
  config: IsolationConfig,
  factory: SandboxFactory = (options) => Sandbox.create(options),
): Promise<SandboxVerification> {
  const signal = AbortSignal.timeout(75_000);
  let sandbox: SandboxVM | undefined;
  try {
    sandbox = await factory({
      ...sandboxCredentials(config),
      name: `nightshift-paradox-${randomUUID()}`,
      image: "vercel/sandbox/node:26",
      persistent: false,
      timeout: ISOLATION_LIMITS.timeoutMs,
      resources: { vcpus: 1 },
      networkPolicy: "deny-all",
      signal,
    });
    const required = [
      "replay-runtime.mjs",
      "paradox-commerce.mjs",
      "paradox-oracle.mjs",
      "fixtures.json",
      "regression.test.mjs",
    ];
    if (required.some((name) => !files.has(name)))
      throw new Error("Trusted regression files are incomplete.");
    await sandbox.writeFiles(
      required.map((path) => ({
        path,
        content: Buffer.from(files.get(path)!, "utf8"),
      })),
      { signal },
    );
    const command = await sandbox.runCommand(
      "node",
      [
        "--test",
        "--test-isolation=none",
        "--test-reporter=tap",
        "regression.test.mjs",
      ],
      { signal, timeoutMs: 45_000 },
    );
    const [output, errors] = await Promise.all([
      command.stdout(),
      command.stderr(),
    ]);
    const count = (name: string) =>
      Number(
        output.match(new RegExp(`^# ${name} (\\d+)\\s*$`, "m"))?.[1] ?? -1,
      );
    const testsPassed = Math.max(0, count("pass")),
      testsFailed = Math.max(0, count("fail"));
    const complete =
      count("tests") === passportTestCount(report) &&
      testsPassed + testsFailed === count("tests");
    const passed =
      command.exitCode === 0 &&
      complete &&
      testsPassed > 0 &&
      testsFailed === 0;
    return {
      provider: "Vercel Sandbox",
      status: passed ? "passed" : "failed",
      scenario: report.scenario,
      seed: report.seed,
      modelVersion: report.modelVersion,
      oracleVersion: report.oracleVersion,
      runtimeVersion: report.runtimeVersion,
      configurationHash: report.configHash,
      sourceHashes,
      completedAt: new Date().toISOString(),
      sandboxId: sandbox.name,
      exitCode: command.exitCode,
      complete,
      testsPassed,
      testsFailed,
      stdout:
        `${output}${errors ? `\n${errors}` : ""}${!complete ? "\nThe process did not report the complete expected test corpus." : ""}`.slice(
          -8000,
        ),
      scope: "isolated-reference-execution",
    };
  } catch {
    throw new IsolationError(
      502,
      "SANDBOX_EXECUTION_UNAVAILABLE",
      "The isolated provider execution could not finish. No passing Sandbox result was recorded.",
    );
  } finally {
    await sandbox
      ?.stop({ signal: AbortSignal.timeout(5_000) })
      .catch(() => undefined);
  }
}
