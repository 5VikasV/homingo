export type JsonValue =
  null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue };
export type JsonObject = { [key: string]: JsonValue };
export const CONTRACT_IDS = [
  "payments",
  "cache",
  "webhooks",
  "inventory",
  "refunds",
  "accounting",
  "custom-json",
] as const;
export type ContractId = (typeof CONTRACT_IDS)[number];
export interface RepairExample {
  input: JsonValue;
  expected?: JsonValue;
}
export interface FixtureRelation {
  kind: "equal" | "retry-idempotency" | "order-independent";
  sourceFixtureId: string;
}
export interface RepairFixture extends RepairExample {
  id: string;
  seed?: number;
  provenance?: "training" | "generated" | "withheld" | "custom";
  relation?: FixtureRelation;
}
export interface TargetContract {
  id: ContractId;
  label: string;
  description: string;
  source: string;
  examples: RepairExample[];
  invariants: string[];
  api: string[];
  scope: string;
}
export interface ExecutionTraceEntry {
  index: number;
  kind: string;
  eventId?: string;
  detail: JsonValue;
}
export interface RawFixtureExecution {
  fixtureId: string;
  outputs: JsonValue[];
  trace: ExecutionTraceEntry[];
  observations: JsonObject;
  durationMs: number;
  error?: string;
}
export interface BusinessCheck {
  id: string;
  label: string;
  passed: boolean;
  detail: string;
}
export interface FixtureExecution extends RawFixtureExecution {
  checks: BusinessCheck[];
  passed: boolean;
}
export interface SourceExecutionReceipt {
  provider: "Vercel Sandbox" | "local-process";
  sandboxId?: string;
  sourceHash: string;
  installedSourceHash: string;
  fixtureHash: string;
  runnerHash: string;
  runtimeVersion: string;
  exitCode: number;
  completed: boolean;
  startedAt: string;
  completedAt: string;
}
export interface SourceExecution {
  sourceHash: string;
  installedSourceHash: string;
  fixtureHash: string;
  executionProvider: SourceExecutionReceipt["provider"];
  results: FixtureExecution[];
  passed: boolean;
  durationMs: number;
  receipt: SourceExecutionReceipt;
}
export interface TrustedRunnerResult {
  installedSourceHash: string;
  results: RawFixtureExecution[];
  exitCode: number;
  sandboxId?: string;
  provider: SourceExecutionReceipt["provider"];
  completed: boolean;
}
export interface SourceRunnerInput {
  source: string;
  sourceHash: string;
  contractId: ContractId;
  fixtures: RepairFixture[];
  fixtureTimeoutMs: number;
  timeoutMs: number;
  signal?: AbortSignal;
}
export type SourceRunner = (
  input: SourceRunnerInput,
) => Promise<TrustedRunnerResult>;
export interface ExecuteSourceInput {
  source: string;
  contractId: ContractId;
  fixtures: RepairFixture[];
  signal?: AbortSignal;
  /** Test-only or explicitly injected runner; production defaults to Vercel Sandbox. */
  runner?: SourceRunner;
  timeoutMs?: number;
  fixtureTimeoutMs?: number;
}
