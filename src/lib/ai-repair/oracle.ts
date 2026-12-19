import {
  evaluateFixture as evaluate,
  ORACLE_VERSION,
} from "../../../public/ai-repair-oracle-v2.mjs";
import type {
  ContractId,
  FixtureExecution,
  RawFixtureExecution,
  RepairFixture,
} from "./types";
export { ORACLE_VERSION };
export function checkExecution(
  contractId: ContractId,
  fixture: RepairFixture,
  raw: RawFixtureExecution,
  allRaw: RawFixtureExecution[] = [],
): FixtureExecution {
  return evaluate(contractId, fixture, raw, allRaw) as FixtureExecution;
}
