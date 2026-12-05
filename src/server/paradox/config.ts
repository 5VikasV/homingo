import { connectedConfig, equalSecret } from "../connected/config";
import type { SandboxReadiness } from "@/lib/paradox/isolation-types";

export const ISOLATION_LIMITS = {
  daily: 2,
  concurrency: 1,
  timeoutMs: 60_000,
} as const;
export const ISOLATION_LEASE_MS = 180_000;

export interface IsolationConfig {
  enabled: boolean;
  n8nOrigin: string;
  apiKey: string;
  tableId: string;
  appOrigin: string;
  internalSecret: string;
  oidc: boolean;
  token?: string;
  teamId?: string;
  projectId?: string;
}

export class IsolationError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "IsolationError";
  }
}

export function isolationConfig(
  env: Record<string, string | undefined> = process.env,
): IsolationConfig {
  const connected = connectedConfig(env);
  return {
    enabled: env.NIGHTSHIFT_PARADOX_SANDBOX_ENABLED === "true",
    n8nOrigin: connected.n8nOrigin,
    apiKey: connected.apiKey,
    tableId: /^[A-Za-z0-9_-]{1,128}$/.test(env.N8N_PARADOX_TABLE_ID || "")
      ? env.N8N_PARADOX_TABLE_ID!
      : "",
    appOrigin: connected.appOrigin,
    internalSecret: connected.webhookSecret,
    oidc: Boolean(env.VERCEL_OIDC_TOKEN?.trim()),
    token: env.VERCEL_TOKEN?.trim() || undefined,
    teamId: env.VERCEL_TEAM_ID?.trim() || undefined,
    projectId: env.VERCEL_PROJECT_ID?.trim() || undefined,
  };
}

export function isolationReadiness(config: IsolationConfig): SandboxReadiness {
  const storage = Boolean(config.n8nOrigin && config.apiKey && config.tableId);
  const identity =
    config.oidc || Boolean(config.token && config.teamId && config.projectId);
  const configured = storage && identity && Boolean(config.appOrigin);
  return {
    provider: "Vercel Sandbox",
    ready: configured && config.enabled,
    enabled: config.enabled,
    configured,
    reason: !storage
      ? "Isolated verification storage is not configured yet."
      : !identity
        ? "Server-side Sandbox authentication is not configured yet."
        : !config.appOrigin
          ? "The application origin is not configured yet."
          : !config.enabled
            ? "Isolated verification is not enabled yet."
            : "Isolated verification is available. Each result records an actual Sandbox execution.",
    limits: ISOLATION_LIMITS,
  };
}

export function authorizeIsolation(
  request: Request,
  config: IsolationConfig,
): void {
  const internal = equalSecret(
    request.headers.get("x-nightshift-secret"),
    config.internalSecret,
  );
  if (!internal) {
    const supplied = request.headers.get("origin");
    if (
      !supplied ||
      ![new URL(request.url).origin, config.appOrigin].includes(supplied)
    )
      throw new IsolationError(
        403,
        "ORIGIN_REJECTED",
        "Start isolated verification from the NIGHTSHIFT website.",
      );
  }
  const readiness = isolationReadiness(config);
  if (!readiness.configured || (!internal && !readiness.enabled))
    throw new IsolationError(503, "ISOLATION_NOT_READY", readiness.reason);
}

export function sandboxCredentials(config: IsolationConfig) {
  return config.token && config.teamId && config.projectId
    ? {
        token: config.token,
        teamId: config.teamId,
        projectId: config.projectId,
      }
    : {};
}
