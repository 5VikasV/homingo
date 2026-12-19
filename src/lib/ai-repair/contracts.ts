import type {
  ContractId,
  JsonValue,
  RepairExample,
  RepairFixture,
  TargetContract,
} from "./types";

const scope =
  "Single-file JavaScript handlers executed in a capability-restricted compartment. Business APIs are controlled reference services, not merchant production systems.";
export const STARTER_TARGETS: TargetContract[] = [
  {
    id: "payments",
    label: "Payment retry idempotency",
    description: "A lost acknowledgement can turn a retry into another charge.",
    scope,
    source: `export async function handle(event, state, api) {\n  for (let attempt = 0; attempt < 3; attempt++) {\n    try { return await api.capture(event.tenant + ':' + event.orderId + ':' + attempt); }\n    catch (error) { if (attempt === 2) throw error; }\n  }\n}`,
    examples: [
      {
        input: {
          events: [
            {
              id: "p1",
              tenant: "north",
              orderId: "417",
              currency: "USD",
              amount: 1200,
              loseAck: true,
            },
          ],
        },
      },
    ],
    api: [
      "await api.capture(idempotencyKey): commit or return an existing authoritative charge; a committed charge may lose its first acknowledgement",
    ],
    invariants: [
      "Exactly one charge per tenant/order",
      "Every requested order completes",
      "Correct owner, currency and amount",
    ],
  },
  {
    id: "cache",
    label: "Customer price isolation",
    description:
      "A product-only cache key crosses tenant and currency boundaries.",
    scope,
    source: `export async function handle(event, state, api) {\n  state.cache = state.cache || {};\n  const key = event.productId;\n  if (!state.cache[key]) state.cache[key] = await api.catalog();\n  return state.cache[key];\n}`,
    examples: [
      {
        input: {
          initial: {
            catalog: [
              {
                tenant: "north",
                currency: "USD",
                productId: "book",
                version: 1,
                amount: 1200,
              },
              {
                tenant: "south",
                currency: "USD",
                productId: "book",
                version: 1,
                amount: 900,
              },
            ],
          },
          events: [
            {
              id: "c1",
              tenant: "north",
              currency: "USD",
              productId: "book",
              version: 1,
            },
            {
              id: "c2",
              tenant: "south",
              currency: "USD",
              productId: "book",
              version: 1,
            },
          ],
        },
      },
    ],
    api: [
      "await api.catalog(): authoritative price for the current request's tenant, currency, product and version",
    ],
    invariants: [
      "Returned price matches the authoritative catalog",
      "Tenant, currency and version remain isolated",
      "Every valid request completes",
    ],
  },
  {
    id: "webhooks",
    label: "Webhook ordering and deduplication",
    description:
      "Repeated and old events regress transaction state or fulfill an order twice.",
    scope,
    source: `export async function handle(event, state, api) {\n  return await api.apply();\n}`,
    examples: [
      {
        input: {
          events: [
            { id: "settled", orderId: "o1", sequence: 2, status: "settled" },
            {
              id: "old-auth",
              orderId: "o1",
              sequence: 1,
              status: "authorized",
            },
            { id: "settled", orderId: "o1", sequence: 2, status: "settled" },
          ],
        },
      },
    ],
    api: [
      "await api.apply(): apply the current webhook to the authoritative order; candidate must guard duplicate IDs and old sequence numbers",
    ],
    invariants: [
      "Order versions never regress",
      "Settlement fulfills an order once",
      "Latest delivered state is retained",
    ],
  },
  {
    id: "inventory",
    label: "Concurrent inventory reservation",
    description:
      "Concurrent reads followed by unchecked writes oversell stock.",
    scope,
    source: `export async function handle(event, state, api) {\n  const stock = await api.readStock();\n  if (stock.available < event.quantity) return { ok: false };\n  await api.yield();\n  return await api.writeReservation({ available: stock.available - event.quantity });\n}`,
    examples: [
      {
        input: {
          initial: { stock: 1 },
          events: [
            { id: "r1", quantity: 1, concurrentGroup: "wave" },
            { id: "r2", quantity: 1, concurrentGroup: "wave" },
          ],
        },
      },
    ],
    api: [
      "await api.readStock(): { available, version }",
      "await api.writeReservation({ available, expectedVersion? }): reserve current request quantity; expectedVersion enables compare-and-swap and returns { ok:false, conflict:true } on conflict",
      "await api.yield(): allow other requests to interleave",
    ],
    invariants: [
      "Reserved quantity never exceeds initial stock",
      "Stock equals initial stock minus accepted reservations",
      "Feasible unit reservations are served",
    ],
  },
  {
    id: "refunds",
    label: "Refund conservation",
    description: "Repeated and excess refunds can exceed captured funds.",
    scope,
    source: `export async function handle(event, state, api) {\n  return await api.refund();\n}`,
    examples: [
      {
        input: {
          initial: { captured: 1000 },
          events: [
            { id: "f1", refundId: "refund-a", amount: 600 },
            { id: "f1-repeat", refundId: "refund-a", amount: 600 },
            { id: "f2", refundId: "refund-b", amount: 400 },
            { id: "f3", refundId: "refund-c", amount: 100 },
          ],
        },
      },
    ],
    api: [
      "await api.balance(): { captured, refunded }",
      "await api.refund(idempotencyKey?): commit the current request's refund; a stable key reuses its prior refund",
    ],
    invariants: [
      "Refunds never exceed captured funds",
      "One refund per logical refund ID",
      "Legitimate non-excess refunds complete",
    ],
  },
  {
    id: "accounting",
    label: "Accounting reconciliation",
    description:
      "Incomplete or repeated journal postings leave balanced HTTP responses and inconsistent books.",
    scope,
    source: `export async function handle(event, state, api) {\n  return await api.post({ debit: event.amount, credit: 0 });\n}`,
    examples: [
      {
        input: {
          events: [
            {
              id: "j1",
              tenant: "north",
              invoiceId: "i1",
              currency: "USD",
              amount: 700,
            },
            {
              id: "j1-repeat",
              tenant: "north",
              invoiceId: "i1",
              currency: "USD",
              amount: 700,
            },
          ],
        },
      },
    ],
    api: [
      "await api.post({ debit, credit, key? }): authoritative journal entry for the current invoice; stable key deduplicates repeated postings",
    ],
    invariants: [
      "Debits equal credits per currency",
      "Exactly one journal entry per tenant/invoice",
      "Recorded amounts match authoritative invoices",
    ],
  },
  {
    id: "custom-json",
    label: "Custom JSON handler",
    description:
      "Provide your own single-file handler and examples with expected JSON outputs.",
    scope:
      "A user-supplied JSON contract and declared relationships; no automatic inference of production business rules.",
    source: `export async function handle(event, state, api) {\n  return event;\n}`,
    examples: [{ input: { items: [3, 1, 2] }, expected: { total: 6 } }],
    api: [],
    invariants: [
      "Output matches the user's declared expected JSON",
      "Declared related inputs preserve their expected relationship",
    ],
  },
];
export const TARGET_CONTRACTS = Object.fromEntries(
  STARTER_TARGETS.map((target) => [target.id, target]),
) as Record<ContractId, TargetContract>;
export function targetContract(id: ContractId): TargetContract {
  const target = Object.hasOwn(TARGET_CONTRACTS, id)
    ? TARGET_CONTRACTS[id]
    : undefined;
  if (!target) throw new Error("Unknown repair contract.");
  return target;
}
export function isContractId(id: unknown): id is ContractId {
  return typeof id === "string" && Object.hasOwn(TARGET_CONTRACTS, id);
}
export function trainingFixtures(
  contractId: ContractId,
  examples?: RepairExample[],
): RepairFixture[] {
  return (
    examples?.length ? examples : targetContract(contractId).examples
  ).map((example, index) => ({
    ...structuredClone(example),
    id: `training-${index + 1}`,
    provenance: "training",
  }));
}
function rng(seed: number) {
  let value = seed >>> 0;
  return () => {
    value = (Math.imul(value, 1664525) + 1013904223) >>> 0;
    return value / 4294967296;
  };
}
export function generateFixtures(
  contractId: ContractId,
  seed: number,
  examples?: RepairExample[],
  options: {
    count?: number;
    provenance?: RepairFixture["provenance"];
    version?: 1 | 2;
  } = {},
): RepairFixture[] {
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff)
    throw new Error("Use an unsigned integer fixture seed.");
  const count = Math.max(1, Math.min(24, options.count ?? 8)),
    random = rng(seed),
    result: RepairFixture[] = [];
  for (let i = 0; i < count; i++) {
    const n = Math.floor(random() * 9000),
      tenant = i % 2 ? `org:${seed}` : `org-${seed}`,
      amount =
        contractId === "payments" && options.version !== 1
          ? i % 4 === 0
            ? 1
            : i % 4 === 2
              ? 999_999_999
              : 100 + n
          : 100 + n;
    let input: JsonValue;
    if (contractId === "payments")
      input = {
        events: [
          {
            id: `p-${i}-a`,
            tenant,
            orderId: `order-${n}`,
            currency: i % 2 ? "EUR" : "USD",
            amount,
            loseAck: true,
          },
          {
            id: `p-${i}-b`,
            tenant,
            orderId: `order-${n}`,
            currency: i % 2 ? "EUR" : "USD",
            amount,
            loseAck: false,
          },
          {
            id: `p-${i}-c`,
            tenant: "org",
            orderId: `${seed}:order-${n}`,
            currency: "USD",
            amount: amount + 1,
            loseAck: true,
          },
        ],
      };
    else if (contractId === "cache") {
      const product = `item-${n}`,
        events = [
          {
            id: `c-${i}-a`,
            tenant: i % 2 ? "org:USD" : tenant,
            currency: "USD",
            productId: product,
            version: 1,
          },
          {
            id: `c-${i}-b`,
            tenant: i % 2 ? "org" : tenant + ":other",
            currency: i % 2 ? "USD" : "EUR",
            productId: i % 2 ? "USD:" + product : product,
            version: i % 2 ? 1 : 2,
          },
        ];
      input = {
        initial: {
          catalog: events.map((e, j) => ({ ...e, amount: amount + j * 127 })),
        },
        events,
      };
    } else if (contractId === "webhooks")
      input = {
        events: [
          { id: `s-${n}`, orderId: `o-${n}`, sequence: 3, status: "settled" },
          {
            id: `a-${n}`,
            orderId: `o-${n}`,
            sequence: 1,
            status: "authorized",
          },
          { id: `s-${n}`, orderId: `o-${n}`, sequence: 3, status: "settled" },
          {
            id: `other-${n}`,
            orderId: `other-order-${n}`,
            sequence: 1,
            status: "authorized",
          },
          {
            id: `other-settled-${n}`,
            orderId: `other-order-${n}`,
            sequence: 2,
            status: "settled",
          },
          {
            id: `s-${n}-again`,
            orderId: `o-${n}`,
            sequence: 3,
            status: "settled",
          },
        ],
      };
    else if (contractId === "inventory") {
      const stock = 1 + (i % 3);
      input = {
        initial: { stock },
        events: Array.from({ length: stock + 2 }, (_, j) => ({
          id: `reserve-${n}-${j}`,
          quantity: 1,
          concurrentGroup: "wave",
        })),
      };
    } else if (contractId === "refunds") {
      const half = Math.floor(amount / 2);
      input = {
        initial: { captured: amount },
        events: [
          { id: `f-${n}-a`, refundId: `a-${n}`, amount: half },
          { id: `f-${n}-repeat`, refundId: `a-${n}`, amount: half },
          { id: `f-${n}-b`, refundId: `b-${n}`, amount: amount - half },
          { id: `f-${n}-excess`, refundId: `c-${n}`, amount: 1 + i },
        ],
      };
    } else if (contractId === "accounting")
      input = {
        events: [
          {
            id: `j-${n}-a`,
            tenant,
            invoiceId: `i-${n}`,
            currency: i % 2 ? "EUR" : "USD",
            amount,
          },
          {
            id: `j-${n}-repeat`,
            tenant,
            invoiceId: `i-${n}`,
            currency: i % 2 ? "EUR" : "USD",
            amount,
          },
          {
            id: `j-${n}-b`,
            tenant: tenant + "x",
            invoiceId: `i-${n}`,
            currency: "USD",
            amount: amount + 19,
          },
        ],
      };
    else {
      const originals = examples?.length
        ? examples
        : targetContract("custom-json").examples;
      const original = originals[i % originals.length];
      result.push({
        ...structuredClone(original),
        id: `generated-${seed}-${i}`,
        seed,
        provenance: options.provenance ?? "generated",
      });
      continue;
    }
    if (contractId === "payments" && options.version !== 1 && i % 4 !== 0) {
      const payment = input as { events: { [key: string]: JsonValue }[] };
      payment.events = payment.events.map((event, index) => ({
        ...event,
        concurrentGroup: "checkout-wave",
        loseAck: i % 4 === 2 ? false : event.loseAck,
        // Deterministically vary arrival order as well as lost acknowledgements.
        ...(index === 1 && i % 4 === 3 ? { loseAck: true } : {}),
      }));
      if (i % 4 === 3) payment.events.reverse();
    }
    result.push({
      id: `generated-${seed}-${i}`,
      input,
      seed,
      provenance: options.provenance ?? "generated",
    });
  }
  return result;
}
