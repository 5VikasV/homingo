import type { ScenarioId } from "../types";
import type {
  CampaignResult,
  ExplorationResult,
  FailureWitness,
  ReplayResult,
} from "../verification/types";

export const CONNECTED_STEPS = [
  "reproduce",
  "research",
  "challenge",
  "reduce",
  "verify",
  "complete",
] as const;
export type ConnectedStep = (typeof CONNECTED_STEPS)[number];
export type ConnectedStage = "queued" | ConnectedStep;
export type ConnectedStatus =
  "queued" | "running" | "completed" | "failed" | "cancelled";

export interface InvestigationEvent {
  id: string;
  at: string;
  stage: ConnectedStage;
  status: "started" | "completed" | "failed" | "cancelled";
  label: string;
  detail: string;
}

export interface ResearchSource {
  url: string;
  title: string;
  retrievedAt: string;
}

export interface InvestigationResearch {
  provider: "Olostep";
  answerId: string;
  query: string;
  hypothesis: string;
  recommendation: string;
  caveat: string;
  sources: ResearchSource[];
  retrievedAt: string;
  cachedFrom?: string;
  kind: "external-context";
}

/** All execution data refers to the declared reference workload, not external customer systems. */
export interface ConnectedInvestigation {
  version: 1;
  id: string;
  scenario: ScenarioId;
  seed: number;
  stage: ConnectedStage;
  status: ConnectedStatus;
  createdAt: string;
  updatedAt: string;
  events: InvestigationEvent[];
  runtimeVersion: string;
  orchestration?: "n8n-cloud" | "server-canary";
  /** New cloud investigations are private to an authenticated account. Legacy published receipts remain immutable. */
  ownerId?: string;
  accessReservationId?: string;
  research?: InvestigationResearch;
  incident?: ReplayResult;
  candidate?: ReplayResult;
  candidateCampaign?: CampaignResult;
  witness?: FailureWitness;
  verification?: ReplayResult;
  strengthenedCampaign?: CampaignResult;
  /** New investigations add bounded generated exploration beside the fixed baseline. */
  explorationVersion?: 1;
  candidateExploration?: ExplorationResult;
  strengthenedExploration?: ExplorationResult;
  error?: string;
  /** Response-only validation of the immutable saved proof, never persisted. */
  proofValidation?: {
    status: "verified" | "invalid" | "unsupported";
    runtimeVersion: string;
    current: boolean;
    detail: string;
  };
}

export interface ConnectedReadiness {
  configured: boolean;
  enabled: boolean;
  ready: boolean;
  reason: string;
  providers: { n8n: boolean; olostep: boolean };
}

export interface InvestigationResponse {
  investigation: ConnectedInvestigation;
  canCancel?: boolean;
}

export interface CreateInvestigationResponse extends InvestigationResponse {
  id: string;
  reused: boolean;
}

export interface InvestigationErrorResponse {
  error: string;
  code: string;
}
