import type { Scenario, ScenarioId, SourcePair, Variant } from "./types";

export const SCENARIOS: Record<ScenarioId, Scenario> = {
  payments: {
    id: "payments",
    title: "The double-charge incident",
    subtitle: "Green requests. Red ledger.",
    description:
      "Checkout is returning successful responses. Customers are being charged twice. Find the boundary where a retry becomes a second payment.",
    service: "checkout-api",
    fault:
      "The gateway loses an acknowledgement after the provider commits a charge. Checkout changes the idempotency key on retry.",
    repair:
      "Preserve the tenant and order identity across retries. The provider then returns the original charge instead of making another one.",
    control: "Increase the timeout",
    controlExplanation:
      "A longer timeout handles slow acknowledgements, but it cannot recover an acknowledgement the gateway has already lost. A retry still creates a second charge.",
    file: "services/checkout/payment-policy.mjs",
  },
  cache: {
    id: "cache",
    title: "The crossed-wires incident",
    subtitle: "Right product. Wrong customer's price.",
    description:
      "Every catalog request returns HTTP 200. A shared cache is quietly serving one tenant's prices to another. Follow the data, not the status code.",
    service: "catalog-api",
    fault:
      "The cache identifies a price only by product. Tenant, currency, and price version are missing from its key.",
    repair:
      "Scope cache identity to tenant, currency, product, and price version; rotate the namespace so stale entries cannot survive the repair.",
    control: "Clear the cache",
    controlExplanation:
      "Clearing the cache removes old entries, but the next interleaved requests collide again. The key still cannot distinguish tenants or currencies.",
    file: "services/catalog/cache-policy.mjs",
  },
};

export interface Policy {
  maxAttempts: number;
  timeoutMs: number;
  cacheEnabled: boolean;
  namespace: string;
}

export function getPolicy(scenario: ScenarioId, variant: Variant): Policy {
  return {
    maxAttempts: 3,
    timeoutMs: scenario === "payments" && variant === "control" ? 500 : 100,
    cacheEnabled: true,
    namespace:
      variant === "control" || variant === "repaired" || variant === "healthy"
        ? "v2"
        : "v1",
  };
}

function template(scenario: ScenarioId, variant: Variant): string {
  const policy = getPolicy(scenario, variant);
  const correct = variant === "repaired" || variant === "healthy";
  const header = `// ${scenario === "payments" ? "Payment retry identity" : "Catalog cache identity"}\n// This module is the only editable application policy.\n\nexport const policy = {\n  maxAttempts: ${policy.maxAttempts},\n  timeoutMs: ${policy.timeoutMs},\n  cacheEnabled: ${policy.cacheEnabled},\n  namespace: "${policy.namespace}",\n};\n\n`;
  if (scenario === "payments") {
    return (
      header +
      (correct
        ? "export function paymentKey({ tenant, orderId, attempt }) {\n  // An uncertain response is still the same operation.\n  return JSON.stringify([tenant, orderId]);\n}\n"
        : "export function paymentKey({ tenant, orderId, attempt }) {\n  return `${tenant}:${orderId}:${attempt}`;\n}\n")
    );
  }
  return (
    header +
    (correct
      ? "export function cacheKey({ tenant, currency, productId, version }) {\n  return JSON.stringify([tenant, currency, productId, version]);\n}\n"
      : "export function cacheKey({ tenant, currency, productId, version }) {\n  return productId;\n}\n")
  );
}

export function getSource(scenario: ScenarioId, variant: Variant): string {
  return template(scenario, variant);
}

export function getSources(scenario: ScenarioId): SourcePair {
  return {
    before: getSource(scenario, "broken"),
    control: getSource(scenario, "control"),
    after: getSource(scenario, "repaired"),
  };
}
