/** Original NIGHTSHIFT commerce reference model. No external services are called. */
export const COMMERCE_VERSION = "nightshift-commerce/1.0.0";
const copy = (value) =>
  value === undefined ? null : JSON.parse(JSON.stringify(value));
const services = ["payments", "orders", "inventory", "accounting", "refunds"];
const keyFor = (suite, item) =>
  JSON.stringify(
    suite.scenario === "payments"
      ? [item.tenant, item.orderId]
      : [item.tenant, item.currency, item.productId, item.version],
  );
const total = (rows, currency) =>
  rows
    .filter((row) => row.currency === currency)
    .reduce((sum, row) => sum + row.amount, 0);

export function executeCommerce(suite, replay, policy) {
  if (!replay.trace?.complete)
    throw new Error(
      "A complete recorded checkout execution is required for commerce propagation.",
    );
  if (suite.requests.length > 64 || replay.trace.events.length > 512)
    throw new Error("Commerce input exceeds its execution budget.");
  for (const field of [
    "atomicInventory",
    "deduplicateFulfillment",
    "idempotentAccounting",
    "refundOnce",
  ])
    if (typeof policy[field] !== "boolean")
      throw new Error("An explicit service policy is required.");
  const expectedMap = new Map();
  for (const request of suite.requests) {
    const operationId = keyFor(suite, request);
    const catalog = suite.initial.catalog.find(
      (row) =>
        row.tenant === request.tenant &&
        row.currency === request.currency &&
        row.productId === request.productId &&
        row.version === request.version,
    );
    expectedMap.set(operationId, {
      id: operationId,
      operationId,
      tenant: request.tenant,
      currency: request.currency,
      amount:
        suite.scenario === "payments" ? request.amount : (catalog?.amount ?? 0),
    });
  }
  const initialStock = suite.commerceInitialStock ?? expectedMap.size;
  if (!Number.isInteger(initialStock) || initialStock < 0 || initialStock > 64)
    throw new Error("Initial inventory must be an integer from 0 to 64.");
  const state = {
    payments: [],
    orders: [],
    inventory: {
      initial: initialStock,
      available: initialStock,
      version: 0,
      reservations: [],
    },
    accounting: [],
    refunds: [],
  };
  const events = [],
    history = [],
    edges = [],
    queue = [];
  const source = new Map(replay.trace.events.map((event) => [event.id, event]));
  const knownCharges = new Set(),
    sourceFulfillments = new Map(),
    sourceOrders = new Map(),
    fulfilled = new Set(),
    posted = new Set(),
    refunded = new Set();
  let serial = 0,
    now = 0;
  const enqueue = (kind, record, atMs, cause, data = {}) =>
    queue.push({
      kind,
      record: copy(record),
      atMs,
      cause: cause ? [cause] : [],
      serial: serial++,
      ...data,
    });
  function emit(
    service,
    operation,
    record,
    causes,
    changes = [],
    status = 200,
    body = {},
  ) {
    const event = {
      id: `commerce-${events.length}`,
      index: events.length,
      atMs: now,
      service,
      operation,
      recordIds: record ? [record.id] : [],
      causedBy: causes,
      request: record ? copy(record) : {},
      response: { status, body: copy(body) },
      changes: copy(changes),
    };
    events.push(event);
    for (const cause of causes) {
      const parent = events.find((item) => item.id === cause);
      const from =
        parent?.service ?? (source.has(cause) ? "payments" : undefined);
      if (from && from !== service)
        edges.push({
          id: `edge-${edges.length}`,
          from,
          to: service,
          causeEventId: cause,
          effectEventId: event.id,
          label: operation,
          recordIds: event.recordIds,
        });
    }
    return event;
  }
  const transaction = (service, at, ops, status = 200) => {
    const tx = {
      id: `tx-${history.length}`,
      service,
      process: `${service}-${history.length}`,
      invokedAt: at,
      completedAt: now,
      httpStatus: status,
      operations: copy(ops),
    };
    history.push(tx);
    return tx;
  };
  const baseRecord = (request, charge, sourceEventId) => ({
    id: charge.id,
    operationId: keyFor(suite, request),
    tenant: charge.tenant,
    currency: charge.currency,
    amount: charge.amount,
    chargeId: charge.id,
    sourceEventId,
  });
  for (const event of replay.trace.events) {
    if (suite.scenario === "payments") {
      for (const charge of event.state.ledger)
        if (!knownCharges.has(charge.id)) {
          knownCharges.add(charge.id);
          const request = suite.requests.find(
            (item) =>
              item.tenant === charge.tenant && item.orderId === charge.orderId,
          );
          if (request)
            enqueue(
              "payment",
              baseRecord(request, charge, event.id),
              event.atMs,
              event.id,
            );
        }
      if (
        event.kind === "response" &&
        event.response?.status >= 200 &&
        event.response.status < 300
      ) {
        const charge = event.response.body;
        if (charge.id && event.request)
          enqueue(
            "capture",
            baseRecord(event.request, charge, event.id),
            event.atMs + 1,
            event.id,
          );
      }
      for (const order of event.state.orders) {
        const request = suite.requests.find(
          (item) => keyFor(suite, item) === order.id,
        );
        const charge = event.state.ledger.find(
          (row) => row.id === order.chargeId,
        );
        const orderState = JSON.stringify([
          order.status,
          order.version,
          order.chargeId,
        ]);
        if (request && charge && sourceOrders.get(order.id) !== orderState) {
          sourceOrders.set(order.id, orderState);
          enqueue(
            "observe-order",
            {
              ...baseRecord(request, charge, event.id),
              id: order.id,
              operationId: order.id,
              tenant: request.tenant,
            },
            event.atMs + 1,
            event.id,
            { status: order.status, version: order.version },
          );
        }
        const prior = sourceFulfillments.get(order.id) ?? 0;
        sourceFulfillments.set(order.id, order.fulfillments);
        for (let effect = prior; effect < order.fulfillments; effect++) {
          if (request && charge)
            enqueue(
              "order",
              {
                ...baseRecord(request, charge, event.id),
                id: `fulfillment-${order.id}-${effect}`,
                operationId: order.id,
                tenant: request.tenant,
              },
              event.atMs + 2,
              event.id,
            );
        }
      }
    } else if (
      event.kind === "response" &&
      event.response?.status === 200 &&
      event.request
    ) {
      const item = event.request,
        quote = event.response.body;
      enqueue(
        "quote",
        {
          id: `quote-charge-${keyFor(suite, item)}`,
          chargeId: `quote-charge-${keyFor(suite, item)}`,
          operationId: keyFor(suite, item),
          tenant: item.tenant,
          currency: item.currency,
          amount: quote.amount,
          sourceEventId: event.id,
        },
        event.atMs,
        event.id,
      );
    }
  }
  const auditAt =
    Math.max(0, ...replay.trace.events.map((event) => event.atMs)) + 100;
  enqueue("audit", null, auditAt, null);
  let steps = 0,
    lastWriter;
  while (queue.length && steps++ < 1024) {
    queue.sort((a, b) => a.atMs - b.atMs || a.serial - b.serial);
    const job = queue.shift();
    now = job.atMs;
    const record = job.record;
    if (job.kind === "payment" || job.kind === "quote") {
      let stored = state.payments.find((row) => row.id === record.id);
      const created = !stored;
      if (!stored) {
        stored = copy(record);
        state.payments.push(stored);
      }
      const event = emit(
        "payments",
        created
          ? job.kind === "quote"
            ? "Capture the accepted catalog quote"
            : "Observe committed payment"
          : "Return the existing quote capture",
        record,
        job.cause,
        created
          ? [{ table: "payments", key: record.id, before: null, after: stored }]
          : [],
      );
      transaction("payments", now, [
        {
          kind: created ? "append" : "read",
          key: created ? "payments" : `payment:${record.id}`,
          value: stored,
        },
      ]);
      if (job.kind === "quote") {
        enqueue("capture", record, now + 1, event.id);
        enqueue(
          "order",
          { ...record, id: `fulfillment-${record.operationId}` },
          now + 2,
          event.id,
        );
      }
    } else if (job.kind === "capture" || job.kind === "refund-post") {
      const kind = job.kind === "capture" ? "capture" : "refund",
        sourceId = kind === "capture" ? record.chargeId : record.id;
      const idempotencyKey = `${kind}:${sourceId}`;
      if (policy.idempotentAccounting && posted.has(idempotencyKey)) {
        emit(
          "accounting",
          "Ignore repeated posting message",
          record,
          job.cause,
          [],
          200,
          { applied: false },
        );
        continue;
      }
      posted.add(idempotencyKey);
      const posting = {
        ...record,
        id: `posting-${state.accounting.length}`,
        kind,
        sourceId,
      };
      state.accounting.push(posting);
      emit(
        "accounting",
        `Post ${kind} to the financial ledger`,
        posting,
        job.cause,
        [
          {
            table: "accounting",
            key: posting.id,
            before: null,
            after: posting,
          },
        ],
      );
      transaction("accounting", now, [
        { kind: "append", key: "accounting", value: posting },
      ]);
    } else if (job.kind === "observe-order") {
      let order = state.orders.find(
        (row) => row.operationId === record.operationId,
      );
      const before = copy(order);
      if (!order) {
        order = { ...record, id: record.operationId, fulfillments: 0 };
        state.orders.push(order);
      }
      order.status = job.status;
      order.version = job.version;
      emit(
        "orders",
        "Observe the checkout's committed transaction state",
        order,
        job.cause,
        [{ table: "orders", key: order.id, before, after: order }],
      );
      transaction("orders", now, [
        {
          kind: "write",
          key: `order-state:${order.id}`,
          value: { status: job.status, version: job.version },
        },
      ]);
    } else if (job.kind === "order") {
      if (policy.deduplicateFulfillment && fulfilled.has(record.operationId)) {
        emit(
          "orders",
          "Ignore repeated fulfillment command",
          record,
          job.cause,
          [],
          200,
          { applied: false },
        );
        continue;
      }
      fulfilled.add(record.operationId);
      let order = state.orders.find(
        (row) => row.operationId === record.operationId,
      );
      const before = copy(order);
      if (!order) {
        order = { ...record, id: record.operationId, fulfillments: 0 };
        state.orders.push(order);
      }
      order.fulfillments++;
      const event = emit(
        "orders",
        "Accept a fulfillment command",
        order,
        job.cause,
        [{ table: "orders", key: order.id, before, after: order }],
      );
      transaction("orders", now, [
        { kind: "write", key: `order:${order.id}`, value: copy(order) },
      ]);
      enqueue("reserve", record, now + 1, event.id);
    } else if (job.kind === "reserve") {
      const stock = state.inventory;
      if (policy.atomicInventory && stock.available <= 0) {
        const event = emit(
          "inventory",
          "Reject reservation without stock",
          record,
          job.cause,
          [],
          409,
          { available: stock.available },
        );
        transaction(
          "inventory",
          now,
          [
            {
              kind: "read",
              key: "inventory:available",
              value: stock.available,
              version: stock.version,
            },
          ],
          409,
        );
        enqueue("refund", record, now + 1, event.id, {
          reason: "Inventory reservation rejected",
        });
      } else if (policy.atomicInventory) {
        const before = stock.available,
          version = stock.version;
        stock.available--;
        stock.version++;
        const reservation = {
          ...record,
          id: `reservation-${stock.reservations.length}`,
        };
        stock.reservations.push(reservation);
        const tx = transaction("inventory", now, [
          {
            kind: "read",
            key: "inventory:available",
            value: before,
            version,
            ...(lastWriter ? { observedWriter: lastWriter } : {}),
          },
          {
            kind: "write",
            key: "inventory:available",
            value: stock.available,
            version: stock.version,
            expectedVersion: version,
            previousVersion: version,
          },
        ]);
        lastWriter = tx.id;
        emit(
          "inventory",
          "Atomically reserve one stock unit",
          reservation,
          job.cause,
          [
            {
              table: "inventory",
              key: "available",
              before,
              after: stock.available,
            },
          ],
        );
      } else {
        const read = {
          value: stock.available,
          version: stock.version,
          writer: lastWriter,
          atMs: now,
        };
        const event = emit(
          "inventory",
          "Read stock before a non-atomic reservation",
          record,
          job.cause,
          [],
          200,
          { available: read.value, version: read.version },
        );
        enqueue("inventory-write", record, now + 12, event.id, { read });
      }
    } else if (job.kind === "inventory-write") {
      const stock = state.inventory,
        before = stock.available,
        previousVersion = stock.version;
      stock.available = job.read.value - 1;
      stock.version++;
      const reservation = {
        ...record,
        id: `reservation-${stock.reservations.length}`,
      };
      stock.reservations.push(reservation);
      const tx = transaction("inventory", job.read.atMs, [
        {
          kind: "read",
          key: "inventory:available",
          value: job.read.value,
          version: job.read.version,
          ...(job.read.writer ? { observedWriter: job.read.writer } : {}),
        },
        {
          kind: "write",
          key: "inventory:available",
          value: stock.available,
          version: stock.version,
          expectedVersion: job.read.version,
          previousVersion,
        },
      ]);
      lastWriter = tx.id;
      emit(
        "inventory",
        "Write the reservation using its earlier stock read",
        reservation,
        job.cause,
        [
          {
            table: "inventory",
            key: "available",
            before,
            after: stock.available,
          },
        ],
      );
    } else if (job.kind === "refund") {
      if (policy.refundOnce && refunded.has(record.chargeId)) {
        emit(
          "refunds",
          "Ignore repeated refund command",
          record,
          job.cause,
          [],
          200,
          { applied: false },
        );
        continue;
      }
      refunded.add(record.chargeId);
      const refund = {
        ...record,
        id: `refund-${state.refunds.length}`,
        reason: job.reason ?? "Duplicate payment compensation",
      };
      state.refunds.push(refund);
      const event = emit(
        "refunds",
        "Issue compensation for the affected charge",
        refund,
        job.cause,
        [{ table: "refunds", key: refund.id, before: null, after: refund }],
      );
      transaction("refunds", now, [
        { kind: "append", key: `refund:${record.chargeId}`, value: refund },
      ]);
      enqueue("refund-post", refund, now + 1, event.id);
    } else if (job.kind === "audit") {
      for (const operationId of expectedMap.keys()) {
        const charges = state.payments.filter(
          (row) => row.operationId === operationId,
        );
        const used =
          state.orders.find((row) => row.operationId === operationId)
            ?.chargeId ?? charges[0]?.id;
        for (const charge of charges.filter((row) => row.id !== used))
          enqueue("refund", charge, now + 1, charge.sourceEventId, {
            reason: "Duplicate payment compensation",
          });
      }
    }
  }
  const run = {
    modelVersion: COMMERCE_VERSION,
    scope: "simulated-services",
    input: {
      scenario: suite.scenario,
      expected: [...expectedMap.values()],
      initialStock,
    },
    policy: copy(policy),
    complete: queue.length === 0,
    state,
    events,
    history,
    passed: false,
    violations: [],
    impact: [],
    services: [],
    edges,
    recordCount:
      state.payments.length +
      state.orders.length +
      state.inventory.reservations.length +
      state.accounting.length +
      state.refunds.length,
    transactionCount: history.length,
  };
  run.violations = checkCommerce(run);
  run.passed = run.complete && run.violations.length === 0;
  run.services = services.map((id) => ({
    id,
    label: id[0].toUpperCase() + id.slice(1),
    status: run.violations.some((row) => row.service === id)
      ? "violated"
      : events.some((event) => event.service === id)
        ? "passed"
        : "idle",
    recordIds: [
      ...new Set(
        events
          .filter((row) => row.service === id)
          .flatMap((row) => row.recordIds),
      ),
    ],
    eventIds: events.filter((row) => row.service === id).map((row) => row.id),
    violationIds: run.violations
      .filter((row) => row.service === id)
      .map((row) => row.id),
  }));
  run.impact = financialImpact(run);
  return run;
}

/** Independent observation checker: no policy labels or executor verdicts are read. */
export function checkCommerce(run) {
  const violations = [],
    { state, history, input } = run;
  const add = (id, label, detail, service, records = [], txs = [], cycle) => {
    const ids = [...new Set(records)];
    violations.push({
      id,
      label,
      detail,
      service,
      recordIds: ids,
      eventIds: run.events
        .filter(
          (event) =>
            event.service === service &&
            event.recordIds.some((record) => ids.includes(record)),
        )
        .map((event) => event.id),
      transactionIds: txs,
      ...(cycle ? { cycle } : {}),
    });
  };
  if (!run.complete)
    add(
      "service-budget",
      "Service execution completed",
      "The bounded event queue still contains unfinished work.",
      "orders",
    );
  const duplicatePayments = state.payments.filter((row, index, all) =>
    all.some(
      (other, otherIndex) =>
        otherIndex < index && other.operationId === row.operationId,
    ),
  );
  if (duplicatePayments.length)
    add(
      "duplicate-capture",
      "An order has exactly one captured payment",
      `${duplicatePayments.length} additional committed payment records exist. Later refunds do not erase the duplicate capture.`,
      "payments",
      duplicatePayments.map((row) => row.id),
    );
  const wrongAmounts = state.payments.filter((row) => {
    const expected = input.expected.find(
      (item) => item.operationId === row.operationId,
    );
    return (
      !expected ||
      row.amount !== expected.amount ||
      row.currency !== expected.currency ||
      row.tenant !== expected.tenant
    );
  });
  if (wrongAmounts.length)
    add(
      "business-price",
      "Captured money matches the requested customer and price",
      `${wrongAmounts.length} captures differ from the authoritative input.`,
      "payments",
      wrongAmounts.map((row) => row.id),
    );
  const missing = input.expected.filter(
    (row) =>
      !state.orders.some(
        (order) =>
          order.operationId === row.operationId && order.fulfillments > 0,
      ),
  );
  if (missing.length)
    add(
      "business-fulfillment",
      "Every accepted operation reaches fulfillment",
      `${missing.length} requested operations have no fulfillment record.`,
      "orders",
      missing.map((row) => row.id),
    );
  const duplicateOrders = state.orders.filter((row) => row.fulfillments > 1);
  if (duplicateOrders.length)
    add(
      "duplicate-fulfillment",
      "Each order is fulfilled once",
      `${duplicateOrders.length} order records contain repeated fulfillment effects.`,
      "orders",
      duplicateOrders.map((row) => row.id),
    );
  const badOwnership = state.orders.filter(
    (order) =>
      !state.payments.some(
        (charge) =>
          charge.id === order.chargeId &&
          charge.operationId === order.operationId &&
          charge.tenant === order.tenant,
      ),
  );
  if (badOwnership.length)
    add(
      "order-payment-owner",
      "Fulfillment is backed by its own payment",
      "A fulfillment references an unrelated or missing captured payment.",
      "orders",
      badOwnership.map((row) => row.id),
    );
  const regressions = run.events.filter(
    (event) =>
      event.service === "orders" &&
      event.changes.some(
        (change) =>
          change.before?.version !== undefined &&
          change.after?.version < change.before.version,
      ),
  );
  if (regressions.length)
    add(
      "order-state-regression",
      "Committed order state never moves to an older version",
      `${regressions.length} observed order transitions regressed to an older transaction version.`,
      "orders",
      regressions.flatMap((event) => event.recordIds),
    );
  const mismatchedOrders = state.orders.filter(
    (order) =>
      state.inventory.reservations.filter(
        (row) => row.operationId === order.operationId,
      ).length !== order.fulfillments,
  );
  if (mismatchedOrders.length)
    add(
      "order-inventory-consistency",
      "Accepted fulfillment effects match stock reservations",
      "An accepted fulfillment has no matching inventory reservation, or the counts disagree.",
      "orders",
      mismatchedOrders.map((row) => row.id),
    );
  const inventory = state.inventory;
  if (
    inventory.available < 0 ||
    inventory.reservations.length > input.initialStock
  )
    add(
      "overselling",
      "Reservations never exceed initial stock",
      `${inventory.reservations.length} reservations against ${input.initialStock} stock units; ${inventory.available} reported available.`,
      "inventory",
      inventory.reservations.map((row) => row.id),
    );
  if (
    inventory.available + inventory.reservations.length !==
    input.initialStock
  )
    add(
      "inventory-conservation",
      "Stock changes equal recorded reservations",
      `Available ${inventory.available} + reserved ${inventory.reservations.length} differs from initial ${input.initialStock}.`,
      "inventory",
      inventory.reservations.map((row) => row.id),
    );
  const stale = history.filter(
    (tx) =>
      tx.httpStatus === 200 &&
      tx.operations.some(
        (op) =>
          op.kind === "write" &&
          op.expectedVersion !== undefined &&
          op.previousVersion > op.expectedVersion,
      ),
  );
  if (stale.length) {
    const participants = [
      ...new Set(
        stale.flatMap((tx) =>
          history
            .filter(
              (other) =>
                other.service === "inventory" &&
                other.invokedAt <= tx.completedAt &&
                other.completedAt >= tx.invokedAt,
            )
            .map((other) => other.id),
        ),
      ),
    ];
    const loser = stale[0];
    const staleWrite = loser.operations.find(
      (op) =>
        op.kind === "write" &&
        op.expectedVersion !== undefined &&
        op.previousVersion > op.expectedVersion,
    );
    const predecessor = history.find(
      (tx) =>
        tx.id !== loser.id &&
        tx.completedAt >= loser.invokedAt &&
        tx.completedAt <= loser.completedAt &&
        tx.operations.some(
          (op) =>
            op.kind === "write" &&
            op.key === staleWrite.key &&
            op.version === staleWrite.previousVersion,
        ),
    );
    const cycle = predecessor
      ? [predecessor.id, loser.id, predecessor.id]
      : undefined;
    add(
      "lost-update",
      "A successful write cannot overwrite an unseen update",
      `${stale.length} writes used a version older than the state present at commit. ${cycle ? "The committed write order conflicts with the earlier stock read under atomic reservation semantics." : "Overlapping read/write transactions witness the race."}`,
      "inventory",
      inventory.reservations.map((row) => row.id),
      participants,
      cycle,
    );
  }
  for (const currency of new Set(
    [...state.payments, ...state.refunds, ...state.accounting].map(
      (row) => row.currency,
    ),
  )) {
    const captured = total(state.payments, currency),
      returned = total(state.refunds, currency);
    const booked =
      total(
        state.accounting.filter((row) => row.kind === "capture"),
        currency,
      ) -
      total(
        state.accounting.filter((row) => row.kind === "refund"),
        currency,
      );
    if (booked !== captured - returned)
      add(
        "accounting-balance",
        "Accounting reconciles captured and refunded funds",
        `${currency}: booked ${booked}, expected ${captured - returned} minor units.`,
        "accounting",
        state.accounting
          .filter((row) => row.currency === currency)
          .map((row) => row.id),
      );
  }
  const duplicatePostings = state.accounting.filter((row, index, all) =>
    all.some(
      (other, before) =>
        before < index &&
        other.kind === row.kind &&
        other.sourceId === row.sourceId,
    ),
  );
  if (duplicatePostings.length)
    add(
      "duplicate-posting",
      "Financial events are posted once",
      `${duplicatePostings.length} repeated financial event postings exist.`,
      "accounting",
      duplicatePostings.map((row) => row.id),
    );
  const wrongPostings = state.accounting.filter((posting) => {
    const financial = (
      posting.kind === "capture" ? state.payments : state.refunds
    ).find((row) => row.id === posting.sourceId);
    return (
      !financial ||
      financial.amount !== posting.amount ||
      financial.currency !== posting.currency ||
      financial.tenant !== posting.tenant ||
      financial.operationId !== posting.operationId
    );
  });
  if (wrongPostings.length)
    add(
      "accounting-identity",
      "Each posting matches its financial source record",
      "A posting has an incorrect source, customer, currency, amount or operation identity.",
      "accounting",
      wrongPostings.map((row) => row.id),
    );
  const overRefunds = state.payments.filter(
    (charge) =>
      state.refunds
        .filter((refund) => refund.chargeId === charge.id)
        .reduce((sum, refund) => sum + refund.amount, 0) > charge.amount,
  );
  if (overRefunds.length)
    add(
      "refund-cap",
      "Refunds never exceed a captured charge",
      `${overRefunds.length} charge records were refunded beyond their captured value.`,
      "refunds",
      overRefunds.map((row) => row.id),
    );
  const unbackedRefunds = state.refunds.filter(
    (refund) =>
      !state.payments.some(
        (charge) =>
          charge.id === refund.chargeId &&
          charge.currency === refund.currency &&
          charge.operationId === refund.operationId,
      ),
  );
  if (unbackedRefunds.length)
    add(
      "refund-owner",
      "Every refund refers to its captured payment",
      "A refund has no matching captured payment identity.",
      "refunds",
      unbackedRefunds.map((row) => row.id),
    );
  return violations;
}

export function financialImpact(run) {
  const { state, input } = run;
  return [...new Set(input.expected.map((row) => row.currency))]
    .sort()
    .map((currency) => {
      const charges = state.payments.filter((row) => row.currency === currency);
      const duplicateChargeMinor = charges
        .filter((row, index) =>
          charges.some(
            (other, before) =>
              before < index && other.operationId === row.operationId,
          ),
        )
        .reduce((sum, row) => sum + row.amount, 0);
      const priceMismatchMinor = charges.reduce(
        (sum, row) =>
          sum +
          Math.abs(
            row.amount -
              (input.expected.find(
                (item) => item.operationId === row.operationId,
              )?.amount ?? 0),
          ),
        0,
      );
      // Attribute stock risk to the reservation whose recorded write failed to
      // deduct exactly one available unit, or crossed below zero. A later valid
      // reservation must not inherit an earlier concurrent write's exposure.
      const riskyReservations = new Set(
        run.events
          .filter(
            (event) =>
              event.service === "inventory" &&
              event.changes.some(
                (change) =>
                  change.table === "inventory" &&
                  typeof change.before === "number" &&
                  typeof change.after === "number" &&
                  (change.before - change.after !== 1 || change.after < 0),
              ),
          )
          .flatMap((event) => event.recordIds),
      );
      const unbackedFulfillmentMinor = state.inventory.reservations
        .filter(
          (row) => row.currency === currency && riskyReservations.has(row.id),
        )
        .reduce((sum, row) => sum + row.amount, 0);
      const overRefundMinor = charges.reduce(
        (sum, charge) =>
          sum +
          Math.max(
            0,
            total(
              state.refunds.filter((row) => row.chargeId === charge.id),
              currency,
            ) - charge.amount,
          ),
        0,
      );
      const capturedMinor = total(charges, currency),
        refundedMinor = total(state.refunds, currency),
        postedMinor =
          total(
            state.accounting.filter((row) => row.kind === "capture"),
            currency,
          ) -
          total(
            state.accounting.filter((row) => row.kind === "refund"),
            currency,
          );
      const accountingMismatchMinor = Math.abs(
        postedMinor - (capturedMinor - refundedMinor),
      );
      return {
        currency,
        capturedMinor,
        refundedMinor,
        postedMinor,
        duplicateChargeMinor,
        unbackedFulfillmentMinor,
        accountingMismatchMinor,
        overRefundMinor,
        priceMismatchMinor,
        atRiskMinor: Math.max(
          duplicateChargeMinor,
          unbackedFulfillmentMinor,
          accountingMismatchMinor,
          overRefundMinor,
          priceMismatchMinor,
        ),
      };
    });
}
