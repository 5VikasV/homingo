import { describe, expect, it } from "vitest";
import {
  BASE_CONDITIONS,
  generateControlledSuite,
} from "../src/lib/paradox/conditions";
import { checkCommerce, executeCommerce } from "../src/lib/paradox/commerce";
import { discoveryPolicyFor } from "../src/lib/verification/discovery";
import { evaluateWorkload } from "../src/lib/verification/evaluate";
import type { ConditionValues } from "../src/lib/paradox/types";
import type { ServicePolicy } from "../src/lib/paradox/commerce-types";

const weak: ServicePolicy = {
  atomicInventory: false,
  deduplicateFulfillment: false,
  idempotentAccounting: false,
  refundOnce: false,
};
const guarded: ServicePolicy = {
  atomicInventory: true,
  deduplicateFulfillment: true,
  idempotentAccounting: true,
  refundOnce: true,
};
async function execute(
  scenario: "payments" | "cache",
  changes: Partial<ConditionValues>,
  services = weak,
  policy: "broken" | "candidate" | "strengthened" = "candidate",
) {
  const suite = generateControlledSuite(scenario, 1842, {
    ...BASE_CONDITIONS,
    ...changes,
  });
  const checkout = await evaluateWorkload(
    suite,
    discoveryPolicyFor(scenario, policy),
  );
  return {
    suite,
    checkout,
    commerce: executeCommerce(suite, checkout, services),
  };
}

describe("executed commerce consequences and independent history checks", () => {
  it.each(["payments", "cache"] as const)(
    "%s baseline earns a passing outcome in all five simulated services",
    async (scenario) => {
      const { commerce } = await execute(scenario, {});
      expect(commerce.passed).toBe(true);
      expect(commerce.services).toHaveLength(5);
      expect(commerce.history.length).toBeGreaterThan(0);
      expect(commerce.impact.every((row) => row.atRiskMinor === 0)).toBe(true);
      expect(
        commerce.events.every((event) => event.response.status === 200),
      ).toBe(true);
    },
  );

  it("detects a read/write contradiction despite every service returning success", async () => {
    const { checkout, commerce } = await execute("payments", {
      concurrency: 2,
    });
    expect(checkout.passed).toBe(true);
    expect(
      commerce.events.every((event) => event.response.status === 200),
    ).toBe(true);
    expect(commerce.violations.map((row) => row.id)).toEqual(
      expect.arrayContaining(["lost-update", "inventory-conservation"]),
    );
    const contradiction = commerce.violations.find(
      (row) => row.id === "lost-update",
    )!;
    expect(contradiction.cycle).toHaveLength(3);
    expect(contradiction.cycle?.[0]).toBe(contradiction.cycle?.[2]);
    for (const id of contradiction.transactionIds)
      expect(commerce.history.some((tx) => tx.id === id)).toBe(true);
    expect(
      commerce.edges.some(
        (edge) => edge.from === "orders" && edge.to === "inventory",
      ),
    ).toBe(true);
    expect(commerce.impact[0].atRiskMinor).toBeGreaterThan(0);
  });

  it("executes atomic reservations and idempotent posting on the identical schedule", async () => {
    const { commerce } = await execute(
      "payments",
      { concurrency: 3 },
      guarded,
      "strengthened",
    );
    expect(commerce.passed).toBe(true);
    expect(commerce.state.inventory.available).toBe(0);
    expect(commerce.state.inventory.reservations).toHaveLength(2);
    expect(commerce.state.accounting).toHaveLength(2);
    expect(commerce.impact[0].atRiskMinor).toBe(0);
  });

  it("propagates repeated settlement effects through orders and inventory", async () => {
    const { commerce } = await execute("payments", { duplicateWebhooks: 2 });
    expect(commerce.violations.map((row) => row.id)).toEqual(
      expect.arrayContaining(["duplicate-fulfillment", "overselling"]),
    );
    expect(commerce.services.find((row) => row.id === "orders")?.status).toBe(
      "violated",
    );
    expect(
      commerce.services.find((row) => row.id === "inventory")?.status,
    ).toBe("violated");
    expect(commerce.state.inventory.reservations.length).toBeGreaterThan(
      commerce.input.initialStock,
    );
  });

  it("charges the actually returned quote and catches its authoritative price mismatch", async () => {
    const { checkout, commerce } = await execute("cache", {
      identityCollision: true,
    });
    expect(checkout.incorrectPrices).toBeGreaterThan(0);
    expect(commerce.violations.some((row) => row.id === "business-price")).toBe(
      true,
    );
    expect(commerce.impact[0].priceMismatchMinor).toBeGreaterThan(0);
    expect(commerce.state.payments.map((row) => row.amount)).toEqual(
      checkout.transactions.map((row) => row.amount),
    );
  });

  it("does not trust saved verdicts or erase duplicate captures after compensation", async () => {
    const { commerce } = await execute(
      "payments",
      { ackLosses: 1 },
      weak,
      "broken",
    );
    expect(commerce.state.refunds.length).toBeGreaterThan(0);
    expect(
      commerce.edges.some(
        (row) => row.from === "refunds" && row.to === "accounting",
      ),
    ).toBe(true);
    commerce.passed = true;
    commerce.violations = [];
    expect(
      checkCommerce(commerce).some((row) => row.id === "duplicate-capture"),
    ).toBe(true);
  });

  it("records transaction-state regression at the order service", async () => {
    const { commerce } = await execute("payments", { outOfOrder: true });
    const regression = commerce.violations.find(
      (row) => row.id === "order-state-regression",
    );
    expect(regression?.eventIds.length).toBeGreaterThan(0);
    expect(
      commerce.state.orders.every(
        (row) => row.version === 1 && row.status === "authorized",
      ),
    ).toBe(true);
    const repaired = await execute(
      "payments",
      { outOfOrder: true },
      guarded,
      "strengthened",
    );
    expect(repaired.commerce.passed).toBe(true);
    expect(
      repaired.commerce.state.orders.every(
        (row) => row.version === 2 && row.status === "settled",
      ),
    ).toBe(true);
  });

  it("catches inconsistent financial ownership even when aggregate totals agree", async () => {
    const { commerce } = await execute("payments", {}, guarded, "strengthened");
    commerce.state.accounting[0].tenant = "another-customer";
    expect(
      checkCommerce(commerce).some((row) => row.id === "accounting-identity"),
    ).toBe(true);
    expect(
      checkCommerce(commerce).some((row) => row.id === "accounting-balance"),
    ).toBe(false);
  });

  it("checks repeated delivery against actual captured funds", async () => {
    const suite = generateControlledSuite("payments", 1842, BASE_CONDITIONS);
    const repeated = { ...suite.requests[0], id: "repeat-first", replay: true };
    suite.requests.push(repeated);
    suite.execution!.arrivals.push({ requestId: repeated.id, atMs: 1000 });
    suite.execution!.network.push(
      ...[0, 1, 2].map((attempt) => ({
        requestId: repeated.id,
        attempt,
        delayMs: 24,
        dropAck: false,
      })),
    );
    const checkout = await evaluateWorkload(
      suite,
      discoveryPolicyFor("payments", "strengthened"),
    );
    expect(checkout.passed).toBe(true);
    const unchecked = executeCommerce(suite, checkout, weak);
    expect(unchecked.state.payments).toHaveLength(2);
    expect(
      unchecked.violations.some((row) => row.id === "duplicate-posting"),
    ).toBe(true);
    expect(
      unchecked.violations.some((row) => row.id === "accounting-balance"),
    ).toBe(true);
    expect(executeCommerce(suite, checkout, guarded).passed).toBe(true);
  });

  it("keeps the original inventory state when requests are removed", async () => {
    const original = generateControlledSuite("payments", 1842, BASE_CONDITIONS);
    const suite = {
      ...original,
      requests: original.requests.slice(0, 1),
      commerceInitialStock: 2,
    };
    const checkout = await evaluateWorkload(
      suite,
      discoveryPolicyFor("payments", "strengthened"),
    );
    const commerce = executeCommerce(suite, checkout, guarded);
    expect(commerce.input.initialStock).toBe(2);
    expect(commerce.state.inventory.available).toBe(1);
    expect(commerce.passed).toBe(true);
    expect(() =>
      executeCommerce(
        { ...suite, commerceInitialStock: -1 },
        checkout,
        guarded,
      ),
    ).toThrow("Initial inventory");
  });
});
