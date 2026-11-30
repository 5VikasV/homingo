export const LIMITS = {
  daily: 8,
  concurrency: 1,
  calls: 6,
  tokens: 16_000,
  revisions: 2,
  sandboxMs: 8 * 60_000,
} as const;
export const MODEL = "openai/gpt-oss-120b";

export function publicOrigin() {
  const value =
    process.env.APP_URL ||
    (process.env.VERCEL_PROJECT_PRODUCTION_URL
      ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
      : "");
  try {
    const url = new URL(value);
    return url.protocol === "https:" ? url.origin : "";
  } catch {
    return "";
  }
}

export function readiness() {
  const sandbox = Boolean(
    process.env.VERCEL_OIDC_TOKEN ||
    (process.env.VERCEL_TOKEN &&
      process.env.VERCEL_TEAM_ID &&
      process.env.VERCEL_PROJECT_ID),
  );
  const checks = [
    {
      name: "Model",
      ready: Boolean(process.env.GROQ_API_KEY),
      detail: "Free Groq API credential",
    },
    {
      name: "Database",
      ready: Boolean(process.env.DATABASE_URL),
      detail: "Neon Postgres connection",
    },
    {
      name: "Execution",
      ready: sandbox,
      detail: "Vercel Sandbox authentication",
    },
    {
      name: "Public origin",
      ready: Boolean(publicOrigin()),
      detail: "HTTPS origin for the isolated service",
    },
    {
      name: "Live smoke test",
      ready: process.env.NIGHTSHIFT_LIVE_SMOKE_PASSED === "true",
      detail: "Verified live infrastructure",
    },
    {
      name: "Live enabled",
      ready: process.env.NIGHTSHIFT_LIVE_ENABLED === "true",
      detail: "Explicit live-mode opt-in",
    },
  ];
  const live = checks.every((check) => check.ready);
  return {
    live,
    mode: live ? "live" : "guided",
    checks,
    limits: LIMITS,
    model: MODEL,
  };
}

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public code = "REQUEST_FAILED",
  ) {
    super(message);
  }
}

export function requireLive() {
  if (!readiness().live)
    throw new ApiError(
      503,
      "Live AI repair is not connected yet. The executable guided lab is available.",
      "LIVE_UNAVAILABLE",
    );
}
