import {
  ORACLE_VERSION,
  verifyCheckoutObservations as verify,
} from "../../../public/paradox-oracle.mjs";
import type { ReplayResult, WorkloadSuite } from "../verification/types";
import type { BusinessViolation } from "./commerce-types";

export { ORACLE_VERSION };
export function verifyCheckoutObservations(
  suite: WorkloadSuite,
  replay: ReplayResult,
): BusinessViolation[] {
  return verify(suite, replay) as BusinessViolation[];
}
