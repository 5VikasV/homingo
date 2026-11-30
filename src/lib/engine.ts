import { getPolicy, getSource } from "./scenarios";
import {
  generateCacheCases,
  generatePaymentCases,
  type PaymentCase,
} from "./workload";
import type {
  Check,
  Evidence,
  ExperimentResult,
  ScenarioId,
  Transaction,
  Variant,
} from "./types";

export async function hashSource(source: string): Promise<string> {
  const bytes = new TextEncoder().encode(source);
  const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}

function percentile95(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil(sorted.length * 0.95) - 1)] ?? 0;
}

interface Charge {
  id: string;
  tenant: string;
  orderId: string;
  amount: number;
  key: string;
}
interface PaymentObservation {
  item: PaymentCase;
  fulfilled: boolean;
  amount: number;
  latencyMs: number;
  chargesBefore: number;
  chargesAfter: number;
}

function paymentExperiment(variant: Variant, seed: number, holdout: boolean) {
  const cases = generatePaymentCases(seed, holdout);
  const policy = getPolicy("payments", variant);
  const fixed = variant === "healthy" || variant === "repaired";
  const ledger = new Map<string, Charge>();
  const gatewaySeen = new Set<string>();
  const evidence: Evidence[] = [];
  const observations: PaymentObservation[] = [];
  let requestCount = 0;

  const scope = (item: PaymentCase) =>
    JSON.stringify([item.tenant, item.orderId]);
  const chargesFor = (item: PaymentCase) =>
    [...ledger.values()].filter(
      (row) => row.tenant === item.tenant && row.orderId === item.orderId,
    );
  const addEvidence = (
    item: PaymentCase,
    service: string,
    level: Evidence["level"],
    message: string,
    elapsedMs: number,
  ) => {
    evidence.push({
      id: `ev-${seed.toString(36)}-${evidence.length + 1}`,
      service,
      level,
      message,
      traceId: item.id,
      elapsedMs,
    });
  };

  async function checkout(item: PaymentCase): Promise<void> {
    let latencyMs = 12;
    let fulfilled = false;
    let receivedAmount = 0;
    const chargesBefore = chargesFor(item).length;
    for (let attempt = 0; attempt < policy.maxAttempts; attempt++) {
      requestCount++;
      const key = fixed
        ? JSON.stringify([item.tenant, item.orderId])
        : `${item.tenant}:${item.orderId}:${attempt}`;
      let charge = ledger.get(key);
      const existing = !!charge;
      if (!charge) {
        // The provider commits atomically before an acknowledgement can be lost.
        charge = {
          id: `ch_${seed.toString(36)}_${ledger.size + 1}`,
          tenant: item.tenant,
          orderId: item.orderId,
          amount: item.amount,
          key,
        };
        ledger.set(key, charge);
        addEvidence(
          item,
          "payment-provider",
          "info",
          `Charge ${charge.id} committed for ${item.tenant}/${item.orderId}; key=${key}`,
          latencyMs,
        );
      }
      const firstGatewayCall = !gatewaySeen.has(scope(item));
      gatewaySeen.add(scope(item));
      const fault = variant === "healthy" ? "none" : item.fault;
      // Yield AFTER the atomic provider mutation so paired requests actually interleave.
      await Promise.resolve();
      if (firstGatewayCall && !existing && fault === "lost_ack") {
        latencyMs += 42;
        addEvidence(
          item,
          "payment-gateway",
          "error",
          `504 after charge commit; response acknowledgement lost for ${item.orderId}`,
          latencyMs,
        );
        addEvidence(
          item,
          "checkout-api",
          "warn",
          `Retrying payment attempt ${attempt + 1}; operation identity key=${key}`,
          latencyMs,
        );
        continue;
      }
      if (firstGatewayCall && !existing && fault === "slow_ack") {
        const ackDelay = 180;
        if (ackDelay > policy.timeoutMs) {
          latencyMs += policy.timeoutMs;
          addEvidence(
            item,
            "checkout-api",
            "warn",
            `Client deadline ${policy.timeoutMs}ms exceeded after provider commit; retry scheduled`,
            latencyMs,
          );
          continue;
        }
        latencyMs += ackDelay;
      } else {
        latencyMs += existing ? 18 : 34;
      }
      receivedAmount = charge.amount;
      fulfilled = true;
      if (existing)
        addEvidence(
          item,
          "payment-provider",
          "info",
          `Idempotency replay: returned existing charge ${charge.id}; no new debit`,
          latencyMs,
        );
      addEvidence(
        item,
        "checkout-api",
        "info",
        `200 order fulfilled; ${item.tenant}/${item.orderId}`,
        latencyMs,
      );
      break;
    }
    observations.push({
      item,
      fulfilled,
      amount: receivedAmount,
      latencyMs,
      chargesBefore,
      chargesAfter: chargesFor(item).length,
    });
  }

  return (async () => {
    for (let index = 0; index < cases.length; index++) {
      const item = cases[index];
      if (
        item.concurrentGroup &&
        cases[index + 1]?.concurrentGroup === item.concurrentGroup
      ) {
        await Promise.all([checkout(item), checkout(cases[++index])]);
      } else {
        await checkout(item);
      }
    }
    const uniqueOrders = new Map<string, PaymentCase>();
    for (const item of cases) uniqueOrders.set(scope(item), item);
    const chargeCounts = [...uniqueOrders.values()].map(
      (item) => chargesFor(item).length,
    );
    const duplicateCharges = chargeCounts.reduce(
      (sum, count) => sum + Math.max(0, count - 1),
      0,
    );
    const fulfilled = [...uniqueOrders.values()].filter((item) =>
      observations.some(
        (row) => scope(row.item) === scope(item) && row.fulfilled,
      ),
    );
    const correctAmounts = observations.every(
      (row) => !row.fulfilled || row.amount === row.item.amount,
    );
    const completedOrders = fulfilled.length;
    const checks: Check[] = [
      {
        id: "one-charge",
        label: "Exactly one charge per order",
        passed: chargeCounts.every((count) => count === 1),
        detail: `${duplicateCharges} extra charges across ${uniqueOrders.size} distinct tenant/order identities.`,
      },
      {
        id: "fulfillment",
        label: "Every charged order is fulfilled",
        passed: completedOrders === uniqueOrders.size,
        detail: `${completedOrders}/${uniqueOrders.size} distinct orders fulfilled after bounded retries.`,
      },
      {
        id: "amount-tenant",
        label: "Correct tenant and amount",
        passed:
          correctAmounts &&
          [...ledger.values()].every(
            (row) =>
              uniqueOrders.get(JSON.stringify([row.tenant, row.orderId]))
                ?.amount === row.amount,
          ),
        detail:
          "Charge records are checked against the workload's authoritative tenant/order amounts.",
      },
      {
        id: "concurrent-retry",
        label: "Concurrent retries remain idempotent",
        passed: cases
          .filter((item) => item.concurrentGroup)
          .every((item) => chargesFor(item).length === 1),
        detail: `${new Set(cases.filter((item) => item.concurrentGroup).map((item) => item.concurrentGroup)).size} concurrent request pairs checked against the same atomic ledger.`,
      },
      {
        id: "repeat-order",
        label: "Repeated checkout adds no charge",
        passed: observations
          .filter((row) => row.item.replay)
          .every(
            (row) =>
              row.chargesAfter === row.chargesBefore && row.chargesAfter === 1,
          ),
        detail:
          "Replay requests must return the original payment without retaining a duplicate debit.",
      },
    ];
    const transactions: Transaction[] = [...uniqueOrders.values()].map(
      (item) => {
        const rows = observations.filter(
          (row) => scope(row.item) === scope(item),
        );
        const count = chargesFor(item).length;
        const successful = rows.find((row) => row.fulfilled);
        return {
          id: `${item.orderId}/${item.tenant}`,
          tenant: item.tenant,
          currency: item.currency,
          amount: successful?.amount ?? 0,
          expectedAmount: item.amount,
          charges: count,
          status: !successful
            ? "failed"
            : count !== 1 || successful.amount !== item.amount
              ? "incorrect"
              : "fulfilled",
          latencyMs: Math.max(...rows.map((row) => row.latencyMs)),
        };
      },
    );
    return {
      caseCount: cases.length,
      requestCount,
      // User-facing checkout responses can be green while the provider ledger is wrong.
      successRate: Number(
        (
          (observations.filter((row) => row.fulfilled).length / cases.length) *
          100
        ).toFixed(1),
      ),
      p95Ms: percentile95(observations.map((row) => row.latencyMs)),
      duplicateCharges,
      incorrectPrices: 0,
      completedOrders,
      totalCharges: ledger.size,
      checks,
      transactions,
      evidence,
      passed: checks.every((check) => check.passed),
    };
  })();
}

function cacheExperiment(variant: Variant, seed: number, holdout: boolean) {
  const cases = generateCacheCases(seed, holdout);
  const policy = getPolicy("cache", variant);
  const fixed = variant === "healthy" || variant === "repaired";
  const cache = new Map<string, number>();
  const evidence: Evidence[] = [];
  const transactions: Transaction[] = [];
  let incorrectPrices = 0;
  const authoritative = new Map(
    cases.map((item) => [
      JSON.stringify([
        item.tenant,
        item.currency,
        item.productId,
        item.version,
      ]),
      item.expectedAmount,
    ]),
  );
  // All branches start with the same warm, stale v1 product-only entries.
  for (const item of cases.filter((row) => row.warm))
    cache.set(`v1:${item.productId}`, item.expectedAmount + 2200);
  const addEvidence = (
    index: number,
    service: string,
    level: Evidence["level"],
    message: string,
    elapsedMs: number,
  ) =>
    evidence.push({
      id: `ev-${seed.toString(36)}-${evidence.length + 1}`,
      service,
      level,
      message,
      traceId: cases[index].id,
      elapsedMs,
    });

  for (const [index, item] of cases.entries()) {
    const identity = JSON.stringify([
      item.tenant,
      item.currency,
      item.productId,
      item.version,
    ]);
    const key = `${policy.namespace}:${fixed ? identity : item.productId}`;
    const hit = policy.cacheEnabled && cache.has(key);
    const expected = authoritative.get(identity)!;
    const amount = hit ? cache.get(key)! : expected;
    const latencyMs = hit ? 7 : 38;
    if (!hit && policy.cacheEnabled) cache.set(key, amount);
    addEvidence(
      index,
      "catalog-api",
      "info",
      `200 ${item.tenant}/${item.currency}/${item.productId} v${item.version}; ${hit ? "HIT" : "MISS"} key=${key}; amount=${amount}`,
      latencyMs,
    );
    if (amount !== expected) {
      incorrectPrices++;
      addEvidence(
        index,
        "price-auditor",
        "error",
        `Price mismatch: returned ${amount}, authoritative ${expected}; tenant=${item.tenant} currency=${item.currency}`,
        latencyMs,
      );
    }
    transactions.push({
      id: item.id,
      tenant: item.tenant,
      currency: item.currency,
      amount,
      expectedAmount: expected,
      charges: 0,
      status: amount === expected ? "fulfilled" : "incorrect",
      latencyMs,
    });
  }
  const tenantCorrect = transactions.every(
    (row) => row.amount === row.expectedAmount,
  );
  const currencyCorrect = cases.every(
    (item, index) =>
      transactions[index].amount ===
      authoritative.get(
        JSON.stringify([
          item.tenant,
          item.currency,
          item.productId,
          item.version,
        ]),
      ),
  );
  const warmCorrect = cases.every(
    (item, index) =>
      !item.warm || transactions[index].amount === item.expectedAmount,
  );
  const versionCorrect = cases.every(
    (item, index) =>
      index % 4 !== 3 || transactions[index].amount === item.expectedAmount,
  );
  const checks: Check[] = [
    {
      id: "tenant-isolation",
      label: "Prices stay inside their tenant",
      passed: tenantCorrect,
      detail: `${incorrectPrices} incorrect prices across ${cases.length} interleaved catalog requests.`,
    },
    {
      id: "currency-isolation",
      label: "Currency is part of price identity",
      passed: currencyCorrect,
      detail:
        "USD and EUR requests share product identifiers but must use distinct authoritative prices.",
    },
    {
      id: "warm-cache",
      label: "Previously warm entries cannot leak",
      passed: warmCorrect,
      detail:
        "Every branch starts with the same warm v1 cache; the repaired namespace excludes stale entries.",
    },
    {
      id: "price-version",
      label: "New price versions invalidate old values",
      passed: versionCorrect,
      detail:
        "The fourth request in each group changes the authoritative price version.",
    },
    {
      id: "http-availability",
      label: "Catalog remains available",
      passed: transactions.length === cases.length,
      detail: `${cases.length}/${cases.length} HTTP 200 responses. Availability alone does not establish correctness.`,
    },
  ];
  return {
    caseCount: cases.length,
    requestCount: cases.length,
    successRate: 100,
    p95Ms: percentile95(transactions.map((row) => row.latencyMs)),
    duplicateCharges: 0,
    incorrectPrices,
    completedOrders: cases.length - incorrectPrices,
    totalCharges: 0,
    checks,
    transactions,
    evidence,
    passed: checks.every((check) => check.passed),
  };
}

/**
 * Execute the guided, bounded application model. No model call or arbitrary code
 * evaluation occurs here. Latencies are logical durations of the modeled gateway;
 * durationMs measures the actual computation. Live runs use an HTTP test driver.
 */
export async function runExperiment(
  scenario: ScenarioId,
  variant: Variant,
  seed: number,
  holdout = false,
): Promise<ExperimentResult> {
  if (!Number.isSafeInteger(seed) || seed < 0 || seed > 0xffffffff)
    throw new Error("Seed must be an unsigned 32-bit integer.");
  if (scenario !== "payments" && scenario !== "cache")
    throw new Error("Unknown scenario.");
  if (!["healthy", "broken", "control", "repaired"].includes(variant))
    throw new Error("Unknown experiment variant.");
  const started = performance.now();
  const sourceHash = await hashSource(getSource(scenario, variant));
  const result =
    scenario === "payments"
      ? await paymentExperiment(variant, seed, holdout)
      : cacheExperiment(variant, seed, holdout);
  const corpus = holdout ? "holdout" : "diagnostic";
  const evidence = result.evidence.map((row) => ({
    ...row,
    id: `${scenario}-${variant}-${corpus}-${row.id}`,
    // Diagnostic branches share request identities for comparison; the held-out
    // corpus must remain distinguishable when reports combine both sets.
    traceId: `${corpus}-${row.traceId}`,
  }));
  return {
    ...result,
    evidence,
    variant,
    scenario,
    seed,
    sourceHash,
    durationMs: Number((performance.now() - started).toFixed(3)),
    clock: "modeled",
  };
}
