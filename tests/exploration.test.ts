import { describe, expect, it, vi } from "vitest";
import { readFile, mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import {
  evaluateKernel as legacyKernel,
  policySource as legacySource,
} from "../public/replay-runtime-v2.mjs";
import { evaluateKernel, policySource } from "../public/replay-runtime.mjs";
import {
  generateDiscoverySuites,
  discoveryPolicyFor,
  runDiscoveryCore,
} from "../src/lib/verification/discovery";
import { evaluateWorkload } from "../src/lib/verification/evaluate";
import { generateStressSuites } from "../src/lib/verification/suites";
import { policyFor } from "../src/lib/verification/policies";
import { minimizeFailureCore } from "../src/lib/verification/campaign-core";
import { createRegressionArtifact } from "../src/lib/verification/artifacts";
import type { WorkloadSuite } from "../src/lib/verification/types";

const settlementSuite = (): WorkloadSuite => ({
  id: "settlement-ordering",
  scenario: "payments",
  seed: 42,
  family: "Settlement delivery",
  label: "Settlement before authorization with one redelivery",
  conditions: ["Out-of-order events", "Duplicate settlement"],
  requests: [
    {
      id: "checkout-1",
      tenant: "customer-a",
      currency: "USD",
      orderId: "order-1",
      amount: 1900,
    },
  ],
  initial: { catalog: [], warmCache: [] },
  faults: {},
  execution: {
    version: 1,
    schedulerSeed: 42,
    maxEvents: 512,
    arrivals: [{ requestId: "checkout-1", atMs: 0 }],
    network: [
      { requestId: "checkout-1", attempt: 0, delayMs: 10, dropAck: false },
    ],
    webhooks: [
      {
        id: "settled",
        requestId: "checkout-1",
        atMs: 100,
        sequence: 2,
        status: "settled",
      },
      {
        id: "authorized",
        requestId: "checkout-1",
        atMs: 110,
        sequence: 1,
        status: "authorized",
      },
      {
        id: "redelivery",
        duplicateOf: "settled",
        requestId: "checkout-1",
        atMs: 120,
        sequence: 2,
        status: "settled",
      },
    ],
  },
});

describe("seeded execution exploration", () => {
  it("preserves every legacy 32-cell outcome and policy fingerprint", () => {
    for (const scenario of ["payments", "cache"] as const) {
      for (const id of ["broken", "candidate", "strengthened"] as const) {
        const policy = policyFor(scenario, id);
        expect(policySource(policy)).toBe(legacySource(policy));
        for (const suite of generateStressSuites(scenario, 1842)) {
          const {
            trace: _trace,
            durationMs: _duration,
            ...current
          } = evaluateKernel(suite, policy);
          const { durationMs: _oldDuration, ...previous } = legacyKernel(
            suite,
            policy,
          );
          expect(current).toEqual(previous);
        }
      }
    }
  });

  it("generates reproducible fault schedules beyond the baseline and bounds work", () => {
    const first = generateDiscoverySuites("payments", 1842);
    expect(first).toHaveLength(48);
    expect(first).toEqual(generateDiscoverySuites("payments", 1842));
    expect(first.map((suite) => suite.execution!.network)).not.toEqual(
      generateDiscoverySuites("payments", 1843).map(
        (suite) => suite.execution!.network,
      ),
    );
    expect(
      generateDiscoverySuites("cache", 42, { branchCount: 1000 }),
    ).toHaveLength(64);
    expect(
      first.every(
        (suite) =>
          suite.requests.length <= 64 && suite.execution!.maxEvents === 512,
      ),
    ).toBe(true);
    expect(() => generateDiscoverySuites("payments", -1)).toThrow(
      "unsigned 32-bit",
    );
    expect(() =>
      generateDiscoverySuites("payments", 42, { branchCount: NaN }),
    ).toThrow("finite");
  });

  it("records the exact first state regression, not a temporary incomplete order", async () => {
    const suite = settlementSuite();
    const result = await evaluateWorkload(
      suite,
      discoveryPolicyFor("payments", "candidate"),
    );
    expect(result.successRate).toBe(100);
    expect(result.passed).toBe(false);
    const trace = result.trace!;
    const first = trace.events.find(
      (event) => event.id === trace.firstViolationEventId,
    )!;
    expect(first.atMs).toBe(110);
    expect(first.kind).toBe("webhook-applied");
    expect(first.violatedInvariantIds).toEqual(["transaction-state"]);
    expect(first.state.orders[0]).toMatchObject({
      status: "authorized",
      version: 1,
      fulfillments: 1,
    });
    expect(trace.events[first.index - 1].state.orders[0]).toMatchObject({
      status: "settled",
      version: 2,
      fulfillments: 1,
    });
    expect(
      trace.events
        .filter((event) => event.atMs < 110)
        .every((event) => !event.violatedInvariantIds.length),
    ).toBe(true);
    expect(
      result.checks.find((check) => check.id === "transaction-state")?.passed,
    ).toBe(false);
    expect(
      result.checks.find((check) => check.id === "event-once")?.passed,
    ).toBe(false);
    const strengthened = await evaluateWorkload(
      suite,
      discoveryPolicyFor("payments", "strengthened"),
    );
    expect(strengthened.passed).toBe(true);
    expect(strengthened.trace!.firstViolationEventId).toBeUndefined();
    expect(
      strengthened.trace!.events.some(
        (event) => event.kind === "webhook-outdated",
      ),
    ).toBe(true);
    expect(
      strengthened.trace!.events.some(
        (event) => event.kind === "webhook-deduplicated",
      ),
    ).toBe(true);
    expect(strengthened.trace!.events.at(-1)!.state.orders[0]).toMatchObject({
      status: "settled",
      version: 2,
      fulfillments: 1,
    });
    expect(
      (
        await evaluateWorkload(
          suite,
          discoveryPolicyFor("payments", "candidate"),
        )
      ).trace,
    ).toEqual(trace);
  });

  it("shows the actual duplicate debit at the violating commit and retains replay configuration", async () => {
    const suite = settlementSuite();
    suite.execution!.network = [
      { requestId: "checkout-1", attempt: 0, delayMs: 10, dropAck: true },
      { requestId: "checkout-1", attempt: 1, delayMs: 10, dropAck: false },
    ];
    const broken = discoveryPolicyFor("payments", "broken");
    const result = await evaluateWorkload(suite, broken);
    const first = result.trace!.events.find(
      (event) => event.id === result.trace!.firstViolationEventId,
    )!;
    expect(first.kind).toBe("commit");
    expect(first.state.ledger).toHaveLength(2);
    expect(first.violatedInvariantIds).toContain("one-charge");
    expect(result.trace!.events[first.index - 1].state.ledger).toHaveLength(1);
    const witness = await minimizeFailureCore(
      suite,
      broken,
      discoveryPolicyFor("payments", "strengthened"),
    );
    expect(witness.suite.execution).toEqual(suite.execution);
    expect(witness.before.passed).toBe(false);
    expect(witness.after.passed).toBe(true);
  });

  it("checks liveness only after retry exhaustion and reports incomplete bounded execution", async () => {
    const suite = settlementSuite();
    suite.execution!.webhooks = [];
    suite.execution!.network = Array.from({ length: 3 }, (_, attempt) => ({
      requestId: "checkout-1",
      attempt,
      delayMs: 10,
      dropAck: true,
    }));
    const policy = discoveryPolicyFor("payments", "strengthened");
    const result = await evaluateWorkload(suite, policy);
    expect(result.duplicateCharges).toBe(0);
    expect(
      result.checks.find((check) => check.id === "fulfillment")?.passed,
    ).toBe(false);
    const first = result.trace!.events.find(
      (event) => event.id === result.trace!.firstViolationEventId,
    )!;
    expect(first.kind).toBe("complete");
    expect(
      result
        .trace!.events.filter((event) => event.kind !== "complete")
        .every((event) => !event.violatedInvariantIds.includes("fulfillment")),
    ).toBe(true);
    suite.execution!.maxEvents = 2;
    const bounded = await evaluateWorkload(suite, policy);
    expect(bounded.trace!.complete).toBe(false);
    expect(
      bounded.checks.find((check) => check.id === "execution-complete")?.passed,
    ).toBe(false);
  });

  it("always retains a terminal outcome when a strict event budget interrupts a payment", async () => {
    const suite = settlementSuite();
    suite.execution!.webhooks = [];
    const policy = discoveryPolicyFor("payments", "strengthened");
    for (const maxEvents of [1, 2, 3, 4]) {
      suite.execution!.maxEvents = maxEvents;
      const result = await evaluateWorkload(suite, policy);
      expect(result.trace!.events.length).toBeLessThanOrEqual(maxEvents);
      expect(result.trace!.events.at(-1)?.kind).toBe("complete");
      expect(result.trace!.complete).toBe(maxEvents >= 4);
      expect(
        result.checks.find((check) => check.id === "execution-complete")
          ?.passed,
      ).toBe(result.trace!.complete);
      if (maxEvents < 4) expect(result.passed).toBe(false);
    }
    suite.execution!.network[0].dropAck = true;
    for (const maxEvents of [3, 4, 5, 6, 512]) {
      suite.execution!.maxEvents = maxEvents;
      const result = await evaluateWorkload(suite, {
        ...policy,
        maxAttempts: 1,
      });
      expect(result.trace!.events.length).toBeLessThanOrEqual(maxEvents);
      expect(result.trace!.events.at(-1)?.kind).toBe("complete");
      expect(
        result.checks.find((check) => check.id === "execution-complete")
          ?.passed,
      ).toBe(result.trace!.complete);
      expect(result.passed).toBe(false);
    }
  });

  it("rejects malformed scheduler values before an application transition", () => {
    const policy = discoveryPolicyFor("payments", "candidate");
    for (const schedulerSeed of [-1, 2 ** 32, NaN, 1.5]) {
      const suite = settlementSuite();
      suite.execution!.schedulerSeed = schedulerSeed;
      expect(() => evaluateKernel(suite, policy)).toThrow("configuration");
    }
    for (const maxEvents of [0, -1, 513, NaN, 1.5]) {
      const suite = settlementSuite();
      suite.execution!.maxEvents = maxEvents;
      expect(() => evaluateKernel(suite, policy)).toThrow("Event budget");
    }
    const suite = settlementSuite();
    suite.execution!.network.push({
      requestId: "unused-request",
      attempt: 0,
      delayMs: Infinity,
      dropAck: false,
    });
    expect(() => evaluateKernel(suite, policy)).toThrow("response schedule");
  });

  it("retains real branch summaries through cancellation without persisting full traces", async () => {
    const controller = new AbortController();
    const result = await runDiscoveryCore(
      "cache",
      42,
      discoveryPolicyFor("cache", "candidate"),
      {
        signal: controller.signal,
        onProgress: (_, completed) => {
          if (completed === 3) controller.abort();
        },
      },
    );
    expect(result.status).toBe("cancelled");
    expect(result.completed).toBe(3);
    expect(result.total).toBe(48);
    expect(
      result.branches.every(
        (branch) =>
          !("trace" in branch.result) && !("evidence" in branch.result),
      ),
    ).toBe(true);
    const budget = await runDiscoveryCore(
      "payments",
      42,
      discoveryPolicyFor("payments", "candidate"),
      { maxMs: 0 },
    );
    expect(budget.status).toBe("budget-exceeded");
    expect(budget.completed).toBe(0);
  });

  it("exports an executable settlement regression with the identical seeded kernel and policy guards", async () => {
    const witness = await minimizeFailureCore(
      settlementSuite(),
      discoveryPolicyFor("payments", "candidate"),
      discoveryPolicyFor("payments", "strengthened"),
    );
    const kernel = await readFile(
      new URL("../public/replay-runtime.mjs", import.meta.url),
      "utf8",
    );
    const fetch = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response(kernel));
    const directory = await mkdtemp(join(tmpdir(), "nightshift-exploration-"));
    try {
      const artifact = await createRegressionArtifact(witness);
      const path = join(directory, artifact.filename);
      await writeFile(path, artifact.content);
      const output = execFileSync(
        process.execPath,
        ["--test", "--test-reporter=tap", path],
        { encoding: "utf8" },
      );
      expect(output).toContain("# pass 3");
      expect(output).toContain("# fail 0");
    } finally {
      fetch.mockRestore();
      await rm(directory, { recursive: true, force: true });
    }
  });
});
