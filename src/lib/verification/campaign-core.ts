import type { ScenarioId } from "../types";
import { generateStressSuites } from "./suites";
import { evaluateWorkload, sha256 } from "./evaluate";
import { runtimeFor } from "./runtime-registry";
import type {
  CampaignOptions,
  CampaignResult,
  EvaluationSummary,
  FailureWitness,
  PolicySpec,
  ReductionOptions,
  ReplayResult,
  StressCell,
  WorkloadSuite,
} from "./types";

const yieldBrowser = () =>
  new Promise<void>((resolve) => setTimeout(resolve, 0));
export const summarizeResult = ({
  transactions: _transactions,
  evidence: _evidence,
  trace: _trace,
  ...result
}: ReplayResult): EvaluationSummary => result;

export async function runCampaignCore(
  scenario: ScenarioId,
  seed: number,
  policy: PolicySpec,
  options: CampaignOptions = {},
): Promise<CampaignResult> {
  const started = performance.now(),
    suites = generateStressSuites(scenario, seed);
  const cells: StressCell[] = [];
  const maxMs = Math.max(0, Math.min(options.maxMs ?? 5000, 5000));
  const runtime = runtimeFor(options.runtimeVersion);
  const sourceHash = await sha256(runtime.policySource(policy));
  let status: CampaignResult["status"] = "complete";
  for (let index = 0; index < suites.length; index++) {
    if (options.signal?.aborted) {
      status = "cancelled";
      break;
    }
    if (performance.now() - started >= maxMs) {
      status = "budget-exceeded";
      break;
    }
    const suite = suites[index],
      result = await evaluateWorkload(suite, policy, runtime.version);
    const cell: StressCell = {
      id: suite.id,
      row: Math.floor(index / 8),
      column: index % 8,
      family: suite.family,
      label: suite.label,
      suite,
      result: summarizeResult(result),
    };
    cells.push(cell);
    options.onProgress?.(cell, cells.length, suites.length);
    if (index % 3 === 2) await yieldBrowser();
  }
  return {
    id: `campaign-${scenario}-${seed}-${policy.id}-${sourceHash.slice(0, 10)}`,
    scenario,
    seed,
    policyId: policy.id,
    sourceHash,
    cells,
    completed: cells.length,
    total: suites.length,
    status,
    durationMs: Number((performance.now() - started).toFixed(3)),
  };
}

function requestUnits(suite: WorkloadSuite): WorkloadSuite["requests"][] {
  const units: WorkloadSuite["requests"][] = [],
    seen = new Set<string>();
  for (const request of suite.requests) {
    if (seen.has(request.id)) continue;
    const group = request.concurrentGroup
      ? suite.requests.filter(
          (row) => row.concurrentGroup === request.concurrentGroup,
        )
      : [request];
    group.forEach((row) => seen.add(row.id));
    units.push(group);
  }
  return units;
}

export async function minimizeFailureCore(
  suite: WorkloadSuite,
  policy: PolicySpec,
  repairPolicy: PolicySpec,
  options: ReductionOptions = {},
): Promise<FailureWitness> {
  const maxEvaluations = Math.max(
    2,
    Math.min(options.maxEvaluations ?? 64, 64),
  );
  let evaluations = 0;
  const runtime = runtimeFor(options.runtimeVersion);
  const original = await evaluateWorkload(suite, policy, runtime.version);
  evaluations++;
  const failed = original.checks.find((check) => !check.passed);
  if (!failed)
    throw new Error("This workload has no failed invariant to reduce.");
  let units = requestUnits(suite);
  let reduced = original;
  let minimal = false;
  const attempts = async (next: typeof units): Promise<ReplayResult | null> => {
    if (
      options.signal?.aborted ||
      evaluations >= maxEvaluations - 1 ||
      !next.length
    )
      return null;
    const result = await evaluateWorkload(
      { ...suite, requests: next.flat() },
      policy,
      runtime.version,
    );
    evaluations++;
    if (evaluations % 4 === 0) await yieldBrowser();
    return result.checks.find((check) => check.id === failed.id)?.passed ===
      false
      ? result
      : null;
  };
  let chunks = 2;
  while (
    units.length > 1 &&
    evaluations < maxEvaluations - 1 &&
    !options.signal?.aborted
  ) {
    const width = Math.ceil(units.length / chunks);
    let changed = false;
    let finishedChunkPass = true;
    for (let start = 0; start < units.length; start += width) {
      if (evaluations >= maxEvaluations - 1 || options.signal?.aborted) {
        finishedChunkPass = false;
        break;
      }
      const candidate = [
        ...units.slice(0, start),
        ...units.slice(start + width),
      ];
      const result = await attempts(candidate);
      if (result) {
        units = candidate;
        reduced = result;
        chunks = Math.max(2, chunks - 1);
        changed = true;
        break;
      }
    }
    if (!changed) {
      if (!finishedChunkPass) break;
      if (chunks >= units.length) {
        minimal = true;
        break;
      }
      chunks = Math.min(units.length, chunks * 2);
    }
  }
  if (units.length === 1 && !options.signal?.aborted) minimal = true;
  if (options.signal?.aborted)
    throw new DOMException("Reduction cancelled.", "AbortError");
  const retainedSuite = { ...suite, requests: units.flat() };
  // Re-run both policies against EXACTLY the retained fixture; no state is reset differently.
  const before = reduced;
  const after = await evaluateWorkload(
    retainedSuite,
    repairPolicy,
    runtime.version,
  );
  evaluations++;
  if (options.signal?.aborted)
    throw new DOMException("Reduction cancelled.", "AbortError");
  if (before.checks.find((check) => check.id === failed.id)?.passed !== false)
    throw new Error(
      "The retained workload no longer reproduces the same failed invariant.",
    );
  const id = `witness-${suite.id}-${(await sha256(JSON.stringify(retainedSuite))).slice(0, 10)}`;
  return {
    id,
    scenario: suite.scenario,
    seed: suite.seed,
    suite: retainedSuite,
    invariantId: failed.id,
    invariantLabel: failed.label,
    originalCount: suite.requests.length,
    reducedCount: retainedSuite.requests.length,
    evaluations,
    minimal,
    policy,
    repairPolicy,
    before,
    after,
    runtimeVersion: runtime.version,
  };
}
