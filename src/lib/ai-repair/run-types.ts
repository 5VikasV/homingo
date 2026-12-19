import type {
  BusinessCheck,
  ContractId,
  RepairExample,
  RepairFixture,
  SourceExecution,
} from "./types";

export type AiRepairStatus =
  "queued" | "running" | "verified" | "rejected" | "failed" | "cancelled";
export interface AiRepairEvent {
  id: string;
  at: string;
  kind: string;
  title: string;
  detail: string;
}
export interface AiModelAttempt {
  id: string;
  at: string;
  provider: "OpenAI";
  model: string;
  responseId?: string;
  providerStatus?: string;
  reasoningEffort?: "none" | "low" | "medium";
  inputTokens: number;
  outputTokens: number;
  reservedMicros: number;
  chargedMicros: number;
  status: "reserved" | "completed" | "failed";
  toolActions: { name: string; arguments: Record<string, unknown> }[];
}
export interface AiRepairVerification {
  passed: boolean;
  testsPassed: number;
  testsFailed: number;
  testsTotal: number;
  complete: boolean;
  checks: BusinessCheck[];
  sourceHash: string;
  installedSourceHash: string;
  fixtureHash: string;
  sandboxId?: string;
  provider: string;
  durationMs: number;
  execution: SourceExecution;
}
export interface AiRepairCandidate {
  id: string;
  source: string;
  sourceHash: string;
  rationale: string;
  evidenceIds: string[];
  createdAt: string;
  verification?: AiRepairVerification;
  certification?: AiRepairVerification;
}
export interface AiRepairRun {
  version: 1;
  id: string;
  contractId: ContractId;
  status: AiRepairStatus;
  currentStage: string;
  createdAt: string;
  updatedAt: string;
  description: string;
  originalSource: string;
  examples: RepairExample[];
  relations: string[];
  events: AiRepairEvent[];
  candidates: AiRepairCandidate[];
  modelAttempts: AiModelAttempt[];
  baseline?: AiRepairVerification;
  finalVerification?: AiRepairVerification;
  certification?: {
    candidateHash: string;
    fixtureHash: string;
    committedAt: string;
    fixtures?: RepairFixture[];
  };
  experiments: {
    id: string;
    reason: string;
    fixtures: RepairFixture[];
    verification: AiRepairVerification;
  }[];
  error?: string;
  scope: string;
  verificationScope?:
    "declared-examples" | "held-out-examples" | "generated-business-fixtures";
  providerEvidence: "none" | "observed";
  usage: { spentMicros: number; remainingMicros: number; attempts: number };
}
export interface AiRepairReadiness {
  publishedProofUrl?: string;
  configured: boolean;
  enabled: boolean;
  ready: boolean;
  authConfigured: boolean;
  reason: string;
  checks: { name: string; ready: boolean; detail: string }[];
  limits: {
    modelAttempts: number;
    revisions: number;
    perRunUsd: number;
    totalUsd: number;
    sourceBytes: number;
  };
  model: string;
  lastVerifiedAt?: string;
}
export interface AiRepairInput {
  contractId: ContractId;
  source: string;
  examples?: RepairExample[];
  validationExamples?: RepairExample[];
  relations?: string[];
  description?: string;
}
