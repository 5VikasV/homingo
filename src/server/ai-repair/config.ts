import { authReadiness } from "../auth";
import type { AiRepairReadiness } from "@/lib/ai-repair/run-types";
export const AI_MODEL = "gpt-5.4-mini-2026-03-17";
export const AI_LIMITS = {
  attempts: 6,
  revisions: 3,
  inputTokens: 16000,
  outputTokens: 3000,
  perRunMicros: 200000,
  totalMicros: 2000000,
  attemptMicros: 30000,
  sourceBytes: 24 * 1024,
  payloadBytes: 64 * 1024,
  runMs: 8 * 60_000,
} as const;
export class AiRepairError extends Error {
  constructor(
    public status: number,
    message: string,
    public code = "AI_REPAIR_FAILED",
  ) {
    super(message);
  }
}
export function aiReadiness(): AiRepairReadiness {
  const auth = authReadiness();
  let workflow = false;
  try {
    const base = new URL(process.env.N8N_BASE_URL || "");
    const hook = new URL(process.env.N8N_AI_WEBHOOK_URL || "");
    workflow =
      base.protocol === "https:" &&
      base.hostname.endsWith(".n8n.cloud") &&
      hook.origin === base.origin &&
      hook.pathname.startsWith("/webhook/") &&
      !base.username &&
      !base.password &&
      !hook.username &&
      !hook.password &&
      !hook.search &&
      !hook.hash &&
      (process.env.N8N_WEBHOOK_SECRET?.length ?? 0) >= 32;
  } catch {
    /* Configuration must be valid before admitting a charged run. */
  }
  const sandbox = Boolean(
    process.env.VERCEL_OIDC_TOKEN ||
    (process.env.VERCEL_TOKEN &&
      process.env.VERCEL_TEAM_ID &&
      process.env.VERCEL_PROJECT_ID),
  );
  const checks = [
    {
      name: "Account sign-in",
      ready: auth.configured,
      detail: "Email/password account, invitation access and Neon storage",
    },
    {
      name: "Model",
      ready: Boolean(process.env.OPENAI_API_KEY),
      detail: "Server-side OpenAI Responses API",
    },
    {
      name: "Execution",
      ready: sandbox,
      detail: "Isolated Vercel Sandbox execution",
    },
    {
      name: "Workflow",
      ready: workflow,
      detail: "Published AI repair workflow",
    },
  ];
  const configured = checks.every((c) => c.ready),
    enabled = process.env.NIGHTSHIFT_AI_REPAIR_ENABLED === "true";
  return {
    configured,
    enabled,
    ready: configured && enabled,
    authConfigured: auth.configured,
    reason: !configured
      ? "Live repair setup is incomplete. Missing connections are listed below."
      : !enabled
        ? "Live repair is awaiting its account-backed validation."
        : "Live repair is available.",
    checks,
    limits: {
      modelAttempts: AI_LIMITS.attempts,
      revisions: AI_LIMITS.revisions,
      perRunUsd: 0.2,
      totalUsd: 2,
      sourceBytes: AI_LIMITS.sourceBytes,
    },
    model: AI_MODEL,
  };
}
export function requireAiConfiguration(allowPrivate = false) {
  const r = aiReadiness();
  if (!r.configured || (!allowPrivate && !r.enabled))
    throw new AiRepairError(503, r.reason, "AI_REPAIR_UNAVAILABLE");
}
