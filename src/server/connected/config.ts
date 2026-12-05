import { createHash, timingSafeEqual } from "node:crypto";
import type { ConnectedReadiness } from "@/lib/connected/types";
import { ConnectedError } from "./errors";

export interface ConnectedConfig {
  n8nOrigin: string;
  apiKey: string;
  tableId: string;
  webhookUrl: string;
  webhookSecret: string;
  olostepKey: string;
  appOrigin: string;
  enabled: boolean;
}

function origin(value: string | undefined, cloud = false): string {
  if (!value) return "";
  try {
    const url = new URL(value);
    if (url.username || url.password || url.protocol !== "https:") return "";
    if (cloud && !/(^|\.)n8n\.cloud$/i.test(url.hostname)) return "";
    return url.origin;
  } catch {
    return "";
  }
}

export function connectedConfig(
  env: Record<string, string | undefined> = process.env,
): ConnectedConfig {
  const n8nOrigin = origin(env.N8N_BASE_URL, true);
  let webhookUrl = "";
  try {
    const webhook = new URL(env.N8N_WEBHOOK_URL || "");
    if (
      webhook.origin === n8nOrigin &&
      webhook.pathname.startsWith("/webhook/") &&
      !webhook.username &&
      !webhook.password &&
      !webhook.search &&
      !webhook.hash
    )
      webhookUrl = webhook.href;
  } catch {
    /* An incomplete setup stays unavailable. */
  }
  return {
    n8nOrigin,
    apiKey: env.N8N_API_KEY?.trim() || "",
    tableId: /^[A-Za-z0-9_-]{1,128}$/.test(env.N8N_DATA_TABLE_ID || "")
      ? env.N8N_DATA_TABLE_ID!
      : "",
    webhookUrl,
    webhookSecret: env.N8N_WEBHOOK_SECRET?.trim() || "",
    olostepKey: env.OLOSTEP_API_KEY?.trim() || "",
    appOrigin: origin(env.APP_URL),
    enabled: env.NIGHTSHIFT_CONNECTED_ENABLED === "true",
  };
}

export function connectedReadiness(
  config = connectedConfig(),
): ConnectedReadiness {
  const n8n = Boolean(
    config.n8nOrigin &&
    config.apiKey &&
    config.tableId &&
    config.webhookUrl &&
    config.webhookSecret.length >= 32,
  );
  const olostep = Boolean(config.olostepKey);
  const configured = n8n && olostep && Boolean(config.appOrigin);
  return {
    configured,
    enabled: config.enabled,
    ready: configured && config.enabled,
    reason: !configured
      ? "Connected investigation is being configured."
      : !config.enabled
        ? "Connected investigation is not enabled yet."
        : "Connected investigation is available.",
    providers: { n8n, olostep },
  };
}

export function requireConnected(config = connectedConfig()) {
  if (!connectedReadiness(config).ready)
    throw new ConnectedError(
      503,
      "CONNECTED_NOT_READY",
      "Connected investigation is not available yet.",
    );
  return config;
}

export function requireConnectedConfiguration(config = connectedConfig()) {
  if (!connectedReadiness(config).configured)
    throw new ConnectedError(
      503,
      "CONNECTED_NOT_READY",
      "Connected investigation is not configured yet.",
    );
  return config;
}

export function equalSecret(actual: string | null, expected: string): boolean {
  if (!actual || expected.length < 32 || actual.length > 512) return false;
  const hash = (value: string) => createHash("sha256").update(value).digest();
  return timingSafeEqual(hash(actual), hash(expected));
}

export function authorizeInternal(
  request: Request,
  config = connectedConfig(),
): void {
  if (
    !equalSecret(
      request.headers.get("x-nightshift-secret"),
      config.webhookSecret,
    )
  )
    throw new ConnectedError(
      401,
      "UNAUTHORIZED",
      "The workflow callback is not authorized.",
    );
}

export function assertConnectedOrigin(
  request: Request,
  config = connectedConfig(),
): void {
  const supplied = request.headers.get("origin");
  const self = new URL(request.url).origin;
  if (!supplied || (supplied !== self && supplied !== config.appOrigin))
    throw new ConnectedError(
      403,
      "ORIGIN_REJECTED",
      "This request must come from the Nightshift website.",
    );
}
