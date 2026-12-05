import type { WorkloadSuite } from "../verification/types";
import type { ParadoxExecutionDetail, MetamorphicCheck } from "./types";
import { projectMetamorphicEffects } from "../../../public/paradox-oracle.mjs";

export const METAMORPHIC_RELATIONS = [
  {
    id: "request-order",
    label: "Cart and request order preserve the total",
    expected:
      "Reordering the same logical items preserves each currency's total and unique payment count.",
  },
  {
    id: "retry-idempotency",
    label: "A retry has one financial effect",
    expected:
      "Another delivery of the same logical operation preserves unique charges and fulfilled order totals.",
  },
  {
    id: "customer-renaming",
    label: "Customer identity is independent of separators",
    expected:
      "An injective renaming of identity components preserves financial amounts and customer isolation.",
  },
] as const;

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}
export function transformMetamorphic(
  suite: WorkloadSuite,
  relation: MetamorphicCheck["relationId"],
): WorkloadSuite {
  const next = clone(suite);
  next.id += `-metamorphic-${relation}`;
  next.family = "Metamorphic follow-up";
  next.label = METAMORPHIC_RELATIONS.find((row) => row.id === relation)!.label;
  const execution = next.execution!;
  if (relation === "request-order") {
    next.requests.reverse();
    const arrivals = new Map(
      execution.arrivals.map((row) => [row.requestId, row.atMs]),
    );
    const times = [...arrivals.values()].sort((a, b) => a - b);
    const shifts = new Map<string, number>();
    next.requests.forEach((request, index) =>
      shifts.set(request.id, times[index] - (arrivals.get(request.id) ?? 0)),
    );
    execution.arrivals = next.requests.map((request, index) => ({
      requestId: request.id,
      atMs: times[index],
    }));
    execution.webhooks = execution.webhooks.map((event) => ({
      ...event,
      atMs: event.atMs + (shifts.get(event.requestId) ?? 0),
    }));
  } else if (relation === "retry-idempotency") {
    const request = next.requests[0];
    const id = `${request.id}-metamorphic-retry`;
    next.requests.push({ ...request, id, replay: true });
    execution.arrivals.push({ requestId: id, atMs: 120 });
    execution.network.push(
      ...execution.network
        .filter((row) => row.requestId === request.id)
        .map((row) => ({ ...row, requestId: id })),
    );
  } else {
    const originals = [
      ...new Map(next.requests.map((row) => [row.tenant, { ...row }])).values(),
    ];
    const mapping = new Map(
      originals.map((row, index) => [
        row.tenant,
        index === 0
          ? `renamed:${suite.seed}`
          : index === 1
            ? "renamed"
            : `renamed-${index}`,
      ]),
    );
    for (const request of next.requests) {
      const previousTenant = request.tenant;
      request.tenant = mapping.get(previousTenant)!;
      const index = originals.findIndex((row) => row.tenant === previousTenant);
      if (next.scenario === "payments" && index < 2)
        request.orderId = index === 0 ? "checkout" : `${suite.seed}:checkout`;
      if (next.scenario === "cache" && index < 2) {
        request.tenant = index === 0 ? "renamed:USD" : "renamed";
        request.productId =
          index === 0 ? `product-${suite.seed}` : `USD:product-${suite.seed}`;
      }
    }
    next.initial.catalog = next.initial.catalog.map((record) => {
      const index = originals.findIndex((row) => row.tenant === record.tenant);
      return {
        ...record,
        tenant:
          next.scenario === "cache" && index < 2
            ? index === 0
              ? "renamed:USD"
              : "renamed"
            : mapping.get(record.tenant)!,
        ...(next.scenario === "cache" && index < 2
          ? {
              productId:
                index === 0
                  ? `product-${suite.seed}`
                  : `USD:product-${suite.seed}`,
            }
          : {}),
      };
    });
  }
  return next;
}

// Independent relation oracle compares observed records, not the evaluator's
// policy name or its existing `passed` flag. Currency totals never mix.
export function metamorphicProjection(run: ParadoxExecutionDetail): string {
  return projectMetamorphicEffects(run.commerce);
}
export function compareMetamorphic(
  source: ParadoxExecutionDetail,
  followup: ParadoxExecutionDetail,
): { passed: boolean; observed: string } {
  const first = metamorphicProjection(source),
    second = metamorphicProjection(followup);
  return {
    passed:
      first === second &&
      source.violations.length === 0 &&
      followup.violations.length === 0,
    observed:
      first === second
        ? `Currency-level effects are unchanged; source has ${source.violations.length} violations and follow-up has ${followup.violations.length}.`
        : `Observed currency-level financial effects differ. Source: ${first}; follow-up: ${second}.`,
  };
}
