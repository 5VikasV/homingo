import type { ScenarioId } from "../types";
import type {
  ExecutionConfiguration,
  ReplayRequest,
  WorkloadSuite,
} from "../verification/types";
import type {
  ConditionChange,
  ConditionKey,
  ConditionValues,
  ParadoxWorkloadSuite,
} from "./types";

export const GENERATOR_VERSION = "nightshift-conditions/1.0.0";
export const BASE_CONDITIONS: ConditionValues = {
  latencyMs: 24,
  ackLosses: 0,
  concurrency: 1,
  duplicateWebhooks: 0,
  outOfOrder: false,
  identityCollision: false,
};
export const CONDITION_LABELS: Record<ConditionKey, string> = {
  latencyMs: "Response latency (ms)",
  ackLosses: "Lost acknowledgements",
  concurrency: "Concurrent operations (limit)",
  duplicateWebhooks: "Additional settlement deliveries",
  outOfOrder: "Settlement before authorization",
  identityCollision: "Separator-bearing customer identities",
};
export function seededRandom(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}
export function deriveParadoxSeed(seed: number, domain: number): number {
  let value = (seed ^ Math.imul(domain + 1, 0x9e3779b9)) >>> 0;
  value = Math.imul(value ^ (value >>> 16), 0x85ebca6b);
  value = Math.imul(value ^ (value >>> 13), 0xc2b2ae35);
  return (value ^ (value >>> 16)) >>> 0;
}
export function assertParadoxSeed(seed: number) {
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff)
    throw new Error("Use a whole-number seed from 0 to 4294967295.");
}
export function changesBetween(
  before: ConditionValues,
  after: ConditionValues,
): ConditionChange[] {
  return (Object.keys(BASE_CONDITIONS) as ConditionKey[])
    .filter((key) => before[key] !== after[key])
    .map((condition) => ({
      condition,
      label: CONDITION_LABELS[condition],
      before: before[condition],
      after: after[condition],
    }));
}
function conditionId(conditions: ConditionValues) {
  let hash = 2166136261;
  for (const char of JSON.stringify(conditions))
    hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
  return (hash >>> 0).toString(36);
}
export function generateControlledSuite(
  scenario: ScenarioId,
  seed: number,
  supplied: ConditionValues,
): ParadoxWorkloadSuite {
  assertParadoxSeed(seed);
  if (scenario !== "payments" && scenario !== "cache")
    throw new Error("Choose payments or customer pricing.");
  const c = { ...BASE_CONDITIONS, ...supplied };
  for (const [name, min, max] of [
    ["latencyMs", 1, 240],
    ["ackLosses", 0, 2],
    ["concurrency", 1, 3],
    ["duplicateWebhooks", 0, 2],
  ] as const)
    if (!Number.isInteger(c[name]) || c[name] < min || c[name] > max)
      throw new Error(`Invalid ${CONDITION_LABELS[name]} condition.`);
  if (
    typeof c.outOfOrder !== "boolean" ||
    typeof c.identityCollision !== "boolean"
  )
    throw new Error("Event and identity conditions must be boolean.");
  const random = seededRandom(seed);
  const customers = 2 + (seed % 2);
  const requests: ReplayRequest[] = [];
  const catalog: WorkloadSuite["initial"]["catalog"] = [];
  const arrivals: ExecutionConfiguration["arrivals"] = [],
    network: ExecutionConfiguration["network"] = [],
    webhooks: ExecutionConfiguration["webhooks"] = [];
  for (let customer = 0; customer < customers; customer++) {
    let tenant = `tenant-${seed}-${customer}`,
      orderId = `order-${seed}-${customer}`,
      productId = `product-${seed}`;
    if (c.identityCollision && customer < 2) {
      if (scenario === "payments") {
        tenant = customer === 0 ? `group:${seed}` : "group";
        orderId = customer === 0 ? "checkout" : `${seed}:checkout`;
      } else {
        tenant = customer === 0 ? "account:USD" : "account";
        productId = customer === 0 ? `product-${seed}` : `USD:product-${seed}`;
      }
    }
    const amount = 1400 + customer * 470 + Math.floor(random() * 900);
    if (scenario === "cache")
      for (const version of [1, 2])
        catalog.push({
          tenant,
          currency: "USD",
          productId,
          version,
          amount: amount + (version - 1) * 130,
        });
    const start = Math.floor(customer / c.concurrency) * 500;
    const item: ReplayRequest =
      scenario === "payments"
        ? {
            id: `request-${customer}-0`,
            tenant,
            currency: "USD",
            orderId,
            amount,
          }
        : {
            id: `request-${customer}-0`,
            tenant,
            currency: "USD",
            productId,
            version: 2,
            amount: amount + 130,
          };
    const request = { ...item, replay: false };
    requests.push(request);
    arrivals.push({ requestId: request.id, atMs: start });
    for (let attempt = 0; attempt < 3; attempt++)
      network.push({
        requestId: request.id,
        attempt,
        delayMs: c.latencyMs,
        dropAck: attempt < c.ackLosses,
      });
    if (scenario === "payments") {
      const eventId = `settled-${customer}`;
      webhooks.push({
        id: `authorized-${customer}`,
        requestId: item.id,
        atMs: start + (c.outOfOrder ? 1750 : 1600),
        sequence: 1,
        status: "authorized",
      });
      webhooks.push({
        id: eventId,
        requestId: item.id,
        atMs: start + 1700,
        sequence: 2,
        status: "settled",
      });
      for (let duplicate = 0; duplicate < c.duplicateWebhooks; duplicate++)
        webhooks.push({
          id: `redelivery-${customer}-${duplicate}`,
          duplicateOf: eventId,
          requestId: item.id,
          atMs: start + 1710 + duplicate * 10,
          sequence: 2,
          status: "settled",
        });
    }
  }
  return {
    id: `paradox-${scenario}-${seed}-${conditionId(c)}`,
    scenario,
    seed,
    family: "Controlled intervention",
    label: "Same checkout, controlled execution conditions",
    conditions: (Object.keys(c) as ConditionKey[]).map(
      (key) => `${CONDITION_LABELS[key]}: ${c[key]}`,
    ),
    requests,
    initial: { catalog, warmCache: [] },
    faults: {},
    execution: {
      version: 1,
      schedulerSeed: seed,
      arrivals,
      network,
      webhooks,
      maxEvents: 512,
    },
    commerceInitialStock: customers,
  };
}

export function interventionConditions(
  scenario: ScenarioId,
  seed: number,
): ConditionValues[] {
  const probes: ConditionValues[] = [];
  const add = (part: Partial<ConditionValues>) =>
    probes.push({ ...BASE_CONDITIONS, ...part });
  // Safety failures are investigated before availability boundaries.
  if (scenario === "payments") {
    add({ duplicateWebhooks: 1 });
    add({ duplicateWebhooks: 2 });
    add({ outOfOrder: true });
  }
  add({ concurrency: 2 });
  add({ concurrency: 3 });
  add({ identityCollision: true });
  add({ ackLosses: 1 });
  add({ ackLosses: 2 });
  add({ latencyMs: 101 });
  add({ latencyMs: 160 + (seed % 70) });
  const random = seededRandom(deriveParadoxSeed(seed, 190));
  for (let i = 0; i < 4; i++)
    probes.push({
      latencyMs: 15 + Math.floor(random() * 220),
      ackLosses: Math.floor(random() * 3),
      concurrency: 1 + Math.floor(random() * 3),
      duplicateWebhooks: scenario === "payments" ? Math.floor(random() * 3) : 0,
      outOfOrder: scenario === "payments" && random() < 0.5,
      identityCollision: random() < 0.5,
    });
  return probes;
}

export function withheldConditions(
  scenario: ScenarioId,
  seed: number,
  count = 8,
): { seed: number; conditions: ConditionValues }[] {
  const used = new Set([
    seed,
    deriveParadoxSeed(seed, 300),
    ...Array.from({ length: 4 }, (_, index) =>
      deriveParadoxSeed(seed, 100 + index),
    ),
  ]);
  return Array.from(
    { length: Math.min(12, Math.max(4, count)) },
    (_, index) => {
      let domain = 10000 + index,
        holdoutSeed = deriveParadoxSeed(seed, domain);
      while (used.has(holdoutSeed))
        holdoutSeed = deriveParadoxSeed(seed, ++domain);
      used.add(holdoutSeed);
      const random = seededRandom(holdoutSeed);
      return {
        seed: holdoutSeed,
        conditions: {
          latencyMs: 12 + Math.floor(random() * 224),
          ackLosses: Math.floor(random() * 3),
          concurrency: 1 + Math.floor(random() * 3),
          duplicateWebhooks: scenario === "payments" ? index % 3 : 0,
          outOfOrder: scenario === "payments" && index % 2 === 1,
          identityCollision: index % 3 === 0,
        },
      };
    },
  );
}
