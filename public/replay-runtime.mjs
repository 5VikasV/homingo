/** NIGHTSHIFT portable reference kernel for deterministic transaction replay. */
export const RUNTIME_VERSION = "nightshift-replay/3.0.0";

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
  return `export const policy = ${JSON.stringify({ maxAttempts: policy.maxAttempts, timeoutMs: policy.timeoutMs, cacheEnabled: policy.cacheEnabled, namespace: policy.namespace, ...(policy.executionPolicy ? { executionPolicy: policy.executionPolicy } : {}) }, null, 2)};\n\nexport function ${name}(input) {\n  return ${expression};\n}\n`;
}

// These are snapshots of this reference application's actual transitions, not
// browser/runtime recordings. No wall clock influences a scheduling decision.
function traceRecorder(suite, policy, snapshot, eventLimit = 512) {
  const trace = {
    version: 1,
    runtimeVersion: RUNTIME_VERSION,
    events: [],
    complete: true,
  };
  let clock = 0;
  return {
    trace,
    add(kind, label, item, atMs, violations = [], response, attempt) {
      if (trace.events.length >= eventLimit) {
        trace.complete = false;
        return;
      }
      clock = Math.max(clock, atMs || 0);
      const event = {
        id: `${suite.id}-${policy.id}-step-${trace.events.length}`,
        index: trace.events.length,
        atMs: clock,
        kind,
        label,
        ...(item
          ? {
              requestId: item.id,
              operationId:
                suite.scenario === "payments"
                  ? identity(item)
                  : catalogIdentity(item),
              request: clone(item),
            }
          : {}),
        ...(attempt === undefined ? {} : { attempt }),
        ...(response ? { response: clone(response) } : {}),
        state: clone(snapshot()),
        violatedInvariantIds: [...new Set(violations)],
      };
      trace.events.push(event);
      if (violations.length && !trace.firstViolationEventId)
        trace.firstViolationEventId = event.id;
    },
  };
}

function paymentReplay(suite, policy) {
  const ledger = new Map();
  const counters = new Map();
  const observations = [];
  const evidence = [];
  const recorder = traceRecorder(suite, policy, () => ({
    ledger: [...ledger.values()],
    cache: [],
    catalog: [],
    orders: observations.map((job) => ({
      id: job.item.id,
      tenant: job.item.tenant,
      orderId: job.item.orderId,
      status: job.fulfilled ? "authorized" : "failed",
      version: 0,
      fulfillments: 0,
      ...(job.returned ? { chargeId: job.returned.id } : {}),
    })),
  }));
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
        recorder.add(
          "request",
          "Payment attempt sent",
          item,
          job.elapsed,
          [],
          undefined,
          job.attempt,
        );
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
          recorder.add(
            "commit",
            `Payment ${charge.id} committed`,
            item,
            job.elapsed,
            chargesFor(item).length > 1
              ? [
                  "one-charge",
                  ...(item.concurrentGroup ? ["concurrent-retry"] : []),
                ]
              : [],
            { status: 201, body: charge },
            job.attempt,
          );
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
          recorder.add(
            lost ? "ack-lost" : "timeout",
            lost
              ? "Acknowledgement lost after commit"
              : "Response deadline exceeded",
            item,
            job.elapsed,
            [],
            {
              status: 504,
              body: {
                committed: true,
                retryScheduled: job.attempt < maxAttempts,
              },
            },
            job.attempt - 1,
          );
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
        recorder.add(
          "response",
          "Payment response received",
          item,
          job.elapsed,
          charge.tenant !== item.tenant ||
            charge.orderId !== item.orderId ||
            charge.amount !== item.amount ||
            charge.currency !== item.currency
            ? ["amount-tenant", "fulfillment"]
            : [],
          { status: 200, body: charge },
          job.attempt,
        );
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
  recorder.add(
    "complete",
    "Payment workload completed; recovery checked",
    null,
    0,
    checks.filter((check) => !check.passed).map((check) => check.id),
  );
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
    trace: recorder.trace,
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
  const recorder = traceRecorder(suite, policy, () => ({
    ledger: [],
    cache: [...cache].map(([key, record]) => ({ key, record })),
    catalog: [...authoritative.values()],
    orders: [],
  }));
  let logicalTime = 0;
  for (const item of suite.requests) {
    recorder.add("request", "Price lookup received", item, logicalTime);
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
    logicalTime += elapsed;
    recorder.add(
      hit ? "cache-hit" : "catalog-read",
      hit ? "Cached price returned" : "Authoritative price returned",
      item,
      logicalTime,
      [
        ...(!correctAmount ? ["correct-price"] : []),
        ...(record &&
        (record.tenant !== item.tenant || record.currency !== item.currency)
          ? ["tenant-isolation"]
          : []),
        ...(record &&
        (record.version !== item.version || record.productId !== item.productId)
          ? ["price-version"]
          : []),
        ...(!record ? ["availability"] : []),
      ],
      {
        status: record ? 200 : 404,
        body: record || { error: "Price unavailable" },
      },
    );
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
  recorder.add(
    "complete",
    "Catalog workload completed; correctness checked",
    null,
    logicalTime,
    checks.filter((check) => !check.passed).map((check) => check.id),
  );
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
    trace: recorder.trace,
  };
}

// Seeded, bounded event scheduling for the supplied reference application.
function scheduledReplay(suite, policy) {
  const configuration = suite.execution;
  if (
    configuration.version !== 1 ||
    !Number.isInteger(configuration.schedulerSeed) ||
    configuration.schedulerSeed < 0 ||
    configuration.schedulerSeed > 0xffffffff
  )
    throw new Error("Unsupported execution configuration.");
  if (
    !Array.isArray(configuration.network) ||
    !Array.isArray(configuration.webhooks) ||
    !Array.isArray(configuration.arrivals)
  )
    throw new Error("Execution schedules must be arrays.");
  if (
    suite.requests.length > 64 ||
    configuration.network.length > 320 ||
    configuration.webhooks.length > 128 ||
    configuration.arrivals.length > 64
  )
    throw new Error("Execution configuration exceeds its bounded size.");
  if (
    !Number.isInteger(configuration.maxEvents) ||
    configuration.maxEvents < 1 ||
    configuration.maxEvents > 512
  )
    throw new Error("Event budget must be an integer from 1 to 512.");
  if (
    new Set(suite.requests.map((item) => item.id)).size !==
    suite.requests.length
  )
    throw new Error("Execution request IDs must be unique.");
  for (const arrival of configuration.arrivals)
    if (
      !Number.isFinite(arrival.atMs) ||
      arrival.atMs < 0 ||
      arrival.atMs > 10000 ||
      typeof arrival.requestId !== "string"
    )
      throw new Error("Invalid request arrival time.");
  for (const network of configuration.network)
    if (
      !Number.isInteger(network.attempt) ||
      network.attempt < 0 ||
      network.attempt > 4 ||
      !Number.isFinite(network.delayMs) ||
      network.delayMs < 0 ||
      network.delayMs > 10000 ||
      typeof network.dropAck !== "boolean" ||
      typeof network.requestId !== "string"
    )
      throw new Error("Invalid response schedule.");
  for (const hook of configuration.webhooks)
    if (
      !Number.isFinite(hook.atMs) ||
      hook.atMs < 0 ||
      hook.atMs > 20000 ||
      !Number.isInteger(hook.sequence) ||
      hook.sequence < 0 ||
      hook.sequence > 100 ||
      !["authorized", "settled"].includes(hook.status) ||
      typeof hook.id !== "string" ||
      typeof hook.requestId !== "string"
    )
      throw new Error("Invalid webhook schedule.");
  const limit = configuration.maxEvents;
  const payment = suite.scenario === "payments";
  const ledger = new Map();
  const cache = new Map(
    suite.initial.warmCache.map(({ key, record }) => [key, clone(record)]),
  );
  const catalog = new Map(
    suite.initial.catalog.map((row) => [catalogIdentity(row), clone(row)]),
  );
  const orders = new Map();
  const observations = new Map();
  const completed = new Set();
  const startedAt = new Map();
  const delivered = new Set();
  const expectedEvents = new Map();
  const evidence = [];
  const violationsSeen = new Set();
  const recorder = traceRecorder(
    suite,
    policy,
    () => ({
      ledger: [...ledger.values()],
      cache: [...cache].map(([key, record]) => ({ key, record })),
      catalog: [...catalog.values()],
      orders: [...orders.values()],
    }),
    limit,
  );
  const queue = [];
  let serial = 0,
    requestCount = 0,
    executed = 0,
    logicalTime = 0;
  let rngState = configuration.schedulerSeed >>> 0;
  const random = () => {
    rngState = (Math.imul(1664525, rngState) + 1013904223) >>> 0;
    return rngState / 4294967296;
  };
  const enqueue = (kind, item, atMs, data = {}) =>
    queue.push({ kind, item, atMs, tie: random(), serial: serial++, ...data });
  const add = (kind, label, item, violations = [], response, attempt) => {
    violations.forEach((id) => violationsSeen.add(id));
    recorder.add(kind, label, item, logicalTime, violations, response, attempt);
    evidence.push({
      id: `${suite.id}-${policy.id}-ev-${evidence.length + 1}`,
      service: kind.startsWith("webhook")
        ? "order-events"
        : payment
          ? "payment-provider"
          : "catalog-api",
      level: violations.length ? "error" : kind === "timeout" ? "warn" : "info",
      message: label,
      traceId: item?.id || suite.id,
      elapsedMs: logicalTime,
    });
  };
  const chargesFor = (item) =>
    [...ledger.values()].filter((row) => identity(row) === identity(item));
  const correctPayment = (row) =>
    Boolean(row?.record) &&
    row.record.tenant === row.item.tenant &&
    row.record.orderId === row.item.orderId &&
    row.record.amount === row.item.amount &&
    row.record.currency === row.item.currency;
  const maxAttempts = Math.max(1, Math.min(5, Number(policy.maxAttempts) || 1));
  const timeout = Math.max(1, Number(policy.timeoutMs) || 100);
  const requestIds = new Set(suite.requests.map((item) => item.id));
  for (const item of suite.requests) {
    const arrival =
      configuration.arrivals.find((entry) => entry.requestId === item.id)
        ?.atMs ?? 0;
    if (!Number.isFinite(arrival) || arrival < 0 || arrival > 10000)
      throw new Error("Invalid request arrival time.");
    startedAt.set(item.id, arrival);
    enqueue("attempt", item, arrival, { attempt: 0 });
  }
  for (const hook of configuration.webhooks) {
    if (!requestIds.has(hook.requestId)) continue;
    if (
      !Number.isFinite(hook.atMs) ||
      hook.atMs < 0 ||
      hook.atMs > 20000 ||
      !Number.isInteger(hook.sequence) ||
      hook.sequence < 0 ||
      hook.sequence > 100
    )
      throw new Error("Invalid webhook schedule.");
    const item = suite.requests.find((entry) => entry.id === hook.requestId);
    enqueue("webhook", item, hook.atMs, { hook });
  }
  while (
    queue.length &&
    executed < limit &&
    recorder.trace.events.length < limit - 1
  ) {
    queue.sort(
      (a, b) => a.atMs - b.atMs || a.tie - b.tie || a.serial - b.serial,
    );
    // An attempt records the request and its atomic application operation.
    // Reserve both plus the terminal event before mutating any state.
    if (
      recorder.trace.events.length +
        (["attempt", "timeout"].includes(queue[0].kind) ? 2 : 1) >=
      limit
    )
      break;
    const event = queue.shift();
    const { item, attempt } = event;
    logicalTime = event.atMs;
    executed++;
    if (event.kind === "attempt") {
      if (completed.has(item.id)) continue;
      requestCount++;
      const configured = configuration.network.find(
        (entry) => entry.requestId === item.id && entry.attempt === attempt,
      );
      const delay = configured?.delayMs ?? 24;
      if (!Number.isFinite(delay) || delay < 0 || delay > 10000)
        throw new Error("Invalid response delay.");
      add(
        attempt ? "retry" : "request",
        attempt
          ? `Retry ${attempt + 1} sent for ${item.id}`
          : `Request ${item.id} entered the application`,
        item,
        [],
        undefined,
        attempt,
      );
      let record;
      if (payment) {
        const key = encodeIdentity({ ...item, attempt }, policy);
        record = ledger.get(key);
        if (!record) {
          record = {
            id: `ch_${suite.seed.toString(36)}_${ledger.size + 1}`,
            tenant: item.tenant,
            orderId: item.orderId,
            currency: item.currency,
            amount: item.amount,
            key,
          };
          ledger.set(key, record);
          add(
            "commit",
            `Payment ${record.id} committed before its acknowledgement`,
            item,
            chargesFor(item).length > 1
              ? [
                  "one-charge",
                  ...(item.concurrentGroup ? ["concurrent-retry"] : []),
                ]
              : [],
            { status: 201, body: record },
            attempt,
          );
        } else {
          add(
            "idempotency-read",
            `Existing payment ${record.id} returned by operation key`,
            item,
            [],
            { status: 200, body: record },
            attempt,
          );
        }
      } else {
        const key = `${policy.namespace}:${encodeIdentity(item, policy)}`;
        const hit = policy.cacheEnabled && cache.has(key);
        record = hit ? cache.get(key) : catalog.get(catalogIdentity(item));
        if (!hit && record && policy.cacheEnabled)
          cache.set(key, clone(record));
        add(
          hit ? "cache-hit" : "cache-fill",
          hit
            ? `Cache entry read for ${item.id}`
            : `Authoritative catalog read for ${item.id}`,
          item,
        );
      }
      // A lost acknowledgement never rolls back a committed payment/cache fill.
      if (configured?.dropAck || delay > timeout) {
        enqueue("timeout", item, logicalTime + timeout, {
          attempt,
          dropped: Boolean(configured?.dropAck),
        });
        if (!configured?.dropAck)
          enqueue("late-response", item, logicalTime + delay, {
            attempt,
            record,
          });
      } else {
        enqueue("response", item, logicalTime + delay, { attempt, record });
      }
    } else if (event.kind === "timeout") {
      if (completed.has(item.id)) continue;
      const retrying = attempt + 1 < maxAttempts;
      add(
        "timeout",
        event.dropped
          ? `Acknowledgement dropped after attempt ${attempt + 1}`
          : `Attempt ${attempt + 1} exceeded ${timeout}ms deadline`,
        item,
        [],
        {
          status: 504,
          body: {
            retryScheduled: retrying,
            acknowledgementDropped: event.dropped,
          },
        },
        attempt,
      );
      if (retrying)
        enqueue("attempt", item, logicalTime + 8, { attempt: attempt + 1 });
      else {
        completed.add(item.id);
        observations.set(item.id, {
          item,
          record: null,
          elapsed: logicalTime - startedAt.get(item.id),
        });
        add(
          "exhausted",
          `Request ${item.id} exhausted its bounded retries`,
          item,
          [],
          { status: 504, body: { error: "Retry budget exhausted" } },
          attempt,
        );
      }
    } else if (event.kind === "late-response") {
      add(
        "late-response",
        `Attempt ${attempt + 1} response arrived after its deadline and was ignored`,
        item,
        [],
        {
          status: event.record ? 200 : 404,
          body: event.record || { error: "Unavailable" },
        },
        attempt,
      );
    } else if (event.kind === "response") {
      if (completed.has(item.id)) continue;
      completed.add(item.id);
      const record = event.record;
      const row = {
        item,
        record,
        elapsed: logicalTime - startedAt.get(item.id),
      };
      observations.set(item.id, row);
      let violations = [];
      if (payment) {
        if (!correctPayment(row)) violations = ["amount-tenant"];
        if (!orders.has(identity(item)))
          orders.set(identity(item), {
            id: identity(item),
            tenant: item.tenant,
            orderId: item.orderId,
            status: "authorized",
            version: 0,
            fulfillments: 0,
            ...(record ? { chargeId: record.id } : {}),
          });
      } else {
        const expected = catalog.get(catalogIdentity(item));
        if (!record || !expected || record.amount !== expected.amount)
          violations.push("correct-price");
        if (
          record &&
          (record.tenant !== item.tenant || record.currency !== item.currency)
        )
          violations.push("tenant-isolation");
        if (
          record &&
          (record.version !== item.version ||
            record.productId !== item.productId)
        )
          violations.push("price-version");
      }
      add(
        "response",
        `Response delivered to ${item.id}; business identity checked`,
        item,
        violations,
        {
          status: record ? 200 : 404,
          body: record || { error: "Unavailable" },
        },
        attempt,
      );
    } else if (event.kind === "webhook" && payment) {
      const hook = event.hook;
      const deliveryId = hook.duplicateOf || hook.id;
      const operationId = identity(item);
      const charge = chargesFor(item)[0];
      if (!charge) {
        add(
          "webhook-rejected",
          `Webhook ${hook.id} has no committed payment`,
          item,
          [],
          { status: 409, body: { eventId: hook.id } },
        );
        continue;
      }
      const order = orders.get(operationId) || {
        id: operationId,
        tenant: item.tenant,
        orderId: item.orderId,
        status: "pending",
        version: 0,
        fulfillments: 0,
        chargeId: charge.id,
      };
      orders.set(operationId, order);
      const seenKey = `${operationId}:${deliveryId}`;
      if (policy.executionPolicy?.deduplicateEvents && delivered.has(seenKey)) {
        add(
          "webhook-deduplicated",
          `Duplicate event ${deliveryId} ignored`,
          item,
          [],
          { status: 200, body: { eventId: hook.id, applied: false } },
        );
        continue;
      }
      delivered.add(seenKey);
      const expected = expectedEvents.get(operationId);
      if (!expected || hook.sequence > expected.sequence)
        expectedEvents.set(operationId, hook);
      if (
        policy.executionPolicy?.monotonicVersions &&
        hook.sequence < order.version
      ) {
        add(
          "webhook-outdated",
          `Outdated event ${hook.id} ignored at version ${order.version}`,
          item,
          [],
          { status: 200, body: { eventId: hook.id, applied: false } },
        );
        continue;
      }
      order.version = hook.sequence;
      order.status = hook.status;
      if (hook.status === "settled") order.fulfillments++;
      const newest = expectedEvents.get(operationId);
      const violations = [
        ...(order.fulfillments > 1 ? ["event-once"] : []),
        ...(order.version < newest.sequence || order.status !== newest.status
          ? ["transaction-state"]
          : []),
      ];
      add(
        "webhook-applied",
        `Event ${hook.id} applied: order ${hook.status} at version ${hook.sequence}`,
        item,
        violations,
        {
          status: 200,
          body: {
            eventId: hook.id,
            applied: true,
            sequence: hook.sequence,
            status: hook.status,
          },
        },
      );
    }
  }
  const complete = queue.length === 0 && recorder.trace.complete;
  recorder.trace.complete = complete;
  const rows = [...observations.values()];
  let checks,
    transactions,
    duplicateCharges = 0,
    incorrectPrices = 0,
    completedOrders = 0;
  if (payment) {
    const expected = new Map(
      suite.requests.map((item) => [identity(item), item]),
    );
    duplicateCharges = [...expected.values()].reduce(
      (sum, item) => sum + Math.max(0, chargesFor(item).length - 1),
      0,
    );
    completedOrders = [...expected.keys()].filter((id) =>
      rows.some((row) => identity(row.item) === id && correctPayment(row)),
    ).length;
    checks = [
      {
        id: "one-charge",
        label: "One payment for each order",
        passed: [...expected.values()].every(
          (item) => chargesFor(item).length === 1,
        ),
        detail: `${ledger.size} payments for ${expected.size} operation identities; ${duplicateCharges} extra charges.`,
      },
      {
        id: "fulfillment",
        label: "Every order gets its own payment",
        passed: completedOrders === expected.size,
        detail: `${completedOrders}/${expected.size} operations recovered within ${maxAttempts} attempts.`,
      },
      {
        id: "amount-tenant",
        label: "Correct customer and amount",
        passed:
          rows.length === suite.requests.length && rows.every(correctPayment),
        detail:
          "Ownership, currency and amount are compared with the requested operation.",
      },
      {
        id: "concurrent-retry",
        label: "Concurrent requests stay idempotent",
        passed: suite.requests
          .filter((item) => item.concurrentGroup)
          .every((item) => chargesFor(item).length === 1),
        detail:
          "The seeded event queue interleaves concurrent requests and delayed responses.",
      },
      {
        id: "event-once",
        label: "Each settlement fulfills an order once",
        passed: !violationsSeen.has("event-once"),
        detail: `${[...orders.values()].reduce((sum, order) => sum + order.fulfillments, 0)} settlement effects across ${orders.size} orders; duplicate deliveries checked.`,
      },
      {
        id: "transaction-state",
        label: "Older events never regress transaction state",
        passed: !violationsSeen.has("transaction-state"),
        detail:
          "Every applied event is checked against the highest delivered sequence, including intermediate regressions.",
      },
    ];
    transactions = [...expected.values()].map((item) => {
      const matching = rows.filter(
        (row) => identity(row.item) === identity(item),
      );
      const row =
        matching.find(correctPayment) || matching.find((value) => value.record);
      return {
        id: item.orderId,
        tenant: item.tenant,
        currency: item.currency,
        amount: row?.record?.amount || 0,
        expectedAmount: item.amount,
        charges: chargesFor(item).length,
        status:
          matching.some(correctPayment) && chargesFor(item).length === 1
            ? "fulfilled"
            : row?.record
              ? "incorrect"
              : "failed",
        latencyMs: Math.max(0, ...matching.map((value) => value.elapsed)),
      };
    });
  } else {
    const correct = (row) =>
      Boolean(row.record) &&
      catalogIdentity(row.record) === catalogIdentity(row.item) &&
      row.record.amount === catalog.get(catalogIdentity(row.item))?.amount;
    incorrectPrices = rows.filter((row) => !correct(row)).length;
    completedOrders = rows.filter(correct).length;
    checks = [
      {
        id: "correct-price",
        label: "Every customer gets the correct price",
        passed: rows.length === suite.requests.length && rows.every(correct),
        detail: `${incorrectPrices} incorrect responses across ${rows.length} completed requests.`,
      },
      {
        id: "tenant-isolation",
        label: "Customer and currency stay isolated",
        passed: rows.every(
          (row) =>
            row.record &&
            row.record.tenant === row.item.tenant &&
            row.record.currency === row.item.currency,
        ),
        detail:
          "Returned customer/currency identities are checked against each request.",
      },
      {
        id: "price-version",
        label: "Price versions stay current",
        passed: rows.every(
          (row) =>
            row.record &&
            row.record.version === row.item.version &&
            row.record.productId === row.item.productId,
        ),
        detail:
          "Delayed and reordered requests must retain their requested product/version.",
      },
      {
        id: "warm-cache",
        label: "Warm cache preserves correct outcomes",
        passed: rows.every(correct),
        detail: `${suite.initial.warmCache.length} initial cache entries retained in the fixture.`,
      },
      {
        id: "availability",
        label: "Catalog requests complete",
        passed:
          rows.length === suite.requests.length &&
          rows.every((row) => Boolean(row.record)),
        detail: `${rows.filter((row) => row.record).length}/${suite.requests.length} requests completed within bounded retries.`,
      },
    ];
    transactions = rows.map((row) => ({
      id: row.item.id,
      tenant: row.item.tenant,
      currency: row.item.currency,
      amount: row.record?.amount || 0,
      expectedAmount: catalog.get(catalogIdentity(row.item))?.amount || 0,
      charges: 0,
      status: !row.record ? "failed" : correct(row) ? "fulfilled" : "incorrect",
      latencyMs: row.elapsed,
    }));
  }
  checks.push({
    id: "execution-complete",
    label: "Execution stays within its event budget",
    passed: complete,
    detail: `${executed}/${limit} scheduled events executed; ${queue.length} remain.`,
  });
  add(
    "complete",
    complete
      ? "Execution complete; recovery and financial invariants checked"
      : "Event budget reached; remaining execution is unchecked",
    null,
    checks.filter((check) => !check.passed).map((check) => check.id),
  );
  return {
    caseCount: suite.requests.length,
    requestCount,
    successRate: suite.requests.length
      ? (rows.filter((row) => row.record).length / suite.requests.length) * 100
      : 100,
    p95Ms: p95(rows.map((row) => row.elapsed)),
    duplicateCharges,
    incorrectPrices,
    completedOrders,
    totalCharges: ledger.size,
    checks,
    transactions,
    evidence,
    trace: recorder.trace,
  };
}

export function evaluateKernel(suite, policy) {
  if (suite.scenario !== policy.scenario)
    throw new Error("Policy and workload belong to different systems.");
  if (!Array.isArray(suite.requests) || suite.requests.length > 256)
    throw new Error("Workload must contain at most 256 requests.");
  const started = performance.now();
  const result = suite.execution
    ? scheduledReplay(suite, policy)
    : suite.scenario === "payments"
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
