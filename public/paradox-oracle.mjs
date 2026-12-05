/** Independent observation oracle for NIGHTSHIFT's bounded checkout model. */
export const ORACLE_VERSION = "nightshift-observation-oracle/1.0.0";

const oracleOperationKey = (request) =>
  JSON.stringify([request.tenant, request.orderId]);
const oracleCatalogKey = (request) =>
  JSON.stringify([
    request.tenant,
    request.currency,
    request.productId,
    request.version,
  ]);

export function verifyCheckoutObservations(suite, replay) {
  const violations = [];
  const oracleAdd = (id, label, detail, eventIds = [], recordIds = []) => {
    if (violations.some((violation) => violation.id === id)) return;
    violations.push({
      id,
      label,
      detail,
      service: suite?.scenario === "payments" ? "payments" : "orders",
      eventIds: [...new Set(eventIds)],
      recordIds: [...new Set(recordIds)],
      transactionIds: [],
    });
  };
  const events = replay?.trace?.events;
  if (
    !Array.isArray(suite?.requests) ||
    !Array.isArray(events) ||
    events.length > 512 ||
    !events.length
  ) {
    oracleAdd(
      "checkout:execution-complete",
      "Complete checkout observations are available",
      "The independent verifier requires a bounded, recorded checkout history.",
    );
    return violations;
  }
  const terminal = events[events.length - 1];
  if (replay.trace.complete !== true || terminal.kind !== "complete")
    oracleAdd(
      "checkout:execution-complete",
      "The scheduled execution completed",
      "The recorded history is incomplete; unobserved work cannot be accepted as recovery.",
      [terminal.id],
    );
  const responses = events.filter(
    (event) => event.kind === "response" && event.requestId && event.response,
  );
  const delivered = new Map(responses.map((event) => [event.requestId, event]));
  const missing = suite.requests.filter((request) => {
    const event = delivered.get(request.id);
    return (
      !event || event.response.status < 200 || event.response.status >= 300
    );
  });
  if (missing.length)
    oracleAdd(
      "checkout:fulfillment",
      "Every request receives a successful business response",
      `${missing.length}/${suite.requests.length} requests lack an observed successful delivery, irrespective of aggregate HTTP metrics.`,
      events
        .filter((event) =>
          missing.some((request) => request.id === event.requestId),
        )
        .map((event) => event.id),
      missing.map((request) => request.id),
    );
  if (suite.scenario === "payments") {
    const ledger = terminal.state?.ledger;
    if (!Array.isArray(ledger)) {
      oracleAdd(
        "checkout:execution-complete",
        "The payment ledger was observed",
        "No terminal payment ledger is available.",
        [terminal.id],
      );
      return violations;
    }
    const expected = new Map(
      suite.requests.map((request) => [oracleOperationKey(request), request]),
    );
    const wrongCount = [...expected.values()].filter(
      (request) =>
        ledger.filter(
          (charge) =>
            oracleOperationKey(charge) === oracleOperationKey(request),
        ).length !== 1,
    );
    if (wrongCount.length)
      oracleAdd(
        "checkout:one-charge",
        "Exactly one captured payment belongs to each order",
        `${wrongCount.length} logical operations have missing or repeated committed payments in the observed ledger.`,
        events
          .filter((event) => event.kind === "commit")
          .map((event) => event.id),
        ledger.map((charge) => charge.id),
      );
    const wrongCharges = ledger.filter((charge) => {
      const request = expected.get(oracleOperationKey(charge));
      return (
        !request ||
        charge.amount !== request.amount ||
        charge.currency !== request.currency
      );
    });
    const wrongResponses = responses.filter((event) => {
      const request = suite.requests.find(
          (item) => item.id === event.requestId,
        ),
        charge = event.response.body;
      return (
        !request ||
        !charge ||
        oracleOperationKey(charge) !== oracleOperationKey(request) ||
        charge.amount !== request.amount ||
        charge.currency !== request.currency ||
        !ledger.some(
          (record) =>
            record.id === charge.id &&
            oracleOperationKey(record) === oracleOperationKey(request),
        )
      );
    });
    if (wrongCharges.length || wrongResponses.length)
      oracleAdd(
        "checkout:amount-tenant",
        "Observed payments and responses match customer, amount and currency",
        `${wrongCharges.length} committed payments and ${wrongResponses.length} delivered responses contradict the authoritative requested operation.`,
        wrongResponses.map((event) => event.id),
        wrongCharges.map((charge) => charge.id),
      );
    const prior = new Map();
    for (const event of events)
      for (const order of event.state?.orders ?? []) {
        if (order.fulfillments > 1)
          oracleAdd(
            "checkout:event-once",
            "Each settlement has one fulfillment effect",
            `Order ${order.orderId ?? order.id} has ${order.fulfillments} observed fulfillment effects.`,
            [event.id],
            [order.id],
          );
        const old = prior.get(order.id);
        if (
          old &&
          (order.version < old.version ||
            (old.status === "settled" && order.status !== "settled"))
        )
          oracleAdd(
            "checkout:transaction-state",
            "Transaction versions never move backwards",
            `Order ${order.orderId ?? order.id} moved from ${old.status}@${old.version} to ${order.status}@${order.version}.`,
            [event.id],
            [order.id],
          );
        prior.set(order.id, { version: order.version, status: order.status });
      }
  } else if (suite.scenario === "cache") {
    const catalog = new Map(
      (suite.initial?.catalog ?? []).map((record) => [
        oracleCatalogKey(record),
        record,
      ]),
    );
    for (const event of responses) {
      const request = suite.requests.find(
          (item) => item.id === event.requestId,
        ),
        record = event.response.body;
      const authoritative = request && catalog.get(oracleCatalogKey(request));
      if (
        !request ||
        !record ||
        !authoritative ||
        oracleCatalogKey(record) !== oracleCatalogKey(request) ||
        record.amount !== authoritative.amount
      )
        oracleAdd(
          "checkout:correct-price",
          "Each delivered price matches its authoritative customer context",
          `Response ${event.requestId} disagrees with the recorded customer, currency, product, version or amount.`,
          [event.id],
          [event.requestId],
        );
    }
  } else
    oracleAdd(
      "checkout:execution-complete",
      "The requested system is supported",
      "This oracle supports the declared payment and pricing reference systems only.",
    );
  return violations;
}

export function projectMetamorphicEffects(commerce) {
  const totals = new Map();
  const currencyTotal = (currency) => {
    if (!totals.has(currency))
      totals.set(currency, {
        count: 0,
        amount: 0,
        fulfilled: 0,
        refund: 0,
        posted: 0,
      });
    return totals.get(currency);
  };
  for (const record of commerce.state.payments) {
    const value = currencyTotal(record.currency);
    value.count++;
    value.amount += record.amount;
  }
  for (const record of commerce.state.orders)
    currencyTotal(record.currency).fulfilled += record.fulfillments;
  for (const record of commerce.state.refunds)
    currencyTotal(record.currency).refund += record.amount;
  for (const record of commerce.state.accounting)
    currencyTotal(record.currency).posted +=
      record.kind === "capture" ? record.amount : -record.amount;
  return JSON.stringify([...totals].sort(([a], [b]) => a.localeCompare(b)));
}
