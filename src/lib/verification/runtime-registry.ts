import * as current from "../../../public/replay-runtime.mjs";
import * as archivedV2 from "../../../public/replay-runtime-v2.mjs";
import type { PolicySpec, ReplayResult, WorkloadSuite } from "./types";

export interface ReplayRuntime {
  version: string;
  assetPath: string;
  evaluate(suite: WorkloadSuite, policy: PolicySpec): ReplayResult;
  policySource(policy: PolicySpec): string;
}

export class UnsupportedRuntimeError extends Error {
  constructor(public readonly runtimeVersion: string) {
    super(
      `The recorded runtime ${runtimeVersion} is not available in this build.`,
    );
    this.name = "UnsupportedRuntimeError";
  }
}

// Old receipts must execute their recorded kernel, rather than acquiring the
// semantics of whichever release happens to be deployed when they are opened.
const runtimes = new Map<string, ReplayRuntime>([
  [
    archivedV2.RUNTIME_VERSION,
    {
      version: archivedV2.RUNTIME_VERSION,
      assetPath: "/replay-runtime-v2.mjs",
      evaluate(suite, policy) {
        if (suite.execution || policy.executionPolicy)
          throw new Error(
            "This execution configuration requires a newer runtime.",
          );
        return archivedV2.evaluateKernel(suite, policy) as ReplayResult;
      },
      policySource: archivedV2.policySource,
    },
  ],
  [
    current.RUNTIME_VERSION,
    {
      version: current.RUNTIME_VERSION,
      assetPath: "/replay-runtime.mjs",
      evaluate: (suite, policy) =>
        current.evaluateKernel(suite, policy) as ReplayResult,
      policySource: current.policySource,
    },
  ],
]);

export function supportsRuntime(version: string): boolean {
  return runtimes.has(version);
}

export function runtimeFor(version = current.RUNTIME_VERSION): ReplayRuntime {
  const runtime = runtimes.get(version);
  if (!runtime) throw new UnsupportedRuntimeError(version);
  return runtime;
}

export const supportedRuntimeVersions = [...runtimes.keys()];
