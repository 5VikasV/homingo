import type { ScenarioId } from "../types";
import { RUNTIME_VERSION } from "../../../public/replay-runtime.mjs";
import { evaluateWorkload, sha256 } from "./evaluate";
import { policyFor, policySource } from "./policies";
import { summarizeResult } from "./campaign-core";
import type {
  CatalogRecord,
  ExecutionBranch,
  ExplorationOptions,
  ExplorationResult,
  PolicyId,
  PolicySpec,
  ReplayRequest,
  WorkloadSuite,
} from "./types";

function randomFor(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}
function deriveSeed(seed: number, index: number) {
  let value = (seed ^ Math.imul(index + 1, 0x9e3779b9)) >>> 0;
  value = Math.imul(value ^ (value >>> 16), 0x85ebca6b);
  value = Math.imul(value ^ (value >>> 13), 0xc2b2ae35);
  return (value ^ (value >>> 16)) >>> 0;
}
export function discoveryPolicyFor(
  scenario: ScenarioId,
  id: PolicyId,
): PolicySpec {
  const policy = policyFor(scenario, id);
  const guarded = id === "strengthened" || id === "uncached";
  return {
    ...policy,
    executionPolicy: { deduplicateEvents: guarded, monotonicVersions: guarded },
    ...(guarded
      ? {
          description: `${policy.description} Deduplicate settlement events and reject older transaction versions.`,
        }
      : {}),
  };
}

export function generateDiscoverySuites(
  scenario: ScenarioId,
  seed: number,
  options: { branchCount?: number } = {},
): WorkloadSuite[] {
  if (scenario !== "payments" && scenario !== "cache")
    throw new Error("Unsupported system.");
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff)
    throw new Error("Seed must be an unsigned 32-bit integer.");
  const requested = options.branchCount ?? 48;
  if (!Number.isFinite(requested))
    throw new Error("Branch count must be finite.");
  const count = Math.max(1, Math.min(64, Math.trunc(requested)));
  const suites: WorkloadSuite[] = [];
  for (let index = 0; index < count; index++) {
    const branchSeed = deriveSeed(seed, index);
    const random = randomFor(branchSeed);
    const integer = (minimum: number, maximum: number) =>
      minimum + Math.floor(random() * (maximum - minimum + 1));
    const collision = random() < 0.52;
    const customers = integer(2, 5);
    const requests: ReplayRequest[] = [];
    const catalog: CatalogRecord[] = [];
    const copies = integer(2, 4);
    for (let customer = 0; customer < customers; customer++) {
      const tenant =
        collision && customer < 2
          ? customer === 0
            ? `team:${seed}`
            : "team"
          : `tenant-${seed}-${customer}`;
      if (scenario === "payments") {
        const orderId =
          collision && customer < 2
            ? customer === 0
              ? "checkout"
              : `${seed}:checkout`
            : `order-${customer}`;
        const amount = integer(900, 25000);
        for (
          let copy = 0;
          copy < (customer === 0 ? copies : integer(1, 2));
          copy++
        )
          requests.push({
            id: `request-${customer}-${copy}`,
            tenant,
            orderId,
            currency: customer % 2 ? "EUR" : "USD",
            amount,
            ...(customer === 0
              ? { concurrentGroup: "checkout-concurrency" }
              : {}),
            replay: copy > 0,
          });
      } else {
        for (let version = 1; version <= integer(2, 4); version++) {
          const currency = customer % 2 ? "EUR" : "USD";
          const productId = `product-${integer(0, 1)}`;
          const record = {
            tenant,
            currency,
            productId,
            version,
            amount: integer(900, 25000),
          };
          catalog.push(record);
          requests.push({
            ...record,
            id: `price-${customer}-${version}`,
            concurrentGroup: "catalog-concurrency",
          });
        }
      }
    }
    // A delimiter collision is a generated input choice, not a fabricated failure.
    // Both records must share all remaining fields to collide under a colon key.
    if (scenario === "cache" && collision && catalog.length >= 2) {
      const first = catalog.find((row) => row.tenant === `team:${seed}`)!;
      const second = catalog.find((row) => row.tenant === "team")!;
      const firstRequest = requests.find((row) => row.tenant === first.tenant)!;
      first.tenant = "team:USD";
      first.currency = "EUR";
      Object.assign(firstRequest, first);
      second.currency = "USD";
      second.productId = `EUR:${first.productId}`;
      second.version = first.version;
      const request = requests.find((row) => row.tenant === second.tenant)!;
      Object.assign(request, second);
    }
    const arrivals = requests.map((request) => ({
      requestId: request.id,
      atMs: integer(0, 65),
    }));
    const network = requests.flatMap((request) => {
      const lostCount = integer(0, 2);
      return Array.from({ length: 3 }, (_, attempt) => ({
        requestId: request.id,
        attempt,
        delayMs: attempt === 2 ? integer(8, 55) : integer(8, 220),
        dropAck: attempt < lostCount && random() < 0.7,
      }));
    });
    const webhooks: NonNullable<WorkloadSuite["execution"]>["webhooks"] = [];
    if (scenario === "payments") {
      const eventHazards = random() < 0.76;
      const unique = new Map(
        requests.map((request) => [
          JSON.stringify([request.tenant, request.orderId]),
          request,
        ]),
      );
      for (const [operation, request] of unique) {
        const settledAt = integer(420, 720);
        const eventId = `settle-${request.id}`;
        const reordered = eventHazards && random() < 0.6;
        webhooks.push({
          id: `authorize-${request.id}`,
          requestId: request.id,
          atMs: reordered
            ? settledAt + integer(20, 120)
            : settledAt - integer(20, 100),
          sequence: 1,
          status: "authorized",
        });
        webhooks.push({
          id: eventId,
          requestId: request.id,
          atMs: settledAt,
          sequence: 2,
          status: "settled",
        });
        if (eventHazards && random() < 0.72)
          webhooks.push({
            id: `redelivery-${request.id}`,
            duplicateOf: eventId,
            requestId: request.id,
            atMs: settledAt + integer(5, 180),
            sequence: 2,
            status: "settled",
          });
        void operation;
      }
    }
    const initialWarm =
      scenario === "cache" && random() < 0.6 && catalog[0]
        ? [
            {
              key: `v1:${catalog[0].productId}`,
              record: {
                ...catalog[0],
                amount: Math.max(1, catalog[0].amount - integer(100, 500)),
              },
            },
          ]
        : [];
    const dropped = network.filter((entry) => entry.dropAck).length;
    const delayed = network.filter((entry) => entry.delayMs > 100).length;
    const reordered = webhooks.some(
      (hook) =>
        hook.sequence === 1 &&
        hook.atMs >
          (webhooks.find(
            (other) =>
              other.requestId === hook.requestId && other.sequence === 2,
          )?.atMs ?? Infinity),
    );
    suites.push({
      id: `explore-${scenario}-${seed}-${index}-${branchSeed.toString(36)}`,
      scenario,
      seed: branchSeed,
      family:
        scenario === "payments" ? "Checkout execution" : "Price execution",
      label: `${requests.length} requests · ${dropped} lost replies · ${delayed} delayed replies`,
      conditions: [
        `${customers} customer identities`,
        `${requests.length} concurrent arrivals`,
        `${dropped} scheduled acknowledgement drops`,
        `${delayed} responses beyond 100ms`,
        ...(webhooks.some((hook) => hook.duplicateOf)
          ? ["Duplicate settlement delivery"]
          : []),
        ...(reordered ? ["Settlement before authorization"] : []),
        ...(collision ? ["Separator-bearing identity fields"] : []),
      ],
      requests,
      initial: { catalog, warmCache: initialWarm },
      faults: {},
      execution: {
        version: 1,
        schedulerSeed: branchSeed,
        arrivals,
        network,
        webhooks,
        maxEvents: 512,
      },
    });
  }
  return suites;
}

export async function runDiscoveryCore(
  scenario: ScenarioId,
  seed: number,
  policy: PolicySpec,
  options: ExplorationOptions = {},
): Promise<ExplorationResult> {
  const started = performance.now();
  const suites = generateDiscoverySuites(scenario, seed, options);
  const sourceHash = await sha256(policySource(policy));
  const branches: ExecutionBranch[] = [];
  const maxMs = Math.max(0, Math.min(options.maxMs ?? 5000, 5000));
  let status: ExplorationResult["status"] = "complete";
  for (let index = 0; index < suites.length; index++) {
    if (options.signal?.aborted) {
      status = "cancelled";
      break;
    }
    if (performance.now() - started >= maxMs) {
      status = "budget-exceeded";
      break;
    }
    const suite = suites[index];
    const result = await evaluateWorkload(suite, policy);
    const branch: ExecutionBranch = {
      id: suite.id,
      branchPoint: "Initial state / generated seeded execution",
      depth: 0,
      suite,
      result: summarizeResult(result),
    };
    branches.push(branch);
    options.onProgress?.(branch, branches.length, suites.length);
    if (index % 3 === 2)
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
  }
  return {
    id: `exploration-${scenario}-${seed}-${policy.id}-${sourceHash.slice(0, 10)}`,
    scenario,
    seed,
    policyId: policy.id,
    sourceHash,
    runtimeVersion: RUNTIME_VERSION,
    branches,
    completed: branches.length,
    total: suites.length,
    status,
    durationMs: Number((performance.now() - started).toFixed(3)),
  };
}
