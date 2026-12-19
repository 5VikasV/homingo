/** Independent host-side checks. Never accepts candidate-supplied verdicts. */
export const ORACLE_VERSION = "nightshift-source-oracle/2.0.0";
export function canonicalJSON(value) {
  if (Array.isArray(value))
    return "[" + value.map(canonicalJSON).join(",") + "]";
  if (value && typeof value === "object")
    return (
      "{" +
      Object.keys(value)
        .sort()
        .map((key) => JSON.stringify(key) + ":" + canonicalJSON(value[key]))
        .join(",") +
      "}"
    );
  return JSON.stringify(value ?? null);
}
const tuple = (...values) => JSON.stringify(values);
export function evaluateFixture(contractId, fixture, raw, allRaw = []) {
  const checks = [],
    input =
      fixture.input && typeof fixture.input === "object" ? fixture.input : {},
    events =
      contractId === "custom-json"
        ? fixture.relation?.kind === "retry-idempotency"
          ? [fixture.input, fixture.input]
          : [fixture.input]
        : (input.events ?? []),
    initial = input.initial ?? {},
    observed = raw.observations ?? {};
  const add = (id, label, passed, detail) =>
    checks.push({ id, label, passed: !!passed, detail });
  add(
    "completed",
    "Every fixture event completed within its bound",
    !raw.error &&
      Array.isArray(raw.outputs) &&
      raw.outputs.length === events.length,
    raw.error ||
      `${raw.outputs?.length ?? 0}/${events.length} event responses retained`,
  );
  if (raw.error) return { ...raw, checks, passed: false };
  if (contractId === "payments") {
    const expected = new Map(
        events.map((event) => [tuple(event.tenant, event.orderId), event]),
      ),
      charges = observed.charges ?? [];
    add(
      "payment-unique",
      "Exactly one charge per logical order",
      charges.length === expected.size &&
        [...expected.values()].every(
          (event) =>
            charges.filter(
              (row) =>
                row.tenant === event.tenant && row.orderId === event.orderId,
            ).length === 1,
        ),
      `${charges.length} charges for ${expected.size} logical orders`,
    );
    add(
      "payment-integrity",
      "Charges retain the authoritative owner, currency and amount",
      charges.every((row) => {
        const event = expected.get(tuple(row.tenant, row.orderId));
        return (
          event &&
          row.amount === event.amount &&
          row.currency === event.currency
        );
      }),
      "Checked against retained input identities and amounts",
    );
    add(
      "payment-response",
      "Every checkout returns its own committed charge",
      events.every((event, index) => {
        const row = raw.outputs[index];
        return (
          row &&
          row.tenant === event.tenant &&
          row.orderId === event.orderId &&
          row.amount === event.amount &&
          row.currency === event.currency &&
          charges.some(
            (charge) =>
              charge.id === row.id &&
              ["tenant", "orderId", "currency", "amount"].every(
                (field) => charge[field] === row[field],
              ),
          )
        );
      }),
      "Compared returned records with the independently retained charge ledger",
    );
  } else if (contractId === "cache") {
    const catalog = initial.catalog ?? [];
    add(
      "catalog-integrity",
      "Every response matches the authoritative scoped catalog",
      events.every((event, index) => {
        const expected = catalog.find((row) =>
            ["tenant", "currency", "productId", "version"].every(
              (key) => row[key] === event[key],
            ),
          ),
          response = raw.outputs[index];
        return (
          expected &&
          response &&
          ["tenant", "currency", "productId", "version", "amount"].every(
            (key) => response[key] === expected[key],
          )
        );
      }),
      "Tenant, currency, product, version and price are checked independently",
    );
  } else if (contractId === "webhooks") {
    const orders = observed.orders ?? [],
      applied = observed.applied ?? [],
      ids = [...new Set(events.map((event) => event.orderId))];
    add(
      "webhook-monotonic",
      "Applied transaction versions never regress",
      applied.every((row) => row.sequence >= row.previousSequence),
      "Checked recorded before/after versions",
    );
    add(
      "webhook-once",
      "Settlement fulfills each order exactly once",
      ids.every((id) => {
        const order = orders.find((row) => row.orderId === id);
        return (
          order &&
          order.fulfillments ===
            (events.some(
              (event) => event.orderId === id && event.status === "settled",
            )
              ? 1
              : 0)
        );
      }),
      "Repeated and reordered deliveries retain a single settlement effect",
    );
    add(
      "webhook-latest",
      "Latest delivered state is retained",
      ids.every((id) => {
        const last = events
            .filter((event) => event.orderId === id)
            .sort((a, b) => b.sequence - a.sequence)[0],
          order = orders.find((row) => row.orderId === id);
        return (
          order &&
          order.sequence === last.sequence &&
          order.status === last.status
        );
      }),
      "Compared final records with highest delivered sequence",
    );
  } else if (contractId === "inventory") {
    const rows = observed.reservations ?? [],
      quantity = rows.reduce((sum, row) => sum + Number(row.quantity), 0),
      stock = Number(initial.stock ?? 0);
    add(
      "inventory-capacity",
      "Accepted reservations do not oversell initial stock",
      quantity <= stock &&
        rows.every(
          (row) => Number.isSafeInteger(row.quantity) && row.quantity > 0,
        ),
      "Compared committed reservation quantity with authoritative initial stock",
    );
    add(
      "inventory-conservation",
      "Final stock reconciles with committed reservations",
      observed.stock === stock - quantity && observed.stock >= 0,
      `${stock} initial - ${quantity} reserved = ${observed.stock} final`,
    );
    add(
      "inventory-unique",
      "One reservation per request",
      new Set(rows.map((row) => row.requestId)).size === rows.length,
      "Request identity checked against committed records",
    );
    const valid = rows.every((row) =>
      events.some(
        (event) =>
          event.id === row.requestId && event.quantity === row.quantity,
      ),
    );
    const allUnit = events.every((event) => event.quantity === 1),
      expected = allUnit ? Math.min(stock, events.length) : null;
    add(
      "inventory-availability",
      "Feasible legitimate reservations are served",
      valid &&
        (expected === null
          ? !events.some((event) => event.quantity <= stock) || rows.length > 0
          : rows.length === expected),
      expected === null
        ? "Reservation ownership and feasible progress checked"
        : `${rows.length}/${expected} feasible unit reservations accepted`,
    );
  } else if (contractId === "refunds") {
    const rows = observed.refunds ?? [],
      captured = Number(initial.captured ?? 0),
      total = rows.reduce((sum, row) => sum + Number(row.amount), 0),
      seen = new Set(),
      expected = [];
    let remaining = captured;
    for (const event of events) {
      if (seen.has(event.refundId)) continue;
      seen.add(event.refundId);
      if (event.amount <= remaining) {
        expected.push(event);
        remaining -= event.amount;
      }
    }
    add(
      "refund-conservation",
      "Refunds cannot exceed captured funds",
      total <= captured &&
        rows.every((row) => Number.isSafeInteger(row.amount) && row.amount > 0),
      `${total} refunded / ${captured} captured`,
    );
    add(
      "refund-unique",
      "Each logical refund has one financial effect",
      new Set(rows.map((row) => row.refundId)).size === rows.length,
      "Logical refund identifiers are independent of delivery IDs",
    );
    add(
      "refund-availability",
      "Legitimate non-excess refunds complete",
      rows.length === expected.length &&
        expected.every((event) =>
          rows.some(
            (row) =>
              row.refundId === event.refundId && row.amount === event.amount,
          ),
        ),
      "Compared with retained sequential legitimate-refund requests",
    );
  } else if (contractId === "accounting") {
    const rows = observed.journals ?? [],
      expected = new Map(
        events.map((event) => [tuple(event.tenant, event.invoiceId), event]),
      ),
      totals = new Map();
    for (const row of rows) {
      const total = totals.get(row.currency) ?? [0, 0];
      total[0] += row.debit;
      total[1] += row.credit;
      totals.set(row.currency, total);
    }
    add(
      "accounting-balanced",
      "Debits equal credits for every currency",
      [...totals.values()].every((total) => total[0] === total[1]),
      "Currency totals are never mixed",
    );
    add(
      "accounting-unique",
      "Exactly one journal entry per logical invoice",
      rows.length === expected.size &&
        [...expected.values()].every(
          (event) =>
            rows.filter(
              (row) =>
                row.tenant === event.tenant &&
                row.invoiceId === event.invoiceId,
            ).length === 1,
        ),
      "Compared tenant/invoice identities with committed journals",
    );
    add(
      "accounting-amount",
      "Journal postings match authoritative invoice amounts",
      rows.every((row) => {
        const event = expected.get(tuple(row.tenant, row.invoiceId));
        return (
          event &&
          row.currency === event.currency &&
          row.debit === event.amount &&
          row.credit === event.amount
        );
      }),
      "Both sides and currency match retained invoice inputs",
    );
  } else if (contractId === "custom-json") {
    if (Object.prototype.hasOwnProperty.call(fixture, "expected"))
      add(
        "custom-expected",
        "Result matches the user-declared expected JSON",
        raw.outputs.length > 0 &&
          raw.outputs.every(
            (output) =>
              canonicalJSON(output) === canonicalJSON(fixture.expected),
          ),
        "Canonical JSON comparison with the user-supplied expected result",
      );
    else if (!fixture.relation)
      add(
        "custom-oracle",
        "Custom fixture declares an expected result or relationship",
        false,
        "No independent business expectation was supplied for this custom input",
      );
    if (fixture.relation) {
      const other = allRaw.find(
          (row) => row.fixtureId === fixture.relation.sourceFixtureId,
        ),
        anchor = other && !other.error ? other.outputs[0] : fixture.expected;
      add(
        "custom-relationship",
        `Declared ${fixture.relation.kind} relationship holds`,
        anchor !== undefined &&
          raw.outputs.length > 0 &&
          raw.outputs.every(
            (output) => canonicalJSON(output) === canonicalJSON(anchor),
          ),
        "Only the explicitly declared output relationship and user expectation are checked",
      );
    }
  } else
    add(
      "known-contract",
      "Known business contract",
      false,
      "Unsupported contract",
    );
  return {
    ...raw,
    checks,
    passed: checks.length > 0 && checks.every((check) => check.passed),
  };
}

export const checkExecution = evaluateFixture;
