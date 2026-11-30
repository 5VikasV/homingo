export type ScenarioId = "payments" | "cache";
export type Variant = "healthy" | "broken" | "control" | "repaired";
export type RunPhase =
  | "healthy"
  | "detected"
  | "investigating"
  | "testing"
  | "verified"
  | "escalated"
  | "expired";
export type RunMode = "guided" | "live";

export interface Scenario {
  id: ScenarioId;
  title: string;
  subtitle: string;
  description: string;
  service: string;
  fault: string;
  repair: string;
  control: string;
  controlExplanation: string;
  file: string;
}
export interface Check {
  id: string;
  label: string;
  passed: boolean;
  detail: string;
}
export interface Transaction {
  id: string;
  tenant: string;
  currency?: string;
  amount: number;
  expectedAmount: number;
  charges: number;
  status: "fulfilled" | "failed" | "incorrect";
  latencyMs: number;
}
export interface Evidence {
  id: string;
  service: string;
  level: "info" | "warn" | "error";
  message: string;
  traceId: string;
  elapsedMs: number;
}
export interface ExperimentResult {
  variant: Variant;
  scenario: ScenarioId;
  seed: number;
  sourceHash: string;
  caseCount: number;
  requestCount: number;
  successRate: number;
  p95Ms: number;
  duplicateCharges: number;
  incorrectPrices: number;
  completedOrders: number;
  totalCharges: number;
  checks: Check[];
  transactions: Transaction[];
  evidence: Evidence[];
  durationMs: number;
  clock: "modeled" | "wall";
  passed: boolean;
}
export interface SourcePair {
  before: string;
  control: string;
  after: string;
}
export interface RunEvent {
  id: string;
  at: string;
  phase: RunPhase;
  title: string;
  detail: string;
  evidenceIds?: string[];
}
export interface Candidate {
  id: string;
  source: string;
  sourceHash: string;
  rationale: string;
  evidenceIds: string[];
  result?: ExperimentResult;
}
export interface IncidentRun {
  id: string;
  scenario: ScenarioId;
  seed: number;
  mode: RunMode;
  phase: RunPhase;
  startedAt: string;
  updatedAt: string;
  events: RunEvent[];
  baseline?: ExperimentResult;
  control?: ExperimentResult;
  candidate?: Candidate;
  verification?: ExperimentResult;
  challenges: ExperimentResult[];
  source: SourcePair;
  tokenUsage: number;
  model?: string;
  error?: string;
}
