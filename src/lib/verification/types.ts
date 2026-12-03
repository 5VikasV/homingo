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
}
export type EvaluationSummary = Omit<ReplayResult, "transactions" | "evidence">;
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
  signal?: AbortSignal;
  onProgress?: (cell: StressCell, completed: number, total: number) => void;
  maxMs?: number;
}
export interface ReductionOptions {
  signal?: AbortSignal;
  maxEvaluations?: number;
}
export interface RegressionArtifact {
  filename: string;
  content: string;
  mime: string;
}
