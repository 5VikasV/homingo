/** NIGHTSHIFT portable reference kernel for deterministic transaction replay. */
export const RUNTIME_VERSION = "nightshift-replay/2.0.0";

const identity = (request) => JSON.stringify([request.tenant, request.orderId]);
const catalogIdentity = (request) =>
  JSON.stringify([
    request.tenant,
    request.currency,
    request.productId,
    request.version,
  ]);
const clone = (value) => JSON.parse(JSON.stringify(value));
const p95 = (values) =>
  [...values].sort((a, b) => a - b)[
    Math.max(0, Math.ceil(values.length * 0.95) - 1)
  ] || 0;

export function encodeIdentity(request, policy) {
  const values = policy.identityFields.map((field) => request[field] ?? null);
  return policy.encoding === "tuple"
    ? JSON.stringify(values)
    : values.map(String).join(":");
}

export function policySource(policy) {
  const allowed = new Set([
    "tenant",
    "orderId",
    "attempt",
    "currency",
    "productId",
    "version",
  ]);
  if (!policy.identityFields.every((field) => allowed.has(field)))
    throw new Error("Unsupported identity field.");
  const name = policy.scenario === "payments" ? "paymentKey" : "cacheKey";
  const values = policy.identityFields
    .map((field) => `(input[${JSON.stringify(field)}] ?? null)`)
    .join(", ");
  const expression =
    policy.encoding === "tuple"
      ? `JSON.stringify([${values}])`
      : `[${values}].map(String).join(":")`;
  return `export const policy = ${JSON.stringify({ maxAttempts: policy.maxAttempts, timeoutMs: policy.timeoutMs, cacheEnabled: policy.cacheEnabled, namespace: policy.namespace }, null, 2)};\n\nexport function ${name}(input) {\n  return ${expression};\n}\n`;
}

function paymentReplay(suite, policy) {
  const ledger = new Map();
  const counters = new Map();
  const observations = [];
  const evidence = [];
  let requestCount = 0;
  const addEvidence = (item, service, level, message, elapsedMs) =>
    evidence.push({
      id: `${suite.id}-${policy.id}-ev-${evidence.length + 1}`,
      service,
      level,
      message,
      traceId: item.id,
      elapsedMs,
    });
  const chargesFor = (item) =>
    [...ledger.values()].filter(
      (row) => row.tenant === item.tenant && row.orderId === item.orderId,
    );
  const maxAttempts = Math.max(1, Math.min(5, Number(policy.maxAttempts) || 1));
  const timeout = Math.max(1, Number(policy.timeoutMs) || 100);

  function executeGroup(items) {
    const jobs = items.map((item) => ({
      item,
      attempt: 0,
      elapsed: 12,
      done: false,
      fulfilled: false,
      returned: null,
      chargesBefore: chargesFor(item).length,
    }));
    // Each round commits a single atomic provider operation per pending request.
    // This preserves deterministic interleaving for concurrent request groups.
    while (jobs.some((job) => !job.done)) {
      for (const job of jobs) {
        if (job.done) continue;
        const item = job.item;
        const key = encodeIdentity({ ...item, attempt: job.attempt }, policy);
        const logicalId = identity(item);
        const schedule = suite.faults[logicalId] || {
          lostAcks: 0,
          slowAckMs: 0,
        };
        let charge = ledger.get(key);
        const replay = Boolean(charge);
        requestCount++;
        if (!charge) {
          charge = {
            id: `ch_${suite.seed.toString(36)}_${ledger.size + 1}`,
            tenant: item.tenant,
            orderId: item.orderId,
            amount: item.amount,
            currency: item.currency,
            key,
          };
          ledger.set(key, charge);
          addEvidence(
            item,
            "payment-provider",
            "info",
            `Committed ${charge.id} for ${item.tenant}/${item.orderId}; key=${key}`,
            job.elapsed,
          );
        }
        const call = (counters.get(logicalId) || 0) + 1;
        counters.set(logicalId, call);
        const lost = call <= schedule.lostAcks;
        const slow =
          call === schedule.lostAcks + 1 && schedule.slowAckMs > timeout;
        if (lost || slow) {
          job.elapsed += lost ? 42 : timeout;
          addEvidence(
            item,
            "payment-gateway",
            "error",
            lost
              ? `Acknowledgement lost after payment committed for ${item.tenant}/${item.orderId}; attempt ${job.attempt + 1}`
              : `Client deadline ${timeout}ms exceeded after payment committed; attempt ${job.attempt + 1}`,
            job.elapsed,
          );
          job.attempt++;
          if (job.attempt >= maxAttempts) job.done = true;
          continue;
        }
        job.elapsed +=
          call === schedule.lostAcks + 1 && schedule.slowAckMs
            ? schedule.slowAckMs
            : replay
              ? 18
              : 34;
        job.fulfilled = true;
        job.returned = charge;
        job.done = true;
        addEvidence(
          item,
          "checkout-api",
          replay &&
            (charge.tenant !== item.tenant || charge.orderId !== item.orderId)
            ? "error"
            : "info",
          replay
            ? `Replayed ${charge.id} owned by ${charge.tenant}/${charge.orderId} for request ${item.tenant}/${item.orderId}`
            : `Checkout completed for ${item.tenant}/${item.orderId}`,
          job.elapsed,
        );
      }
    }
    for (const job of jobs)
      observations.push({ ...job, chargesAfter: chargesFor(job.item).length });
  }

  const visited = new Set();
  for (const item of suite.requests) {
    if (visited.has(item.id)) continue;
    const group = item.concurrentGroup
      ? suite.requests.filter(
          (row) => row.concurrentGroup === item.concurrentGroup,
        )
      : [item];
    group.forEach((row) => visited.add(row.id));
    executeGroup(group);
  }
  const expected = new Map(suite.requests.map((row) => [identity(row), row]));
  const counts = [...expected.values()].map((item) => chargesFor(item).length);
  const duplicateCharges = counts.reduce(
    (sum, count) => sum + Math.max(0, count - 1),
    0,
  );
  const correctResponse = (row) =>
    row.fulfilled &&
    row.returned.tenant === row.item.tenant &&
    row.returned.orderId === row.item.orderId &&
    row.returned.amount === row.item.amount &&
    row.returned.currency === row.item.currency;
  const completedOrders = [...expected.keys()].filter((key) =>
    observations.some(
      (row) => identity(row.item) === key && correctResponse(row),
    ),
  ).length;
  const correctRecords = [...ledger.values()].every((charge) => {
    const item = expected.get(JSON.stringify([charge.tenant, charge.orderId]));
    return (
      item && item.amount === charge.amount && item.currency === charge.currency
    );
  });
  const checks = [
    {
      id: "one-charge",
      label: "One payment for each order",
      passed: counts.every((count) => count === 1),
      detail: `${ledger.size} recorded payments for ${expected.size} distinct customer/order identities; ${duplicateCharges} extra charges.`,
    },
    {
      id: "fulfillment",
      label: "Every order gets its own payment",
      passed: completedOrders === expected.size,
      detail: `${completedOrders}/${expected.size} orders received their own correct payment after bounded retries.`,
    },
    {
      id: "amount-tenant",
      label: "Correct customer and amount",
      passed: correctRecords && observations.every(correctResponse),
      detail:
        "Returned payment ownership, amount, currency, and order identity are checked against the requested operation.",
    },
    {
      id: "concurrent-retry",
      label: "Parallel requests stay idempotent",
      passed: suite.requests
        .filter((item) => item.concurrentGroup)
        .every((item) => chargesFor(item).length === 1),
      detail:
        "Concurrent groups execute as interleaved atomic provider operations.",
    },
    {
      id: "repeat-order",
      label: "Repeated requests add no charge",
      passed: observations
        .filter((row) => row.item.replay)
        .every(
          (row) =>
            (row.chargesBefore === 0 ||
              row.chargesAfter === row.chargesBefore) &&
            chargesFor(row.item).length === 1 &&
            correctResponse(row),
        ),
      detail:
        "Whichever request arrives first may create the payment; later repeats must return that same operation.",
    },
  ];
  const transactions = [...expected.values()].map((item) => {
    const rows = observations.filter(
      (row) => identity(row.item) === identity(item),
    );
    const successful = rows.find((row) => row.fulfilled);
    const count = chargesFor(item).length;
    return {
      id: item.orderId,
      tenant: item.tenant,
      currency: item.currency,
      amount: successful?.returned?.amount || 0,
      expectedAmount: item.amount,
      charges: count,
      status:
        rows.some(correctResponse) && count === 1
          ? "fulfilled"
          : successful
            ? "incorrect"
            : "failed",
      latencyMs: Math.max(0, ...rows.map((row) => row.elapsed)),
    };
  });
  return {
    caseCount: suite.requests.length,
    requestCount,
    successRate: suite.requests.length
      ? (observations.filter((row) => row.fulfilled).length /
          suite.requests.length) *
        100
      : 100,
    p95Ms: p95(observations.map((row) => row.elapsed)),
    duplicateCharges,
    incorrectPrices: 0,
    completedOrders,
    totalCharges: ledger.size,
    checks,
    transactions,
    evidence,
  };
}

function cacheReplay(suite, policy) {
  const authoritative = new Map(
    suite.initial.catalog.map((row) => [catalogIdentity(row), row]),
  );
  const cache = new Map(
    suite.initial.warmCache.map((entry) => [entry.key, clone(entry.record)]),
  );
  const evidence = [];
  const observations = [];
  for (const item of suite.requests) {
    const expected = authoritative.get(catalogIdentity(item));
    const key = `${policy.namespace}:${encodeIdentity(item, policy)}`;
    const hit = policy.cacheEnabled && cache.has(key);
    const record = hit ? cache.get(key) : expected;
    if (!hit && record && policy.cacheEnabled) cache.set(key, clone(record));
    const correctIdentity =
      Boolean(record) && catalogIdentity(record) === catalogIdentity(item);
    const correctAmount =
      Boolean(expected && record) && record.amount === expected.amount;
    const elapsed = hit ? 7 : 38;
    observations.push({
      item,
      expected,
      record,
      correctIdentity,
      correctAmount,
      elapsed,
    });
    evidence.push({
      id: `${suite.id}-${policy.id}-ev-${evidence.length + 1}`,
      service: "catalog-api",
      level: !record || !correctIdentity || !correctAmount ? "error" : "info",
      message: !record
        ? `No authoritative price for ${item.tenant}/${item.currency}/${item.productId}`
        : `${hit ? "Cache hit" : "Catalog read"}: ${item.tenant}/${item.currency}/${item.productId} v${item.version}; returned ${record.amount} for ${record.tenant}/${record.currency}, expected ${expected?.amount}; key=${key}`,
      traceId: item.id,
      elapsedMs: elapsed,
    });
  }
  const incorrectPrices = observations.filter(
    (row) => !row.correctIdentity || !row.correctAmount,
  ).length;
  const checks = [
    {
      id: "correct-price",
      label: "Every customer gets the correct price",
      passed: observations.every((row) => row.correctAmount),
      detail: `${incorrectPrices} incorrect responses across ${observations.length} catalog requests.`,
    },
    {
      id: "tenant-isolation",
      label: "Customer and currency stay isolated",
      passed: observations.every(
        (row) =>
          Boolean(row.record) &&
          row.record.tenant === row.item.tenant &&
          row.record.currency === row.item.currency,
      ),
      detail:
        "Cache response ownership is compared with authoritative customer/currency identity.",
    },
    {
      id: "price-version",
      label: "Price versions stay current",
      passed: observations.every(
        (row) =>
          Boolean(row.record) &&
          row.record.version === row.item.version &&
          row.record.productId === row.item.productId,
      ),
      detail:
        "Requested version and product must match the returned record, independent of request position.",
    },
    {
      id: "warm-cache",
      label: "Warm cache preserves correct outcomes",
      passed: observations.every(
        (row) => row.correctIdentity && row.correctAmount,
      ),
      detail: `${suite.initial.warmCache.length} initial cache records stayed fixed throughout the experiment.`,
    },
    {
      id: "availability",
      label: "Catalog requests complete",
      passed: observations.every((row) => Boolean(row.record)),
      detail: `${observations.filter((row) => row.record).length}/${observations.length} requests completed.`,
    },
  ];
  const transactions = observations.map((row) => ({
    id: row.item.id,
    tenant: row.item.tenant,
    currency: row.item.currency,
    amount: row.record?.amount || 0,
    expectedAmount: row.expected?.amount || 0,
    charges: 0,
    status: !row.record
      ? "failed"
      : row.correctIdentity && row.correctAmount
        ? "fulfilled"
        : "incorrect",
    latencyMs: row.elapsed,
  }));
  return {
    caseCount: suite.requests.length,
    requestCount: suite.requests.length,
    successRate: suite.requests.length
      ? (observations.filter((row) => row.record).length /
          suite.requests.length) *
        100
      : 100,
    p95Ms: p95(observations.map((row) => row.elapsed)),
    duplicateCharges: 0,
    incorrectPrices,
    completedOrders: suite.requests.length - incorrectPrices,
    totalCharges: 0,
    checks,
    transactions,
    evidence,
  };
}

export function evaluateKernel(suite, policy) {
  if (suite.scenario !== policy.scenario)
    throw new Error("Policy and workload belong to different systems.");
  if (!Array.isArray(suite.requests) || suite.requests.length > 256)
    throw new Error("Workload must contain at most 256 requests.");
  const started = performance.now();
  const result =
    suite.scenario === "payments"
      ? paymentReplay(suite, policy)
      : cacheReplay(suite, policy);
  return {
    ...result,
    scenario: suite.scenario,
    seed: suite.seed,
    suiteId: suite.id,
    policyId: policy.id,
    sourceHash: "",
    passed: result.checks.every((check) => check.passed),
    durationMs: Number((performance.now() - started).toFixed(3)),
    clock: "modeled",
  };
}
