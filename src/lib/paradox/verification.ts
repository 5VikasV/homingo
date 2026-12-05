import { RUNTIME_VERSION } from "../../../public/replay-runtime.mjs";
import { evaluateWorkload, sha256 } from "../verification/evaluate";
import { policySource } from "../verification/policies";
import { summarizeResult } from "../verification/campaign-core";
import { checkCommerce, executeCommerce, summarizeCommerce } from "./commerce";
import { BASE_CONDITIONS } from "./conditions";
import { verifyCheckoutObservations } from "./oracle";
import type { WorkloadSuite } from "../verification/types";
import type {
  ParadoxExecution,
  ParadoxExecutionDetail,
  ParadoxPolicy,
} from "./types";

export async function paradoxPolicyHash(
  policy: ParadoxPolicy,
): Promise<string> {
  return sha256(
    JSON.stringify({
      checkout: policySource(policy.checkout),
      services: {
        atomicInventory: policy.services.atomicInventory,
        deduplicateFulfillment: policy.services.deduplicateFulfillment,
        idempotentAccounting: policy.services.idempotentAccounting,
        refundOnce: policy.services.refundOnce,
      },
    }),
  );
}
export async function executeParadox(
  suite: WorkloadSuite,
  policy: ParadoxPolicy,
  conditions = BASE_CONDITIONS,
): Promise<ParadoxExecutionDetail> {
  const checkout = await evaluateWorkload(
    suite,
    policy.checkout,
    RUNTIME_VERSION,
  );
  const commerce = executeCommerce(suite, checkout, policy.services);
  const business = checkCommerce(commerce);
  const upstream = verifyCheckoutObservations(suite, checkout);
  const violations = [...business, ...upstream];
  const sourceHash = await paradoxPolicyHash(policy);
  const suiteHash = await sha256(JSON.stringify(suite));
  return {
    id: `${suite.id}-${policy.id}-${sourceHash.slice(0, 10)}-${suiteHash}`,
    scenario: suite.scenario,
    conditions: { ...conditions },
    suite,
    policyId: policy.id,
    sourceHash,
    checkoutHash: checkout.sourceHash,
    runtimeVersion: RUNTIME_VERSION,
    checkout,
    commerce: {
      ...commerce,
      violations: business,
      passed: business.length === 0 && commerce.complete,
    },
    passed: commerce.complete && violations.length === 0,
    violations,
  };
}
export function summarizeParadox(
  execution: ParadoxExecutionDetail,
): ParadoxExecution {
  return {
    ...execution,
    checkout: summarizeResult(execution.checkout),
    commerce: summarizeCommerce(execution.commerce),
  };
}
export function executionById(
  report: { executions: ParadoxExecution[] },
  id?: string,
): ParadoxExecution | undefined {
  return id
    ? report.executions.find((execution) => execution.id === id)
    : undefined;
}
