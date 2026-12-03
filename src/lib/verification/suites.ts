import type { ScenarioId } from "../types";
import {
  generateCacheCases,
  generatePaymentCases,
  randomFromSeed,
} from "../workload";
import type { CatalogRecord, ReplayRequest, WorkloadSuite } from "./types";

const scope = (item: ReplayRequest) =>
  JSON.stringify([item.tenant, item.orderId]);
const catalogKey = (item: CatalogRecord) =>
  JSON.stringify([item.tenant, item.currency, item.productId, item.version]);

function baseSuite(
  scenario: ScenarioId,
  seed: number,
  family: string,
  label: string,
): WorkloadSuite {
  if (scenario !== "payments" && scenario !== "cache")
    throw new Error("Unknown scenario.");
  if (!Number.isSafeInteger(seed) || seed < 0 || seed > 0xffffffff)
    throw new Error("Seed must be an unsigned 32-bit integer.");
  return {
    id: `${scenario}-${family.toLowerCase().replaceAll(/[^a-z0-9]+/g, "-")}-${seed}`,
    scenario,
    seed,
    family,
    label,
    conditions: [],
    requests: [],
    initial: { catalog: [], warmCache: [] },
    faults: {},
  };
}

export function makeOrdinarySuite(
  scenario: ScenarioId,
  seed: number,
  healthy = false,
): WorkloadSuite {
  const suite = baseSuite(scenario, seed, "ordinary", "Ordinary requests");
  suite.conditions = [
    "24 requests",
    "Retries and customer boundaries",
    "Fixed starting state",
  ];
  if (scenario === "payments") {
    for (const item of generatePaymentCases(seed)) {
      suite.requests.push({
        id: item.id,
        tenant: item.tenant,
        orderId: item.orderId,
        amount: item.amount,
        currency: item.currency,
        ...(item.concurrentGroup
          ? { concurrentGroup: item.concurrentGroup }
          : {}),
        ...(item.replay ? { replay: true } : {}),
      });
      const key = scope(item);
      if (!suite.faults[key])
        suite.faults[key] = {
          lostAcks: !healthy && item.fault === "lost_ack" ? 1 : 0,
          slowAckMs: !healthy && item.fault === "slow_ack" ? 180 : 0,
        };
    }
  } else {
    const records = new Map<string, CatalogRecord>();
    for (const item of generateCacheCases(seed)) {
      const record = {
        tenant: item.tenant,
        currency: item.currency,
        productId: item.productId,
        version: item.version,
        amount: item.expectedAmount,
      };
      records.set(catalogKey(record), record);
      suite.requests.push({
        id: item.id,
        tenant: item.tenant,
        currency: item.currency,
        productId: item.productId,
        version: item.version,
      });
      if (item.warm)
        suite.initial.warmCache.push({
          key: `v1:${item.productId}`,
          record: { ...record, amount: record.amount + 2200 },
        });
    }
    suite.initial.catalog = [...records.values()];
  }
  return suite;
}

export const STRESS_FAMILIES: Record<ScenarioId, string[]> = {
  payments: [
    "Acknowledgement loss",
    "Repeated requests",
    "Parallel requests",
    "Customer identity",
  ],
  cache: [
    "Customer identity",
    "Currency changes",
    "Price updates",
    "Warm cache & order",
  ],
};

function paymentStress(
  seed: number,
  row: number,
  column: number,
): WorkloadSuite {
  const suite = baseSuite(
    "payments",
    seed,
    STRESS_FAMILIES.payments[row],
    `Condition ${column + 1}`,
  );
  const random = randomFromSeed(seed ^ (row * 0x9e37 + column * 0x51ad));
  const amount = 2000 + Math.floor(random() * 18000);
  const order = `ORD-${100 + Math.floor(random() * 9000)}`;
  const add = (
    tenant: string,
    orderId: string,
    cost: number,
    extra: Partial<ReplayRequest> = {},
  ) => {
    const item: ReplayRequest = {
      id: `pay-${row}-${column}-${suite.requests.length + 1}`,
      tenant,
      orderId,
      currency: "INR",
      amount: cost,
      ...extra,
    };
    suite.requests.push(item);
    return item;
  };
  for (let noise = 0; noise < 4; noise++)
    add(
      noise % 2 ? "atlas" : "orbit",
      `${order}-safe-${noise}`,
      amount + noise * 125,
    );
  if (row === 0) {
    const lostAcks = column % 3;
    const item = add("atlas", `${order}-network`, amount + 700);
    suite.faults[scope(item)] = {
      lostAcks,
      slowAckMs: lostAcks ? 0 : [0, 180, 420][Math.floor(column / 3)] || 180,
    };
    suite.conditions = [
      `${lostAcks} lost acknowledgement${lostAcks === 1 ? "" : "s"}`,
      lostAcks
        ? "Payment commits before response loss"
        : "Healthy or delayed response",
      `Retry budget: 3 attempts`,
    ];
    suite.label = lostAcks
      ? `${lostAcks} lost replies`
      : `Response delay ${suite.faults[scope(item)].slowAckMs}ms`;
  } else if (row === 1) {
    const item = add(
      column % 2 ? "atlas" : "orbit",
      `${order}-repeat`,
      amount + 900,
    );
    suite.faults[scope(item)] = { lostAcks: column % 2, slowAckMs: 0 };
    for (let repeat = 0; repeat < 2 + (column % 4); repeat++)
      add(item.tenant, item.orderId!, item.amount!, { replay: true });
    if (column % 2) suite.requests.splice(2, 0, suite.requests.pop()!);
    suite.conditions = [
      `${2 + (column % 4)} repeated checkout requests`,
      "Operation identity remains unchanged",
      column % 2
        ? "Repeat arrives before the original request"
        : "Original request arrives first",
    ];
    suite.label = `${2 + (column % 4)} repeats`;
  } else if (row === 2) {
    const tenant = column % 2 ? "atlas" : "orbit";
    const copies = 2 + (column % 3);
    for (let index = 0; index < copies; index++)
      add(tenant, `${order}-parallel`, amount + 1200, {
        concurrentGroup: `group-${column}`,
      });
    suite.faults[scope(suite.requests.at(-1)!)] = {
      lostAcks: column % 3,
      slowAckMs: 0,
    };
    suite.conditions = [
      `${copies} concurrent requests`,
      `${column % 3} lost replies`,
      "Atomic provider commits",
    ];
    suite.label = `${copies} parallel requests`;
  } else {
    const names = [
      "north",
      "south",
      "coast",
      "café",
      "team one",
      "東京",
      "atlas",
      "orbit",
    ];
    const prefix = names[column],
      segment = column % 2 ? `eu:${column}` : `eu-${column}`;
    const tail = String(417 + column);
    const first = {
      tenant: `${prefix}:${segment}`,
      order: tail,
      amount: amount + 1300,
    };
    const second = {
      tenant: prefix,
      order: `${segment}:${tail}`,
      amount: amount + 2700,
    };
    for (const item of column % 2 ? [second, first] : [first, second]) {
      const request = add(item.tenant, item.order, item.amount);
      suite.faults[scope(request)] = { lostAcks: 1, slowAckMs: 0 };
    }
    suite.conditions = [
      "Two distinct customer/order identities",
      "Separator-bearing identifiers",
      "Acknowledgement loss remains active",
      column % 2 ? "Reversed arrival order" : "Original arrival order",
    ];
    suite.label =
      column % 2 ? "Identity collision, reversed" : "Identity collision";
  }
  return suite;
}

function cacheStress(seed: number, row: number, column: number): WorkloadSuite {
  const suite = baseSuite(
    "cache",
    seed,
    STRESS_FAMILIES.cache[row],
    `Condition ${column + 1}`,
  );
  const random = randomFromSeed(seed ^ (row * 0x92ad + column * 0x49ae));
  const amount = 2500 + Math.floor(random() * 16000);
  const product = `ITEM-${100 + Math.floor(random() * 9000)}`;
  const add = (
    tenant: string,
    currency: string,
    productId: string,
    version: number,
    price: number,
  ) => {
    const record = { tenant, currency, productId, version, amount: price };
    suite.initial.catalog.push(record);
    suite.requests.push({
      id: `price-${row}-${column}-${suite.requests.length + 1}`,
      tenant,
      currency,
      productId,
      version,
    });
    return record;
  };
  for (let noise = 0; noise < 4; noise++)
    add(
      noise % 2 ? "atlas" : "orbit",
      "USD",
      `${product}-safe-${noise}`,
      1,
      amount + noise * 125,
    );
  if (row === 0) {
    const tenant = [
      "north",
      "south",
      "coast",
      "café",
      "team one",
      "東京",
      "atlas",
      "orbit",
    ][column];
    const a = {
      tenant: `${tenant}:USD`,
      currency: "EUR",
      product: `${product}:x`,
      price: amount + 700,
    };
    const b = {
      tenant,
      currency: "USD",
      product: `EUR:${product}:x`,
      price: amount + 1900,
    };
    for (const item of column % 2 ? [b, a] : [a, b])
      add(item.tenant, item.currency, item.product, column + 1, item.price);
    suite.conditions = [
      "Distinct customer, currency and product identities",
      "Separator-bearing identifiers",
      column % 2 ? "Reversed population order" : "Original population order",
    ];
    suite.label =
      column % 2 ? "Identity collision, reversed" : "Identity collision";
  } else if (row === 1) {
    const currencies =
      column % 2 ? ["INR", "EUR", "USD"] : ["USD", "EUR", "INR"];
    currencies.forEach((currency, index) =>
      add(
        column % 3 ? "atlas" : "orbit",
        currency,
        product,
        2,
        amount + (index + 1) * 700,
      ),
    );
    suite.conditions = [
      "USD, EUR and INR",
      "One product across currencies",
      column % 2 ? "Reversed population order" : "Original population order",
    ];
    suite.label = column % 2 ? "INR → EUR → USD" : "USD → EUR → INR";
  } else if (row === 2) {
    const versions = column % 2 ? [3, 1, 2] : [1, 2, 3];
    versions.forEach((version) =>
      add(
        column % 3 ? "atlas" : "orbit",
        column % 2 ? "EUR" : "USD",
        product,
        version + column,
        amount + version * 350,
      ),
    );
    suite.conditions = [
      "Three authoritative price versions",
      "Price changes between requests",
      column % 2 ? "Non-monotonic request order" : "Increasing request order",
    ];
    suite.label = column % 2 ? "New → old → current" : "Three price versions";
  } else {
    const first = column % 2 ? "orbit" : "atlas",
      second = first === "atlas" ? "orbit" : "atlas";
    const record = add(first, "USD", product, 2, amount + 300);
    add(second, "USD", product, 2, amount + 950);
    add(second, "EUR", product, 2 + (column % 2), amount + 1700);
    suite.initial.warmCache.push({
      key: `v1:${product}`,
      record: { ...record, version: 1, amount: amount - 700 },
    });
    for (let index = 0; index < column % 4; index++)
      suite.initial.warmCache.push({
        key: `v1:archived-${index}`,
        record: { ...record, productId: `archived-${index}`, version: 1 },
      });
    suite.conditions = [
      `${suite.initial.warmCache.length} pre-existing cache records`,
      "A stale product-only entry",
      "Customer/currency requests interleave",
    ];
    suite.label = `${suite.initial.warmCache.length} warm entries`;
  }
  return suite;
}

export function generateStressSuites(
  scenario: ScenarioId,
  seed: number,
): WorkloadSuite[] {
  const suites: WorkloadSuite[] = [];
  for (let row = 0; row < 4; row++)
    for (let column = 0; column < 8; column++) {
      const suite =
        scenario === "payments"
          ? paymentStress(seed, row, column)
          : cacheStress(seed, row, column);
      suite.id = `${scenario}-stress-${seed}-${row}-${column}`;
      suites.push(suite);
    }
  return suites;
}
