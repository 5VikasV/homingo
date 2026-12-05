import type { ScenarioId } from "../types";
import type { WorkloadSuite } from "../verification/types";
import { discoveryPolicyFor } from "../verification/discovery";
import { RUNTIME_VERSION } from "../../../public/replay-runtime.mjs";
import { sha256 } from "../verification/evaluate";
import { COMMERCE_VERSION } from "./commerce";
import { ORACLE_VERSION } from "./oracle";
import {
  BASE_CONDITIONS,
  changesBetween,
  CONDITION_LABELS,
  deriveParadoxSeed,
  GENERATOR_VERSION,
  generateControlledSuite,
  interventionConditions,
  withheldConditions,
  assertParadoxSeed,
} from "./conditions";
import {
  executeParadox,
  paradoxPolicyHash,
  summarizeParadox,
} from "./verification";
import {
  compareMetamorphic,
  METAMORPHIC_RELATIONS,
  transformMetamorphic,
} from "./metamorphic";
import type { ServicePolicy } from "./commerce-types";
import type {
  ConditionKey,
  ConditionValues,
  ParadoxExecutionDetail,
  ParadoxOptions,
  ParadoxPolicy,
  ParadoxReport,
  ParadoxStage,
  ParadoxWitness,
} from "./types";

export const PARADOX_VERSION = "nightshift-paradox/1.0.0";
const unsafeServices = (): ServicePolicy => ({
  atomicInventory: false,
  deduplicateFulfillment: false,
  idempotentAccounting: false,
  refundOnce: false,
});
const safeServices = (): ServicePolicy => ({
  atomicInventory: true,
  deduplicateFulfillment: true,
  idempotentAccounting: true,
  refundOnce: true,
});
export function initialParadoxPolicies(scenario: ScenarioId): ParadoxPolicy[] {
  return [
    {
      id: "original",
      label: "Original implementation",
      checkout: discoveryPolicyFor(scenario, "broken"),
      services: unsafeServices(),
      provenance: "existing-policy",
    },
    {
      id: "initial",
      label: "Initial repair",
      checkout: discoveryPolicyFor(scenario, "candidate"),
      services: unsafeServices(),
      provenance: "existing-policy",
    },
    {
      id: "stronger",
      label: "Generated stronger repair",
      checkout: {
        ...discoveryPolicyFor(scenario, "strengthened"),
        timeoutMs: 500,
      },
      services: safeServices(),
      provenance: "bounded-policy-search",
    },
  ];
}
function repairCandidates(
  scenario: ScenarioId,
): { id: string; label: string; policy: ParadoxPolicy }[] {
  const base = initialParadoxPolicies(scenario)[2],
    structured = {
      ...discoveryPolicyFor(scenario, "strengthened"),
      executionPolicy: { deduplicateEvents: false, monotonicVersions: false },
    };
  return [
    {
      id: "structured-only",
      label: "Structured identity only",
      policy: { ...base, checkout: structured, services: unsafeServices() },
    },
    {
      id: "checkout-guards",
      label: "Checkout event guards only",
      policy: {
        ...base,
        checkout: discoveryPolicyFor(scenario, "strengthened"),
        services: unsafeServices(),
      },
    },
    {
      id: "service-guards",
      label: "Service guards with delimiter identity",
      policy: {
        ...base,
        checkout: {
          ...discoveryPolicyFor(scenario, "candidate"),
          executionPolicy: { deduplicateEvents: true, monotonicVersions: true },
        },
        services: safeServices(),
      },
    },
    {
      id: "safety-only",
      label: "Safety guards with original deadline",
      policy: {
        ...base,
        checkout: discoveryPolicyFor(scenario, "strengthened"),
        services: safeServices(),
      },
    },
    {
      id: "suppress-retries",
      label: "Suppress retries after a lost reply",
      policy: {
        ...base,
        checkout: { ...base.checkout, maxAttempts: 1 },
        services: safeServices(),
      },
    },
    {
      id: "guarded-recovery",
      label: "Structured identity, service guards and bounded recovery",
      policy: base,
    },
  ];
}
class Interrupted extends Error {
  constructor(public status: "cancelled" | "budget-exceeded") {
    super(status);
  }
}
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

export async function runParadoxCore(
  scenario: ScenarioId,
  seed: number,
  options: ParadoxOptions = {},
): Promise<ParadoxReport> {
  assertParadoxSeed(seed);
  if (scenario !== "payments" && scenario !== "cache")
    throw new Error("Choose payments or customer pricing.");
  if (options.maxMs !== undefined && !Number.isFinite(options.maxMs))
    throw new Error("The execution budget must be finite.");
  const started = performance.now();
  const maxMs = Math.max(0, Math.min(15000, options.maxMs ?? 12000));
  const policies = initialParadoxPolicies(scenario);
  const report: ParadoxReport = {
    version: 1,
    id: `paradox-${scenario}-${seed}`,
    scenario,
    seed,
    runtimeVersion: RUNTIME_VERSION,
    modelVersion: COMMERCE_VERSION,
    oracleVersion: ORACLE_VERSION,
    configHash: await sha256(
      JSON.stringify({
        seed,
        scenario,
        generator: GENERATOR_VERSION,
        engine: PARADOX_VERSION,
        runtime: RUNTIME_VERSION,
        commerce: COMMERCE_VERSION,
        oracle: ORACLE_VERSION,
      }),
    ),
    status: "complete",
    scope:
      "Controlled checkout and simulated downstream services. Causal conclusions apply to the executed interventions; withheld survival is finite evidence, not a universal guarantee.",
    policies,
    executions: [],
    baselineExecutionId: "",
    experiments: [],
    counterfactuals: [],
    arena: [],
    repairSearch: {
      selectionScope:
        "Select from explicit policy mutations using public cases, the discovered counterexample and training challenges only. Withheld seeds are evaluated after the policy is locked.",
      trials: [],
    },
    metamorphic: [],
    landscape: {
      rowLabel: "Response latency",
      columnLabel:
        scenario === "payments"
          ? "Additional settlement deliveries"
          : "Identity representation",
      rows: [],
      columns: [],
      cells: [],
    },
    completed: 0,
    durationMs: 0,
  };
  const detailCache = new Map<string, ParadoxExecutionDetail>();
  const registered = new Set<string>();
  let stage: ParadoxStage = "baseline";
  function guard() {
    if (options.signal?.aborted) throw new Interrupted("cancelled");
    if (performance.now() - started >= maxMs || report.completed >= 200)
      throw new Interrupted("budget-exceeded");
  }
  async function execute(
    suite: WorkloadSuite,
    policy: ParadoxPolicy,
    conditions: ConditionValues,
    record = true,
  ): Promise<ParadoxExecutionDetail> {
    guard();
    const key = `${JSON.stringify(suite)}:${await paradoxPolicyHash(policy)}`;
    let detail = detailCache.get(key);
    if (!detail) {
      detail = await executeParadox(suite, policy, conditions);
      detailCache.set(key, detail);
      report.completed++;
    }
    if (record && !registered.has(detail.id)) {
      report.executions.push(summarizeParadox(detail));
      registered.add(detail.id);
    }
    options.onProgress?.({
      stage,
      completed: report.completed,
      message: `${stage.replaceAll("-", " ")}: ${report.completed} executions checked`,
      ...(record ? { execution: summarizeParadox(detail) } : {}),
    });
    if (report.completed % 3 === 0)
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
    guard();
    return detail;
  }
  const suiteFor = (conditions: ConditionValues, root = seed) =>
    generateControlledSuite(scenario, root, conditions);
  try {
    const initial = policies[1];
    const baseline = await execute(
      suiteFor(BASE_CONDITIONS),
      initial,
      BASE_CONDITIONS,
    );
    report.baselineExecutionId = baseline.id;
    if (!baseline.passed)
      throw new Error(
        "The controlled baseline already violates a business invariant. Its outcome cannot be used as a successful-repair counterfactual.",
      );
    stage = "counterfactuals";
    for (const conditions of interventionConditions(scenario, seed)) {
      const execution = await execute(
        suiteFor(conditions),
        initial,
        conditions,
      );
      const changes = changesBetween(BASE_CONDITIONS, conditions);
      report.experiments.push({
        id: `intervention-${report.experiments.length}`,
        label: changes
          .map((change) => CONDITION_LABELS[change.condition])
          .join(" + "),
        fromExecutionId: baseline.id,
        executionId: execution.id,
        changes,
        assessment: execution.passed ? "no-failure" : "failure-created",
      });
    }
    const failures = report.experiments
      .filter(
        (experiment) =>
          !report.executions.find(
            (execution) => execution.id === experiment.executionId,
          )!.passed,
      )
      .sort((a, b) => a.changes.length - b.changes.length);
    const first = failures[0];
    let breaking: ParadoxExecutionDetail | undefined;
    if (first) {
      breaking = [...detailCache.values()].find(
        (detail) => detail.id === first.executionId,
      )!;
      const target =
        breaking.violations.find(
          (violation) =>
            violation.service === "orders" || violation.service === "inventory",
        ) ?? breaking.violations[0];
      report.breakingPoint = {
        executionId: breaking.id,
        targetInvariant: target.id,
        label: target.label,
        changes: first.changes,
        minimalityScope:
          first.changes.length === 1
            ? "One changed condition is sufficient. Removing that condition returns to the passing baseline; numeric and discrete values are limited to the tested domain."
            : "Smallest changed-condition count found in this bounded search; global minimality is not established.",
        checkedSubsets: 0,
      };
      for (const change of first.changes) {
        const conditions = {
          ...breaking.conditions,
          [change.condition]: BASE_CONDITIONS[change.condition],
        };
        const control = await execute(
          suiteFor(conditions),
          initial,
          conditions,
        );
        const remains = control.violations.some(
          (violation) => violation.id === target.id,
        );
        report.counterfactuals.push({
          id: `control-${report.counterfactuals.length}`,
          label: `Remove ${change.label.toLowerCase()}`,
          fromExecutionId: breaking.id,
          executionId: control.id,
          changes: changesBetween(breaking.conditions, conditions),
          assessment: remains ? "failure-persists" : "target-prevented",
          targetInvariant: target.id,
        });
        report.breakingPoint.checkedSubsets++;
      }
    }
    // Public acceptance describes the original incident. Repair training adds the
    // observed counterexample and a fixed challenge domain before holdout exists.
    const publicCases = [BASE_CONDITIONS, { ...BASE_CONDITIONS, ackLosses: 1 }];
    const trainingCases = [
      ...publicCases,
      breaking?.conditions ?? { ...BASE_CONDITIONS, identityCollision: true },
      {
        ...BASE_CONDITIONS,
        latencyMs: 220,
        ackLosses: 1,
        concurrency: 2,
        duplicateWebhooks: scenario === "payments" ? 1 : 0,
        outOfOrder: scenario === "payments",
        identityCollision: true,
      },
    ];
    stage = "repair-search";
    let selected: ParadoxPolicy | undefined;
    for (const candidate of repairCandidates(scenario)) {
      const results: ParadoxExecutionDetail[] = [];
      for (let index = 0; index < trainingCases.length; index++)
        results.push(
          await execute(
            suiteFor(
              trainingCases[index],
              deriveParadoxSeed(seed, 100 + index),
            ),
            candidate.policy,
            trainingCases[index],
            false,
          ),
        );
      const accepted = results.every((result) => result.passed);
      report.repairSearch.trials.push({
        id: candidate.id,
        label: candidate.label,
        checkout: candidate.policy.checkout,
        services: candidate.policy.services,
        passed: results.filter((result) => result.passed).length,
        total: results.length,
        accepted,
        sourceHash: await paradoxPolicyHash(candidate.policy),
      });
      if (accepted) {
        selected = candidate.policy;
        report.repairSearch.selectedTrialId = candidate.id;
        break;
      }
    }
    if (!selected)
      throw new Error(
        "The bounded repair search found no policy that passes its training challenges. No stronger repair can be verified.",
      );
    policies[2] = selected;
    // This seed stream is disjoint from public/training fixture seeds. No result
    // from it feeds the already-completed repair selection above.
    stage = "withheld";
    const withheld = withheldConditions(scenario, seed);
    for (const policy of policies) {
      const training: ParadoxExecutionDetail[] = [],
        hidden: ParadoxExecutionDetail[] = [];
      for (const conditions of publicCases)
        training.push(await execute(suiteFor(conditions), policy, conditions));
      for (const fixture of withheld)
        hidden.push(
          await execute(
            suiteFor(fixture.conditions, fixture.seed),
            policy,
            fixture.conditions,
          ),
        );
      const trainingPassed = training.filter((result) => result.passed).length,
        withheldPassed = hidden.filter((result) => result.passed).length;
      report.arena.push({
        policyId: policy.id,
        trainingExecutionIds: training.map((result) => result.id),
        withheldExecutionIds: hidden.map((result) => result.id),
        trainingPassed,
        trainingTotal: training.length,
        withheldPassed,
        withheldTotal: hidden.length,
        verdict:
          trainingPassed < training.length
            ? "fails-public-checks"
            : withheldPassed < hidden.length
              ? "overfitting-detected"
              : "survived-withheld-checks",
        regressionExecutionIds: hidden
          .filter((result) => !result.passed)
          .map((result) => result.id),
      });
    }
    stage = "metamorphic";
    const metamorphicSeed = deriveParadoxSeed(seed, 300);
    const sourceSuite = suiteFor(BASE_CONDITIONS, metamorphicSeed);
    for (const policy of policies)
      for (const relation of METAMORPHIC_RELATIONS) {
        const source = await execute(sourceSuite, policy, BASE_CONDITIONS);
        const followup = await execute(
          transformMetamorphic(sourceSuite, relation.id),
          policy,
          BASE_CONDITIONS,
        );
        const result = compareMetamorphic(source, followup);
        report.metamorphic.push({
          id: `metamorphic-${policy.id}-${relation.id}`,
          relationId: relation.id,
          label: relation.label,
          policyId: policy.id,
          sourceExecutionId: source.id,
          followupExecutionId: followup.id,
          expected: relation.expected,
          observed: result.observed,
          passed: result.passed,
        });
      }
    stage = "landscape";
    const latencies = [24, 99, 100, 101, 160 + (seed % 70)];
    const columns = scenario === "payments" ? [0, 1, 2] : [false, true];
    report.landscape.rows = latencies.map((value) => ({
      label: `${value} ms`,
      value,
    }));
    report.landscape.columns = columns.map((value) => ({
      label:
        scenario === "payments"
          ? `${value} additional`
          : value
            ? "Separator identities"
            : "Plain identities",
      value,
    }));
    for (let row = 0; row < latencies.length; row++)
      for (let column = 0; column < columns.length; column++) {
        const conditions = {
          ...BASE_CONDITIONS,
          latencyMs: latencies[row],
          ...(scenario === "payments"
            ? { duplicateWebhooks: columns[column] as number }
            : { identityCollision: columns[column] as boolean }),
        };
        const before = await execute(suiteFor(conditions), initial, conditions),
          after = await execute(suiteFor(conditions), selected, conditions);
        report.landscape.cells.push({
          row,
          column,
          initialExecutionId: before.id,
          strongerExecutionId: after.id,
        });
      }
    if (breaking && report.breakingPoint) {
      stage = "isolation";
      const target = report.breakingPoint.targetInvariant;
      let retained = clone(breaking.suite),
        before = breaking,
        evaluations = 0;
      let changed = true;
      while (changed && retained.requests.length > 1 && evaluations < 24) {
        changed = false;
        const units = new Map<string, string[]>();
        for (const request of retained.requests) {
          const key = request.concurrentGroup ?? request.id;
          units.set(key, [...(units.get(key) ?? []), request.id]);
        }
        for (const ids of units.values()) {
          if (evaluations >= 24 || retained.requests.length <= ids.length)
            break;
          const candidate = {
            ...retained,
            id: `${breaking.suite.id}-reduced-${retained.requests.length - ids.length}`,
            requests: retained.requests.filter(
              (request) => !ids.includes(request.id),
            ),
          };
          const result = await execute(candidate, initial, breaking.conditions);
          evaluations++;
          if (result.violations.some((violation) => violation.id === target)) {
            retained = candidate;
            before = result;
            changed = true;
            break;
          }
        }
      }
      const after = await execute(retained, selected, breaking.conditions);
      const witness: ParadoxWitness = {
        id: `paradox-witness-${seed}-${target}`,
        suite: retained,
        conditions: breaking.conditions,
        targetInvariant: target,
        originalRequestCount: breaking.suite.requests.length,
        retainedRequestCount: retained.requests.length,
        evaluations: evaluations + 1,
        minimalWithinBudget: !changed || retained.requests.length === 1,
        beforeExecutionId: before.id,
        afterExecutionId: after.id,
        scope:
          "Request deletion preserves the target business invariant and original initial state/schedule. Concurrent groups remain indivisible; the search is bounded to 24 reductions.",
      };
      report.witness = witness;
    }
  } catch (error) {
    if (error instanceof Interrupted) report.status = error.status;
    else throw error;
  }
  report.id += `-${report.configHash.slice(0, 10)}`;
  report.durationMs = Number((performance.now() - started).toFixed(3));
  return report;
}
