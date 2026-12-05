import type { Check, Evidence, ScenarioId, Transaction } from "../types";

export type PolicyId =
  "broken" | "control" | "candidate" | "strengthened" | "uncached";
export interface PolicySpec {
  id: PolicyId;
  scenario: ScenarioId;
  label: string;
  description: string;
  identityFields: string[];
  encoding: "colon" | "tuple";
  maxAttempts: number;
  timeoutMs: number;
  namespace: string;
  cacheEnabled: boolean;
  executionPolicy?: {
    deduplicateEvents: boolean;
    monotonicVersions: boolean;
  };
}
export interface ReplayRequest {
  id: string;
  tenant: string;
  currency: string;
  orderId?: string;
  amount?: number;
  productId?: string;
  version?: number;
  concurrentGroup?: string;
  replay?: boolean;
}
export interface CatalogRecord {
  tenant: string;
  currency: string;
  productId: string;
  version: number;
  amount: number;
}
export interface ExecutionConfiguration {
  version: 1;
  schedulerSeed: number;
  arrivals: { requestId: string; atMs: number }[];
  network: {
    requestId: string;
    attempt: number;
    delayMs: number;
    dropAck: boolean;
  }[];
  webhooks: {
    id: string;
    requestId: string;
    atMs: number;
    sequence: number;
    status: "authorized" | "settled";
    duplicateOf?: string;
  }[];
  maxEvents: number;
}
export interface ExecutionState {
  ledger: {
    id: string;
    tenant: string;
    orderId: string;
    amount: number;
    currency: string;
    key: string;
  }[];
  cache: { key: string; record: CatalogRecord }[];
  catalog: CatalogRecord[];
  orders: {
    id: string;
    tenant: string;
    orderId?: string;
    status: string;
    version: number;
    fulfillments: number;
    chargeId?: string;
  }[];
}
export interface ExecutionEvent {
  id: string;
  index: number;
  atMs: number;
  kind: string;
  label: string;
  requestId?: string;
  operationId?: string;
  attempt?: number;
  request?: ReplayRequest;
  response?: { status: number; body: Record<string, unknown> };
  state: ExecutionState;
  violatedInvariantIds: string[];
}
export interface ExecutionTrace {
  version: 1;
  runtimeVersion: string;
  events: ExecutionEvent[];
  firstViolationEventId?: string;
  complete: boolean;
}
export interface WorkloadSuite {
  id: string;
  scenario: ScenarioId;
  seed: number;
  family: string;
  label: string;
  conditions: string[];
  requests: ReplayRequest[];
  initial: {
    catalog: CatalogRecord[];
    warmCache: { key: string; record: CatalogRecord }[];
  };
  faults: Record<string, { lostAcks: number; slowAckMs: number }>;
  execution?: ExecutionConfiguration;
}
export interface ReplayResult {
  scenario: ScenarioId;
  seed: number;
  suiteId: string;
  policyId: PolicyId;
  sourceHash: string;
  passed: boolean;
  checks: Check[];
  transactions: Transaction[];
  evidence: Evidence[];
  caseCount: number;
  requestCount: number;
  successRate: number;
  p95Ms: number;
  duplicateCharges: number;
  incorrectPrices: number;
  completedOrders: number;
  totalCharges: number;
  durationMs: number;
  clock: "modeled";
  trace?: ExecutionTrace;
}
export type EvaluationSummary = Omit<
  ReplayResult,
  "transactions" | "evidence" | "trace"
>;
export interface ExecutionBranch {
  id: string;
  parentId?: string;
  branchPoint: string;
  depth: number;
  suite: WorkloadSuite;
  result: EvaluationSummary;
}
export interface ExplorationResult {
  id: string;
  scenario: ScenarioId;
  seed: number;
  policyId: PolicyId;
  sourceHash: string;
  runtimeVersion: string;
  branches: ExecutionBranch[];
  completed: number;
  total: number;
  status: "complete" | "cancelled" | "budget-exceeded";
  durationMs: number;
}
export interface ExplorationOptions {
  branchCount?: number;
  signal?: AbortSignal;
  onProgress?: (
    branch: ExecutionBranch,
    completed: number,
    total: number,
  ) => void;
  maxMs?: number;
}
export interface StressCell {
  id: string;
  row: number;
  column: number;
  family: string;
  label: string;
  suite: WorkloadSuite;
  result: EvaluationSummary;
}
export interface CampaignResult {
  id: string;
  scenario: ScenarioId;
  seed: number;
  policyId: PolicyId;
  sourceHash: string;
  cells: StressCell[];
  completed: number;
  total: number;
  status: "complete" | "cancelled" | "budget-exceeded";
  durationMs: number;
}
export interface FailureWitness {
  id: string;
  scenario: ScenarioId;
  seed: number;
  suite: WorkloadSuite;
  invariantId: string;
  invariantLabel: string;
  originalCount: number;
  reducedCount: number;
  evaluations: number;
  minimal: boolean;
  policy: PolicySpec;
  repairPolicy: PolicySpec;
  before: ReplayResult;
  after: ReplayResult;
  runtimeVersion: string;
}
export interface CampaignOptions {
  runtimeVersion?: string;
  signal?: AbortSignal;
  onProgress?: (cell: StressCell, completed: number, total: number) => void;
  maxMs?: number;
}
export interface ReductionOptions {
  runtimeVersion?: string;
  signal?: AbortSignal;
  maxEvaluations?: number;
}
export interface RegressionArtifact {
  filename: string;
  content: string;
  mime: string;
}
