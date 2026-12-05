import {
  executeCommerce as execute,
  checkCommerce as check,
  COMMERCE_VERSION,
} from "../../../public/paradox-commerce.mjs";
import type { ReplayResult, WorkloadSuite } from "../verification/types";
import type {
  BusinessViolation,
  CommerceRun,
  CommerceSummary,
  ServicePolicy,
} from "./commerce-types";

export { COMMERCE_VERSION };
export function executeCommerce(
  suite: WorkloadSuite & { commerceInitialStock?: number },
  replay: ReplayResult,
  policy: ServicePolicy,
): CommerceRun {
  return execute(suite, replay, policy) as CommerceRun;
}
export function checkCommerce(run: CommerceRun): BusinessViolation[] {
  return check(run) as BusinessViolation[];
}
export function summarizeCommerce(run: CommerceRun): CommerceSummary {
  const {
    modelVersion,
    scope,
    passed,
    complete,
    violations,
    impact,
    services,
    edges,
    recordCount,
    transactionCount,
  } = run;
  return {
    modelVersion,
    scope,
    passed,
    complete,
    violations,
    impact,
    services,
    edges,
    recordCount,
    transactionCount,
  };
}
