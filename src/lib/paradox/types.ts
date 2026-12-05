import type { ScenarioId } from "../types";
import type {
  EvaluationSummary,
  PolicySpec,
  ReplayResult,
  WorkloadSuite,
} from "../verification/types";
import type {
  BusinessViolation,
  CommerceRun,
  CommerceSummary,
  ServicePolicy,
} from "./commerce-types";

export type ConditionKey =
  | "latencyMs"
  | "ackLosses"
  | "concurrency"
  | "duplicateWebhooks"
  | "outOfOrder"
  | "identityCollision";
export interface ParadoxWorkloadSuite extends WorkloadSuite {
  commerceInitialStock: number;
}
export interface ConditionValues {
  latencyMs: number;
  ackLosses: number;
  concurrency: number;
  duplicateWebhooks: number;
  outOfOrder: boolean;
  identityCollision: boolean;
}
export interface ConditionChange {
  condition: ConditionKey;
  label: string;
  before: number | boolean;
  after: number | boolean;
}
export type ParadoxPolicyId = "original" | "initial" | "stronger";
export interface ParadoxPolicy {
  id: ParadoxPolicyId;
  label: string;
  checkout: PolicySpec;
  services: ServicePolicy;
  provenance: "existing-policy" | "bounded-policy-search";
}
export interface ParadoxExecution {
  id: string;
  scenario: ScenarioId;
  conditions: ConditionValues;
  suite: WorkloadSuite;
  policyId: ParadoxPolicyId;
  sourceHash: string;
  checkoutHash: string;
  runtimeVersion: string;
  checkout: EvaluationSummary;
  commerce: CommerceSummary;
  passed: boolean;
  violations: BusinessViolation[];
}
export interface ParadoxExecutionDetail extends Omit<
  ParadoxExecution,
  "checkout" | "commerce"
> {
  checkout: ReplayResult;
  commerce: CommerceRun;
}
export interface ParadoxExperiment {
  id: string;
  label: string;
  fromExecutionId: string;
  executionId: string;
  changes: ConditionChange[];
  assessment:
    "failure-created" | "target-prevented" | "failure-persists" | "no-failure";
  targetInvariant?: string;
}
export interface BreakingPoint {
  executionId: string;
  targetInvariant: string;
  label: string;
  changes: ConditionChange[];
  minimalityScope: string;
  checkedSubsets: number;
}
export interface ParadoxWitness {
  id: string;
  suite: WorkloadSuite;
  conditions: ConditionValues;
  targetInvariant: string;
  originalRequestCount: number;
  retainedRequestCount: number;
  evaluations: number;
  minimalWithinBudget: boolean;
  beforeExecutionId: string;
  afterExecutionId: string;
  scope: string;
}
export interface MetamorphicCheck {
  id: string;
  relationId: "request-order" | "retry-idempotency" | "customer-renaming";
  label: string;
  policyId: ParadoxPolicyId;
  sourceExecutionId: string;
  followupExecutionId: string;
  expected: string;
  observed: string;
  passed: boolean;
}
export interface PolicyVerification {
  policyId: ParadoxPolicyId;
  trainingExecutionIds: string[];
  withheldExecutionIds: string[];
  trainingPassed: number;
  trainingTotal: number;
  withheldPassed: number;
  withheldTotal: number;
  verdict:
    | "overfitting-detected"
    | "survived-withheld-checks"
    | "fails-public-checks"
    | "incomplete";
  regressionExecutionIds: string[];
}
export interface PatchSearchTrial {
  id: string;
  label: string;
  checkout: PolicySpec;
  services: ServicePolicy;
  passed: number;
  total: number;
  accepted: boolean;
  sourceHash: string;
}
export interface SurvivalLandscape {
  rowLabel: string;
  columnLabel: string;
  rows: { label: string; value: number }[];
  columns: { label: string; value: number | boolean }[];
  cells: {
    row: number;
    column: number;
    initialExecutionId: string;
    strongerExecutionId: string;
  }[];
}
export interface ParadoxReport {
  version: 1;
  id: string;
  scenario: ScenarioId;
  seed: number;
  runtimeVersion: string;
  modelVersion: string;
  oracleVersion: string;
  configHash: string;
  status: "complete" | "cancelled" | "budget-exceeded";
  scope: string;
  policies: ParadoxPolicy[];
  executions: ParadoxExecution[];
  baselineExecutionId: string;
  experiments: ParadoxExperiment[];
  counterfactuals: ParadoxExperiment[];
  breakingPoint?: BreakingPoint;
  witness?: ParadoxWitness;
  arena: PolicyVerification[];
  repairSearch: {
    selectionScope: string;
    selectedTrialId?: string;
    trials: PatchSearchTrial[];
  };
  metamorphic: MetamorphicCheck[];
  landscape: SurvivalLandscape;
  completed: number;
  durationMs: number;
}
export type ParadoxStage =
  | "baseline"
  | "counterfactuals"
  | "repair-search"
  | "withheld"
  | "metamorphic"
  | "landscape"
  | "isolation";
export interface ParadoxProgress {
  stage: ParadoxStage;
  completed: number;
  message: string;
  execution?: ParadoxExecution;
}
export interface ParadoxOptions {
  signal?: AbortSignal;
  maxMs?: number;
  onProgress?: (progress: ParadoxProgress) => void;
}
