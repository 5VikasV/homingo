import type { ScenarioId } from "../types";
import { runCampaignCore, minimizeFailureCore } from "./campaign-core";
import { runDiscoveryCore, generateDiscoverySuites } from "./discovery";
import { RUNTIME_VERSION } from "../../../public/replay-runtime.mjs";
import { sha256 } from "./evaluate";
import { policySource } from "./policies";
import type {
  CampaignOptions,
  CampaignResult,
  FailureWitness,
  PolicySpec,
  ReductionOptions,
  StressCell,
  WorkloadSuite,
  ExecutionBranch,
  ExplorationOptions,
  ExplorationResult,
} from "./types";

type WorkerResponse =
  | {
      type: "progress";
      cell: StressCell | ExecutionBranch;
      completed: number;
      total: number;
    }
  | {
      type: "result";
      result: CampaignResult | FailureWitness | ExplorationResult;
    }
  | { type: "error"; message: string; name: string };

function workerJob<T, P extends StressCell | ExecutionBranch = StressCell>(
  payload: unknown,
  signal?: AbortSignal,
  onProgress?: (cell: P, completed: number, total: number) => void,
  maxMs = 5000,
  interrupted?: (
    status: "cancelled" | "budget-exceeded",
    cells: P[],
    durationMs: number,
  ) => Promise<T>,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const started = performance.now();
    const cells: P[] = [];
    let settled = false;
    const worker = new Worker(
      new URL("../../workers/verification.worker.ts", import.meta.url),
      { type: "module" },
    );
    const cleanup = () => {
      signal?.removeEventListener("abort", cancel);
      clearTimeout(deadline);
      worker.terminate();
    };
    const stop = (status: "cancelled" | "budget-exceeded") => {
      if (settled) return;
      settled = true;
      cleanup();
      if (interrupted) {
        interrupted(status, cells, performance.now() - started).then(
          resolve,
          reject,
        );
      } else {
        reject(
          status === "cancelled"
            ? new DOMException("Reduction cancelled.", "AbortError")
            : new Error(
                "The verification worker exceeded its bounded execution time.",
              ),
        );
      }
    };
    const cancel = () => stop("cancelled");
    const deadline = setTimeout(
      () => stop("budget-exceeded"),
      Math.max(0, Math.min(maxMs, 5000)),
    );
    signal?.addEventListener("abort", cancel, { once: true });
    worker.onmessage = ({ data }: MessageEvent<WorkerResponse>) => {
      if (settled) return;
      if (data.type === "progress") {
        cells.push(data.cell as P);
        try {
          onProgress?.(data.cell as P, data.completed, data.total);
        } catch (error) {
          settled = true;
          cleanup();
          reject(error);
        }
      } else if (data.type === "result") {
        settled = true;
        cleanup();
        resolve(data.result as T);
      } else {
        settled = true;
        cleanup();
        const error = new Error(data.message);
        error.name = data.name;
        reject(error);
      }
    };
    worker.onerror = (event) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(
        new Error(
          event.message || "The verification worker could not complete.",
        ),
      );
    };
    worker.postMessage(payload);
    if (signal?.aborted) cancel();
  });
}

export async function runCampaign(
  scenario: ScenarioId,
  seed: number,
  policy: PolicySpec,
  options: CampaignOptions = {},
): Promise<CampaignResult> {
  if (
    typeof window !== "undefined" &&
    typeof Worker !== "undefined" &&
    !options.signal?.aborted
  ) {
    return workerJob<CampaignResult>(
      {
        type: "campaign",
        scenario,
        seed,
        policy,
        maxMs: options.maxMs,
        runtimeVersion: options.runtimeVersion,
      },
      options.signal,
      options.onProgress,
      options.maxMs ?? 5000,
      async (status, cells, durationMs) => {
        const sourceHash =
          cells[0]?.result.sourceHash ?? (await sha256(policySource(policy)));
        return {
          id: `campaign-${scenario}-${seed}-${policy.id}-${sourceHash.slice(0, 10)}`,
          scenario,
          seed,
          policyId: policy.id,
          sourceHash,
          cells,
          completed: cells.length,
          total: 32,
          status,
          durationMs: Number(durationMs.toFixed(3)),
        };
      },
    );
  }
  return runCampaignCore(scenario, seed, policy, options);
}

export async function minimizeFailure(
  suite: WorkloadSuite,
  policy: PolicySpec,
  repairPolicy: PolicySpec,
  options: ReductionOptions = {},
): Promise<FailureWitness> {
  if (options.signal?.aborted)
    throw new DOMException("Reduction cancelled.", "AbortError");
  if (typeof window !== "undefined" && typeof Worker !== "undefined") {
    return workerJob<FailureWitness>(
      {
        type: "reduce",
        suite,
        policy,
        repairPolicy,
        maxEvaluations: options.maxEvaluations,
        runtimeVersion: options.runtimeVersion,
      },
      options.signal,
    );
  }
  return minimizeFailureCore(suite, policy, repairPolicy, options);
}

export async function runDiscovery(
  scenario: ScenarioId,
  seed: number,
  policy: PolicySpec,
  options: ExplorationOptions = {},
): Promise<ExplorationResult> {
  const total = generateDiscoverySuites(scenario, seed, options).length;
  if (
    typeof window !== "undefined" &&
    typeof Worker !== "undefined" &&
    !options.signal?.aborted
  ) {
    return workerJob<ExplorationResult, ExecutionBranch>(
      {
        type: "discover",
        scenario,
        seed,
        policy,
        maxMs: options.maxMs,
        branchCount: total,
      },
      options.signal,
      options.onProgress,
      options.maxMs ?? 5000,
      async (status, branches, durationMs) => {
        const sourceHash =
          branches[0]?.result.sourceHash ??
          (await sha256(policySource(policy)));
        return {
          id: `exploration-${scenario}-${seed}-${policy.id}-${sourceHash.slice(0, 10)}`,
          scenario,
          seed,
          policyId: policy.id,
          sourceHash,
          runtimeVersion: RUNTIME_VERSION,
          branches,
          completed: branches.length,
          total,
          status,
          durationMs: Number(durationMs.toFixed(3)),
        };
      },
    );
  }
  return runDiscoveryCore(scenario, seed, policy, options);
}
