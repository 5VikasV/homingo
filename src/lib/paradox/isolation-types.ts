import type { ScenarioId } from "../types";

export interface SandboxVerification {
  provider: "Vercel Sandbox";
  status: "passed" | "failed";
  scenario: ScenarioId;
  seed: number;
  modelVersion: string;
  oracleVersion: string;
  runtimeVersion: string;
  configurationHash: string;
  sourceHashes: Record<string, string>;
  completedAt: string;
  sandboxId: string;
  exitCode: number;
  complete: boolean;
  testsPassed: number;
  testsFailed: number;
  stdout: string;
  scope: "isolated-reference-execution";
}

export interface SandboxReadiness {
  provider: "Vercel Sandbox";
  ready: boolean;
  enabled: boolean;
  configured: boolean;
  reason: string;
  limits: { daily: number; concurrency: number; timeoutMs: number };
  quota?: { remaining: number; active: boolean };
}

export interface SandboxVerificationResponse {
  verification: SandboxVerification;
  reused: boolean;
}

export interface RepairPassportArtifact {
  filename: string;
  bytes: Uint8Array<ArrayBuffer>;
  mime: "application/zip";
}
