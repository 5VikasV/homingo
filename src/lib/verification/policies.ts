import type { ScenarioId } from "../types";
import type { PolicyId, PolicySpec } from "./types";
import { policySource as source } from "../../../public/replay-runtime.mjs";

export function policyFor(scenario: ScenarioId, id: PolicyId): PolicySpec {
  const structured = id === "strengthened" || id === "uncached";
  const fullIdentity = id === "candidate" || structured;
  const paymentFields = fullIdentity
    ? ["tenant", "orderId"]
    : ["tenant", "orderId", "attempt"];
  const cacheFields = fullIdentity
    ? ["tenant", "currency", "productId", "version"]
    : ["productId"];
  const labels: Record<PolicyId, string> = {
    broken: "Current policy",
    control: scenario === "payments" ? "Longer timeout" : "Clear the cache",
    candidate: "Stable identity",
    strengthened: "Structured identity",
    uncached: "Bypass the cache",
  };
  const descriptions: Record<PolicyId, string> = {
    broken:
      scenario === "payments"
        ? "A retry gets a new operation key."
        : "Prices share a product-only cache key.",
    control:
      scenario === "payments"
        ? "Wait longer before retrying the same unstable operation."
        : "Empty the old cache while keeping its original identity rule.",
    candidate:
      "Preserve the complete operation identity using a separator-joined key.",
    strengthened: "Encode each identity field as a distinct structured value.",
    uncached: "Read every price directly from the authoritative catalog.",
  };
  return {
    id,
    scenario,
    label: labels[id],
    description: descriptions[id],
    identityFields: scenario === "payments" ? paymentFields : cacheFields,
    encoding: structured ? "tuple" : "colon",
    maxAttempts: 3,
    timeoutMs: id === "control" ? 500 : 100,
    namespace: id === "broken" ? "v1" : "v2",
    cacheEnabled: id !== "uncached",
  };
}

export function policySource(policy: PolicySpec): string {
  return source(policy);
}
