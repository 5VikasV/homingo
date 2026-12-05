import { describe, expect, it } from "vitest";
import {
  BASE_CONDITIONS,
  deriveParadoxSeed,
  generateControlledSuite,
  withheldConditions,
} from "../src/lib/paradox/conditions";
import {
  runParadoxCore,
  initialParadoxPolicies,
} from "../src/lib/paradox/engine";
import {
  executeParadox,
  executionById,
  paradoxPolicyHash,
} from "../src/lib/paradox/verification";
import {
  compareMetamorphic,
  METAMORPHIC_RELATIONS,
  transformMetamorphic,
} from "../src/lib/paradox/metamorphic";
import { verifyCheckoutObservations } from "../src/lib/paradox/oracle";

const withoutTiming = (value: unknown) =>
  JSON.parse(
    JSON.stringify(value, (key, item) =>
      key === "durationMs" ? undefined : item,
    ),
  );

describe("PARADOX controlled experiments", () => {
  it("independently rejects observed errors even if evaluator verdict flags are changed to passing", async () => {
    for (const scenario of ["payments", "cache"] as const) {
      const conditions = { ...BASE_CONDITIONS, identityCollision: true };
      const run = await executeParadox(
        generateControlledSuite(scenario, 1842, conditions),
        initialParadoxPolicies(scenario)[1],
        conditions,
      );
      expect(run.checkout.passed).toBe(false);
      run.checkout.passed = true;
      run.checkout.checks = run.checkout.checks.map((check) => ({
        ...check,
        passed: true,
      }));
      const observed = verifyCheckoutObservations(run.suite, run.checkout);
      expect(observed.length).toBeGreaterThan(0);
      expect(
        observed.some(
          (violation) =>
            violation.id ===
            (scenario === "payments"
              ? "checkout:one-charge"
              : "checkout:correct-price"),
        ),
      ).toBe(true);
    }
  });
  it("changes only scheduling for concurrency and preserves the authoritative business fixture", () => {
    const serial = generateControlledSuite("payments", 1842, BASE_CONDITIONS);
    const parallel = generateControlledSuite("payments", 1842, {
      ...BASE_CONDITIONS,
      concurrency: 2,
    });
    expect(parallel.requests).toEqual(serial.requests);
    expect(parallel.initial).toEqual(serial.initial);
    expect(parallel.commerceInitialStock).toBe(serial.commerceInitialStock);
    expect(parallel.execution!.network).toEqual(serial.execution!.network);
    expect(parallel.execution!.arrivals).not.toEqual(
      serial.execution!.arrivals,
    );
    const delayed = generateControlledSuite("payments", 1842, {
      ...BASE_CONDITIONS,
      latencyMs: 101,
    });
    expect(delayed.requests).toEqual(serial.requests);
    expect(delayed.execution!.arrivals).toEqual(serial.execution!.arrivals);
    expect(delayed.execution!.webhooks).toEqual(serial.execution!.webhooks);
    expect(
      delayed.execution!.network.map(({ delayMs: _delay, ...row }) => row),
    ).toEqual(
      serial.execution!.network.map(({ delayMs: _delay, ...row }) => row),
    );
    expect(() =>
      generateControlledSuite("payments", -1, BASE_CONDITIONS),
    ).toThrow("seed");
    expect(() =>
      generateControlledSuite("payments", 1, {
        ...BASE_CONDITIONS,
        concurrency: 9,
      }),
    ).toThrow("condition");
  });

  it("detects contradictory concurrent history despite successful checkout and service responses", async () => {
    const policy = initialParadoxPolicies("payments")[1];
    const serial = await executeParadox(
      generateControlledSuite("payments", 1842, BASE_CONDITIONS),
      policy,
      BASE_CONDITIONS,
    );
    const conditions = { ...BASE_CONDITIONS, concurrency: 2 };
    const parallel = await executeParadox(
      generateControlledSuite("payments", 1842, conditions),
      policy,
      conditions,
    );
    expect(serial.passed).toBe(true);
    expect(parallel.checkout.passed).toBe(true);
    expect(
      parallel.checkout
        .trace!.events.filter((event) => event.kind === "response")
        .every((event) => event.response!.status === 200),
    ).toBe(true);
    expect(
      parallel.commerce.history.every(
        (transaction) => transaction.httpStatus === 200,
      ),
    ).toBe(true);
    expect(
      parallel.violations.some(
        (violation) => violation.id === "inventory-conservation",
      ),
    ).toBe(true);
    expect(parallel.passed).toBe(false);
    const guarded = await executeParadox(
      parallel.suite,
      initialParadoxPolicies("payments")[2],
      conditions,
    );
    expect(guarded.passed).toBe(true);
  });

  it("finds one sufficient changed condition and confirms its counterfactual removal", async () => {
    const report = await runParadoxCore("payments", 1842);
    expect(report.status).toBe("complete");
    const baseline = executionById(report, report.baselineExecutionId)!;
    const point = report.breakingPoint!;
    const broken = executionById(report, point.executionId)!;
    expect(baseline.passed).toBe(true);
    expect(point.changes).toEqual([
      {
        condition: "duplicateWebhooks",
        label: "Additional settlement deliveries",
        before: 0,
        after: 1,
      },
    ]);
    expect(
      broken.violations.some(
        (violation) => violation.id === point.targetInvariant,
      ),
    ).toBe(true);
    expect(broken.suite.requests).toEqual(baseline.suite.requests);
    expect(broken.suite.initial).toEqual(baseline.suite.initial);
    expect(report.counterfactuals).toHaveLength(1);
    const control = executionById(
      report,
      report.counterfactuals[0].executionId,
    )!;
    expect(
      control.violations.some(
        (violation) => violation.id === point.targetInvariant,
      ),
    ).toBe(false);
    expect(report.counterfactuals[0].assessment).toBe("target-prevented");
    const witness = report.witness!;
    const before = executionById(report, witness.beforeExecutionId)!;
    const after = executionById(report, witness.afterExecutionId)!;
    expect(witness.retainedRequestCount).toBeLessThan(
      witness.originalRequestCount,
    );
    expect(
      before.violations.some(
        (violation) => violation.id === witness.targetInvariant,
      ),
    ).toBe(true);
    expect(after.passed).toBe(true);
    expect(
      (
        witness.suite as typeof baseline.suite & {
          commerceInitialStock: number;
        }
      ).commerceInitialStock,
    ).toBe(
      (
        baseline.suite as typeof baseline.suite & {
          commerceInitialStock: number;
        }
      ).commerceInitialStock,
    );
  });

  it("keeps repair selection separate from holdout and exposes overfitting on legitimate inputs", async () => {
    const report = await runParadoxCore("payments", 42);
    const initial = report.arena.find((row) => row.policyId === "initial")!;
    const stronger = report.arena.find((row) => row.policyId === "stronger")!;
    expect(initial.trainingPassed).toBe(initial.trainingTotal);
    expect(initial.withheldPassed).toBeLessThan(initial.withheldTotal);
    expect(initial.verdict).toBe("overfitting-detected");
    expect(initial.regressionExecutionIds.length).toBe(
      initial.withheldTotal - initial.withheldPassed,
    );
    expect(stronger.withheldPassed).toBe(stronger.withheldTotal);
    expect(stronger.verdict).toBe("survived-withheld-checks");
    const publicSeeds = new Set(
      stronger.trainingExecutionIds.map(
        (id) => executionById(report, id)!.suite.seed,
      ),
    );
    const repairSeeds = new Set(
      Array.from({ length: 4 }, (_, index) =>
        deriveParadoxSeed(42, 100 + index),
      ),
    );
    for (const id of stronger.withheldExecutionIds) {
      const seed = executionById(report, id)!.suite.seed;
      expect(publicSeeds.has(seed)).toBe(false);
      expect(repairSeeds.has(seed)).toBe(false);
    }
    const selected = report.repairSearch.trials.find(
      (trial) => trial.id === report.repairSearch.selectedTrialId,
    )!;
    expect(selected.accepted).toBe(true);
    expect(selected.sourceHash).toBe(
      await paradoxPolicyHash(
        report.policies.find((policy) => policy.id === "stronger")!,
      ),
    );
    const chosen = report.policies.find((policy) => policy.id === "stronger")!;
    expect(
      await paradoxPolicyHash({
        ...chosen,
        services: { ...chosen.services, atomicInventory: false },
      }),
    ).not.toBe(selected.sourceHash);
    expect(
      report.repairSearch.trials.some(
        (trial) =>
          trial.id === "suppress-retries" && trial.passed < trial.total,
      ),
    ).toBe(true);
    const conditions = { ...BASE_CONDITIONS, ackLosses: 1 };
    const suppressed = await executeParadox(
      generateControlledSuite("payments", 42, conditions),
      {
        ...report.policies[2],
        checkout: { ...report.policies[2].checkout, maxAttempts: 1 },
      },
      conditions,
    );
    expect(
      suppressed.checkout.checks.find((check) => check.id === "one-charge")!
        .passed,
    ).toBe(true);
    expect(
      suppressed.checkout.checks.find((check) => check.id === "fulfillment")!
        .passed,
    ).toBe(false);
    expect(suppressed.passed).toBe(false);
  });

  it("automatically transforms inputs and checks financial relationships without mutating the source", async () => {
    for (const scenario of ["payments", "cache"] as const) {
      const suite = generateControlledSuite(scenario, 1842, BASE_CONDITIONS);
      const copy = structuredClone(suite);
      const policy = initialParadoxPolicies(scenario)[2];
      const source = await executeParadox(suite, policy, BASE_CONDITIONS);
      for (const relation of METAMORPHIC_RELATIONS) {
        const followupSuite = transformMetamorphic(suite, relation.id);
        expect(followupSuite).not.toEqual(suite);
        const followup = await executeParadox(
          followupSuite,
          policy,
          BASE_CONDITIONS,
        );
        expect(
          compareMetamorphic(source, followup).passed,
          `${scenario}/${relation.id}`,
        ).toBe(true);
      }
      expect(suite).toEqual(copy);
      const report = await runParadoxCore(scenario, 1842);
      expect(
        report.metamorphic
          .filter((row) => row.policyId === "stronger")
          .every((row) => row.passed),
      ).toBe(true);
      expect(
        report.metamorphic.some(
          (row) => row.policyId === "initial" && !row.passed,
        ),
      ).toBe(true);
    }
  });

  it("reproduces identical reports and configurations across boundary seeds", async () => {
    const first = await runParadoxCore("cache", 4294967295),
      second = await runParadoxCore("cache", 4294967295);
    expect(withoutTiming(first)).toEqual(withoutTiming(second));
    expect(withheldConditions("cache", 4294967295)).toEqual(
      withheldConditions("cache", 4294967295),
    );
    expect(
      first.arena.find((row) => row.policyId === "stronger")!.withheldPassed,
    ).toBe(
      first.arena.find((row) => row.policyId === "stronger")!.withheldTotal,
    );
    const changed = await runParadoxCore("cache", 0);
    expect(changed.configHash).not.toBe(first.configHash);
    expect(
      changed.executions.map((execution) => execution.suite.seed),
    ).not.toEqual(first.executions.map((execution) => execution.suite.seed));
    expect(JSON.stringify(first).length).toBeLessThan(1500000);
    const witness = first.witness!;
    const before = executionById(first, witness.beforeExecutionId)!;
    expect(
      before.violations.some(
        (violation) => violation.id === witness.targetInvariant,
      ),
    ).toBe(true);
    expect(before.suite).toEqual(witness.suite);
    expect(
      new Set(first.executions.map((execution) => execution.id)).size,
    ).toBe(first.executions.length);
  });

  it("labels cancellation and execution-budget exhaustion explicitly", async () => {
    const controller = new AbortController();
    controller.abort();
    const cancelled = await runParadoxCore("payments", 1842, {
      signal: controller.signal,
    });
    expect(cancelled.status).toBe("cancelled");
    expect(cancelled.executions).toHaveLength(0);
    const budget = await runParadoxCore("payments", 1842, { maxMs: 0 });
    expect(budget.status).toBe("budget-exceeded");
    expect(budget.arena).toHaveLength(0);
    const midway = new AbortController();
    const partial = await runParadoxCore("payments", 1842, {
      signal: midway.signal,
      onProgress: ({ completed }) => {
        if (completed >= 4) midway.abort();
      },
    });
    expect(partial.status).toBe("cancelled");
    expect(partial.completed).toBeLessThanOrEqual(4);
    await expect(
      runParadoxCore("payments", 1842, { maxMs: NaN }),
    ).rejects.toThrow("finite");
  });
});
