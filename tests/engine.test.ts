import { describe, expect, it } from "vitest";
import { hashSource, runExperiment } from "../src/lib/engine";
import { getSource, getSources } from "../src/lib/scenarios";
import { generateCacheCases, generatePaymentCases } from "../src/lib/workload";
import type { ScenarioId } from "../src/lib/types";

describe("independent business verification", () => {
  for (const scenario of ["payments", "cache"] satisfies ScenarioId[]) {
    for (const seed of [0, 1, 42, 8317, 0xffffffff]) {
      it(`${scenario}: broken and naive controls fail; repair passes (seed ${seed})`, async () => {
        const [broken, control, repaired, healthy] = await Promise.all([
          runExperiment(scenario, "broken", seed),
          runExperiment(scenario, "control", seed),
          runExperiment(scenario, "repaired", seed),
          runExperiment(scenario, "healthy", seed),
        ]);
        expect(broken.passed).toBe(false);
        expect(control.passed).toBe(false);
        expect(repaired.passed).toBe(true);
        expect(healthy.passed).toBe(true);
        expect(broken.caseCount).toBe(24);
        expect(repaired.caseCount).toBe(24);
        expect(repaired.clock).toBe("modeled");
        expect(broken.sourceHash).not.toBe(repaired.sourceHash);
        expect(repaired.sourceHash).toMatch(/^[a-f0-9]{64}$/);
        expect(repaired.sourceHash).toBe(
          await hashSource(getSources(scenario).after),
        );
        expect(repaired.passed).toBe(
          repaired.checks.every((check) => check.passed),
        );
        if (scenario === "payments") {
          expect(broken.successRate).toBe(100);
          expect(repaired.successRate).toBe(100);
          expect(broken.duplicateCharges).toBeGreaterThan(
            control.duplicateCharges,
          );
          expect(control.duplicateCharges).toBeGreaterThan(0);
          expect(repaired.duplicateCharges).toBe(0);
          expect(repaired.totalCharges).toBe(repaired.completedOrders);
          expect(
            control.evidence.some((row) =>
              row.message.includes("504 after charge commit"),
            ),
          ).toBe(true);
          expect(
            repaired.evidence.some((row) =>
              row.message.includes("504 after charge commit"),
            ),
          ).toBe(true);
        } else {
          expect(broken.successRate).toBe(100);
          expect(broken.incorrectPrices).toBeGreaterThan(0);
          expect(control.incorrectPrices).toBeGreaterThan(0);
          expect(repaired.incorrectPrices).toBe(0);
        }
      });
    }
  }

  it("keeps seeded workload and fault schedules reproducible", async () => {
    const a = await runExperiment("payments", "broken", 42);
    const b = await runExperiment("payments", "broken", 42);
    expect({ ...a, durationMs: 0 }).toEqual({ ...b, durationMs: 0 });
    const different = await runExperiment("payments", "broken", 43);
    expect(a.transactions).not.toEqual(different.transactions);
  });

  it("holds out a distinct corpus while retaining difficult cases", async () => {
    const publicCases = generatePaymentCases(89);
    const privateCases = generatePaymentCases(89, true);
    expect(privateCases).toHaveLength(12);
    expect(publicCases).toHaveLength(24);
    expect(privateCases[0].orderId).not.toBe(publicCases[0].orderId);
    expect(privateCases.some((item) => item.concurrentGroup)).toBe(true);
    expect(privateCases.some((item) => item.replay)).toBe(true);
    expect(
      privateCases.some((item, index) =>
        privateCases.some(
          (other, otherIndex) =>
            index !== otherIndex &&
            item.orderId === other.orderId &&
            item.tenant !== other.tenant,
        ),
      ),
    ).toBe(true);
    for (const scenario of ["payments", "cache"] satisfies ScenarioId[]) {
      expect((await runExperiment(scenario, "repaired", 89, true)).passed).toBe(
        true,
      );
      expect((await runExperiment(scenario, "broken", 89, true)).passed).toBe(
        false,
      );
    }
  });

  it("checks actual ledger arithmetic and concurrent idempotency", async () => {
    const result = await runExperiment("payments", "broken", 717);
    expect(result.totalCharges).toBe(
      result.transactions.reduce(
        (total, transaction) => total + transaction.charges,
        0,
      ),
    );
    expect(result.duplicateCharges).toBe(
      result.transactions.reduce(
        (total, transaction) => total + Math.max(0, transaction.charges - 1),
        0,
      ),
    );
    expect(
      result.checks.find((check) => check.id === "concurrent-retry")?.passed,
    ).toBe(false);
  });

  it("keeps citations unique across scenarios, branches, and held-out corpora", async () => {
    const results = await Promise.all(
      (["payments", "cache"] as const).flatMap((scenario) =>
        (["broken", "control", "repaired"] as const).flatMap((variant) => [
          runExperiment(scenario, variant, 1842),
          runExperiment(scenario, variant, 1842, true),
        ]),
      ),
    );
    const ids = results.flatMap((result) =>
      result.evidence.map((row) => row.id),
    );
    expect(new Set(ids).size).toBe(ids.length);
    for (const result of results) {
      const corpus = result.caseCount === 12 ? "holdout" : "diagnostic";
      expect(
        result.evidence.every((row) =>
          row.id.startsWith(`${result.scenario}-${result.variant}-${corpus}-`),
        ),
      ).toBe(true);
      expect(
        result.evidence.every((row) => row.traceId.startsWith(`${corpus}-`)),
      ).toBe(true);
      expect(result.sourceHash).toBe(
        await hashSource(getSource(result.scenario, result.variant)),
      );
    }
  });

  it("varies tenant population order and tests price changes in warm cache", () => {
    const a = generateCacheCases(1);
    const b = generateCacheCases(2);
    expect(a[0].tenant).not.toBe(b[0].tenant);
    expect(a[0].productId).toBe(a[3].productId);
    expect(a[0].version).not.toBe(a[3].version);
    expect(a[0].expectedAmount).not.toBe(a[3].expectedAmount);
  });

  it("preserves monetary units for the transaction inspector", async () => {
    const payment = await runExperiment("payments", "repaired", 42);
    const catalog = await runExperiment("cache", "repaired", 42);
    expect(payment.transactions.every((row) => row.currency === "INR")).toBe(
      true,
    );
    expect(new Set(catalog.transactions.map((row) => row.currency))).toEqual(
      new Set(["USD", "EUR"]),
    );
  });

  it("displays executable policy modules matching the model's key behavior", () => {
    for (const scenario of ["payments", "cache"] satisfies ScenarioId[]) {
      for (const variant of ["broken", "control", "repaired"] as const) {
        // Only the project's own trusted templates are evaluated, never model/user input.
        const module = new Function(
          getSource(scenario, variant).replaceAll("export ", "") +
            `\nreturn { policy, ${scenario === "payments" ? "paymentKey" : "cacheKey"} };`,
        )();
        if (scenario === "payments") {
          const first = module.paymentKey({
            tenant: "atlas",
            orderId: "42",
            attempt: 0,
          });
          const retry = module.paymentKey({
            tenant: "atlas",
            orderId: "42",
            attempt: 1,
          });
          expect(first === retry).toBe(variant === "repaired");
          expect(module.policy.timeoutMs).toBe(
            variant === "control" ? 500 : 100,
          );
        } else {
          const first = module.cacheKey({
            tenant: "atlas",
            currency: "USD",
            productId: "42",
            version: 1,
          });
          const other = module.cacheKey({
            tenant: "orbit",
            currency: "EUR",
            productId: "42",
            version: 2,
          });
          expect(first !== other).toBe(variant === "repaired");
        }
      }
    }
  });

  it("rejects unsupported seeds instead of silently collapsing them", async () => {
    await expect(runExperiment("payments", "broken", -1)).rejects.toThrow(
      "Seed",
    );
    await expect(
      runExperiment("payments", "broken", Number.NaN),
    ).rejects.toThrow("Seed");
  });
});
