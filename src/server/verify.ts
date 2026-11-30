import { randomUUID } from "node:crypto";
import type {
  Evidence,
  ExperimentResult,
  IncidentRun,
  Transaction,
  Variant,
} from "@/lib/types";
import { database } from "./db";
import { branchCases, createBranch } from "./provider";
import { installBranch, sourceDigest } from "./sandbox";
import { publicOrigin } from "./config";
import { completedOperation, completeOperation, readRun } from "./store";

interface CheckoutOutcome {
  item: {
    id: string;
    tenant: string;
    currency: string;
    orderId?: string;
    amount?: number;
    expectedAmount?: number;
  };
  ok: boolean;
  body: Record<string, unknown>;
  elapsed: number;
}

/** Executes HTTP traffic, then independently reads trusted provider records. */
export async function verifySource(
  runId: string,
  source: string,
  variant: Variant,
  seed: number,
  holdout = false,
  label: string = variant,
): Promise<ExperimentResult> {
  const operation = `experiment-${label}-${seed}-${sourceDigest(source).slice(0, 16)}`;
  const previous = await completedOperation<ExperimentResult>(runId, operation);
  if (previous) return previous;
  const stored = await readRun(runId),
    run: IncidentRun = stored.run;
  if (!stored.sandboxUrl) throw new Error("Sandbox service unavailable");
  const hash = sourceDigest(source),
    branchId = `b${randomUUID().replaceAll("-", "")}`;
  const data = branchCases(
    run.scenario,
    seed,
    holdout,
    variant === "healthy",
    hash,
  );
  const token = await createBranch(runId, branchId, data);
  await installBranch(runId, branchId, source);
  const started = performance.now();
  const outcomes: CheckoutOutcome[] = [];
  const provider = `${publicOrigin()}/api/internal/provider`;
  const cases = run.scenario === "payments" ? data.payments : data.catalog;
  async function request(item: (typeof cases)[number]) {
    const begin = performance.now();
    // Fault schedule, expected values and verdicts never enter the patched process.
    const input =
      "orderId" in item
        ? {
            id: item.id,
            tenant: item.tenant,
            orderId: item.orderId,
            currency: item.currency,
            amount: item.amount,
          }
        : {
            id: item.id,
            tenant: item.tenant,
            currency: item.currency,
            productId: item.productId,
            version: item.version,
          };
    try {
      const response = await fetch(`${stored.sandboxUrl}/checkout`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          branchId,
          token,
          provider,
          input,
          scenario: run.scenario,
        }),
        signal: AbortSignal.timeout(20_000),
      });
      const body = (await response.json()) as Record<string, unknown>;
      outcomes.push({
        item,
        body,
        ok: response.ok && body.ok === true,
        elapsed: performance.now() - begin,
      });
    } catch {
      outcomes.push({
        item,
        body: { error: "Request failed or timed out" },
        ok: false,
        elapsed: performance.now() - begin,
      });
    }
  }
  // Preserve cache population order; issue payment concurrency groups concurrently.
  const visited = new Set<string>();
  for (const item of cases) {
    if (visited.has(item.id)) continue;
    if ("concurrentGroup" in item && item.concurrentGroup) {
      const group = data.payments.filter(
        (other) => other.concurrentGroup === item.concurrentGroup,
      );
      group.forEach((other) => visited.add(other.id));
      await Promise.all(group.map(request));
    } else {
      visited.add(item.id);
      await request(item);
    }
  }
  const charges =
    await database()`SELECT id,tenant,order_id,amount FROM ns_charges WHERE branch_id=${branchId}`;
  const branch =
    await database()`SELECT requests FROM ns_branches WHERE id=${branchId}`;
  const identities = new Map<
    string,
    { tenant: string; orderId: string; amount: number }
  >();
  data.payments.forEach((item) =>
    identities.set(JSON.stringify([item.tenant, item.orderId]), item),
  );
  const duplicateCharges = [...identities.values()].reduce(
    (sum, item) =>
      sum +
      Math.max(
        0,
        charges.filter(
          (charge) =>
            charge.tenant === item.tenant && charge.order_id === item.orderId,
        ).length - 1,
      ),
    0,
  );
  const incorrectPrices =
    run.scenario === "cache"
      ? outcomes.filter(
          (item) =>
            item.ok && Number(item.body.amount) !== item.item.expectedAmount,
        ).length
      : 0;
  const correctPaymentRecords = charges.every((charge) => {
    const expected = identities.get(
      JSON.stringify([charge.tenant, charge.order_id]),
    );
    return expected && Number(charge.amount) === expected.amount;
  });
  const fulfilled = outcomes.filter((outcome) => outcome.ok);
  const uniqueFulfilled = new Set(
    fulfilled.map((outcome) =>
      JSON.stringify([outcome.item.tenant, outcome.item.orderId]),
    ),
  );
  const allChargedFulfilled = [...identities.values()].every(
    (item) =>
      !charges.some(
        (charge) =>
          charge.tenant === item.tenant && charge.order_id === item.orderId,
      ) || uniqueFulfilled.has(JSON.stringify([item.tenant, item.orderId])),
  );
  const transactions: Transaction[] = outcomes.map((outcome) => ({
    id: outcome.item.id,
    tenant: outcome.item.tenant,
    currency: outcome.item.currency,
    amount: Number(outcome.body.amount ?? 0),
    expectedAmount: Number(
      outcome.item.amount ?? outcome.item.expectedAmount ?? 0,
    ),
    charges:
      run.scenario === "payments"
        ? charges.filter(
            (charge) =>
              charge.tenant === outcome.item.tenant &&
              charge.order_id === outcome.item.orderId,
          ).length
        : 0,
    status: !outcome.ok
      ? "failed"
      : run.scenario === "cache" &&
          Number(outcome.body.amount) !== outcome.item.expectedAmount
        ? "incorrect"
        : "fulfilled",
    latencyMs: Math.round(outcome.elapsed),
  }));
  const evidence: Evidence[] = outcomes.map((outcome, index) => ({
    id: `${branchId}-${index}`,
    service: run.scenario === "payments" ? "checkout" : "catalog-cache",
    level: !outcome.ok
      ? "error"
      : transactions[index].status === "incorrect" ||
          transactions[index].charges > 1
        ? "warn"
        : "info",
    message: !outcome.ok
      ? `${outcome.item.id}: checkout request failed`
      : run.scenario === "cache"
        ? `${outcome.item.id}: returned ${outcome.body.amount}, authoritative catalog ${outcome.item.expectedAmount}, tenant ${outcome.item.tenant}`
        : `${outcome.item.id}: HTTP 200; provider ledger records ${transactions[index].charges} charge(s) for ${outcome.item.tenant}/${outcome.item.orderId}`,
    traceId: `trace-${branchId}-${index}`,
    elapsedMs: Math.round(outcome.elapsed),
  }));
  const checks =
    run.scenario === "payments"
      ? [
          {
            id: "one-charge",
            label: "Exactly one charge per order",
            passed:
              duplicateCharges === 0 && charges.length === identities.size,
            detail: `${duplicateCharges} duplicate charges across ${identities.size} distinct tenant/order identities`,
          },
          {
            id: "fulfilled",
            label: "Every charged order is fulfilled",
            passed: allChargedFulfilled && outcomes.every((item) => item.ok),
            detail: `${fulfilled.length}/${outcomes.length} checkout operations completed`,
          },
          {
            id: "amount-tenant",
            label: "Correct amount and tenant",
            passed:
              correctPaymentRecords &&
              fulfilled.every(
                (item) =>
                  Number(item.body.amount) === item.item.amount &&
                  item.body.tenant === item.item.tenant,
              ),
            detail:
              "Verified against the provider ledger outside the editable service",
          },
          {
            id: "retries",
            label: "Concurrent and repeated requests are safe",
            passed: duplicateCharges === 0 && allChargedFulfilled,
            detail:
              "Includes concurrent requests, repeated orders, and tenant identity collisions",
          },
        ]
      : [
          {
            id: "prices",
            label: "Every price matches the authoritative catalog",
            passed: incorrectPrices === 0 && outcomes.every((item) => item.ok),
            detail: `${incorrectPrices} incorrect prices in ${outcomes.length} requests`,
          },
          {
            id: "isolation",
            label: "Tenants and currencies stay isolated",
            passed: outcomes.every(
              (item) =>
                item.ok &&
                item.body.tenant === item.item.tenant &&
                item.body.currency ===
                  cases.find((value) => value.id === item.item.id)?.currency,
            ),
            detail:
              "Interleaved tenants/currencies with reversed population order",
          },
          {
            id: "warm-cache",
            label: "Warm-cache requests remain correct",
            passed: incorrectPrices === 0,
            detail:
              "Same seeded population sequence in baseline, control and candidate",
          },
        ];
  const latencies = outcomes.map((item) => item.elapsed).sort((a, b) => a - b);
  const result: ExperimentResult = {
    variant,
    scenario: run.scenario,
    seed,
    sourceHash: hash,
    caseCount: cases.length,
    requestCount: cases.length + Number(branch[0]?.requests ?? 0),
    successRate: outcomes.length
      ? (fulfilled.length / outcomes.length) * 100
      : 0,
    p95Ms: Math.round(
      latencies[Math.max(0, Math.ceil(latencies.length * 0.95) - 1)] ?? 0,
    ),
    duplicateCharges,
    incorrectPrices,
    completedOrders:
      run.scenario === "payments" ? uniqueFulfilled.size : fulfilled.length,
    totalCharges: charges.length,
    checks,
    transactions,
    evidence,
    durationMs: Math.round(performance.now() - started),
    clock: "wall",
    passed: checks.every((check) => check.passed),
  };
  await completeOperation(runId, operation, result);
  return result;
}
