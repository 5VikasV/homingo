import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ConnectedInvestigation } from "../src/lib/connected/types";
import { connectedConfig } from "../src/server/connected/config";
import { investigationOwnerCookie } from "../src/server/connected/http";
import { POST as startPublic } from "../src/app/api/investigations/route";
import { POST as startPrivate } from "../src/app/api/investigations/internal/start/route";
import { POST as callback } from "../src/app/api/investigations/internal/[stage]/route";
import {
  GET as read,
  DELETE as stop,
} from "../src/app/api/investigations/[id]/route";
import { GET as readiness } from "../src/app/api/investigations/status/route";

const methods = vi.hoisted(() => ({
  create: vi.fn(),
  get: vi.fn(),
  advance: vi.fn(),
  cancel: vi.fn(),
  list: vi.fn(),
}));
vi.mock("../src/server/connected/runtime", () => ({
  connectedService: () => methods,
}));

const id = "11111111-1111-4111-8111-111111111111";
const secret = "s".repeat(43);
const origin = "https://nightshift.example";
const configValues = {
  N8N_BASE_URL: "https://unit.app.n8n.cloud",
  N8N_API_KEY: "private-unit-key",
  N8N_DATA_TABLE_ID: "unit-table",
  N8N_WEBHOOK_URL: "https://unit.app.n8n.cloud/webhook/nightshift",
  N8N_WEBHOOK_SECRET: secret,
  OLOSTEP_API_KEY: "private-unit-key",
  APP_URL: origin,
  NIGHTSHIFT_CONNECTED_ENABLED: "true",
};
const record = (): ConnectedInvestigation => ({
  version: 1,
  id,
  scenario: "payments",
  seed: 1842,
  stage: "queued",
  status: "queued",
  createdAt: "2026-12-05T12:00:00.000Z",
  updatedAt: "2026-12-05T12:00:00.000Z",
  runtimeVersion: "unit",
  orchestration: "n8n-cloud",
  events: [],
});
const request = (
  path: string,
  extra: { secret?: boolean; cookie?: string; foreignOrigin?: boolean } = {},
) =>
  new Request(`${origin}${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      origin: extra.foreignOrigin ? "https://elsewhere.example" : origin,
      ...(extra.secret ? { "x-nightshift-secret": secret } : {}),
      ...(extra.cookie ? { cookie: extra.cookie } : {}),
    },
    body: JSON.stringify(
      path.endsWith("start") || path === "/api/investigations"
        ? { scenario: "payments", seed: 1842 }
        : { runId: id },
    ),
  });

beforeEach(() => {
  vi.clearAllMocks();
  for (const [key, value] of Object.entries(configValues))
    vi.stubEnv(key, value);
  methods.create.mockResolvedValue({
    id,
    reused: false,
    investigation: record(),
  });
  methods.get.mockResolvedValue(record());
  methods.advance.mockResolvedValue({
    ...record(),
    stage: "reproduce",
    status: "running",
  });
  methods.cancel.mockResolvedValue({ ...record(), status: "cancelled" });
});
afterEach(() => vi.unstubAllEnvs());

describe("Connected HTTP rollout and ownership", () => {
  it("allows only an authenticated private canary while public rollout stays disabled", async () => {
    vi.stubEnv("NIGHTSHIFT_CONNECTED_ENABLED", "false");
    expect((await startPublic(request("/api/investigations"))).status).toBe(
      503,
    );
    expect(methods.create).not.toHaveBeenCalled();
    expect(
      (await startPrivate(request("/api/investigations/internal/start")))
        .status,
    ).toBe(401);
    expect(methods.create).not.toHaveBeenCalled();
    const privateResponse = await startPrivate(
      request("/api/investigations/internal/start", { secret: true }),
    );
    expect(privateResponse.status).toBe(202);
    expect(await privateResponse.json()).toMatchObject({
      runId: id,
      canCancel: false,
    });
    expect(privateResponse.headers.get("Set-Cookie")).toBeNull();
  });

  it("returns the next callback's run identifier without exposing account credentials", async () => {
    vi.stubEnv("NIGHTSHIFT_CONNECTED_ENABLED", "false");
    const context = { params: Promise.resolve({ stage: "reproduce" }) };
    expect(
      (
        await callback(
          request("/api/investigations/internal/reproduce"),
          context,
        )
      ).status,
    ).toBe(401);
    expect(methods.advance).not.toHaveBeenCalled();
    const response = await callback(
      request("/api/investigations/internal/reproduce", { secret: true }),
      context,
    );
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toMatchObject({
      runId: id,
      stage: "reproduce",
      status: "running",
    });
    expect(JSON.stringify(body)).not.toContain(configValues.N8N_API_KEY);
    expect(JSON.stringify(body)).not.toContain(secret);
  });

  it("can privately poll a canary before rollout but excludes that proof from public reads", async () => {
    methods.get.mockResolvedValue({
      ...record(),
      orchestration: "server-canary",
    });
    vi.stubEnv("NIGHTSHIFT_CONNECTED_ENABLED", "false");
    const context = { params: Promise.resolve({ id }) };
    const response = await read(
      new Request(`${origin}/api/investigations/${id}`, {
        headers: { "x-nightshift-secret": secret },
      }),
      context,
    );
    expect(response.status).toBe(200);
    expect((await response.json()).canCancel).toBe(false);
    vi.stubEnv("NIGHTSHIFT_CONNECTED_ENABLED", "true");
    expect(
      (await read(new Request(`${origin}/api/investigations/${id}`), context))
        .status,
    ).toBe(404);
  });

  it("gives a new browser a run-bound HttpOnly capability but never grants one for a reused run", async () => {
    const response = await startPublic(request("/api/investigations"));
    expect(response.status).toBe(202);
    expect((await response.json()).canCancel).toBe(true);
    expect(response.headers.get("Set-Cookie")).toContain("HttpOnly");
    expect(response.headers.get("Set-Cookie")).toContain("SameSite=Lax");
    methods.create.mockResolvedValue({
      id,
      reused: true,
      investigation: record(),
    });
    const reused = await startPublic(request("/api/investigations"));
    expect((await reused.json()).canCancel).toBe(false);
    expect(reused.headers.get("Set-Cookie")).toBeNull();
  });

  it("rejects cross-origin creation and cancellation from a different browser", async () => {
    expect(
      (
        await startPublic(
          request("/api/investigations", { foreignOrigin: true }),
        )
      ).status,
    ).toBe(403);
    const context = { params: Promise.resolve({ id }) };
    expect(
      (await stop(request(`/api/investigations/${id}`), context)).status,
    ).toBe(403);
    expect(methods.cancel).not.toHaveBeenCalled();
    const cookie = investigationOwnerCookie(id, connectedConfig()).split(
      ";",
    )[0];
    const response = await stop(
      request(`/api/investigations/${id}`, { cookie }),
      context,
    );
    expect(response.status).toBe(200);
    expect((await response.json()).investigation.status).toBe("cancelled");
  });

  it("reports only configuration state from the public readiness endpoint", async () => {
    const response = await readiness();
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    const body = await response.json();
    expect(body).toMatchObject({
      configured: true,
      enabled: true,
      ready: true,
      providers: { n8n: true, olostep: true },
    });
    expect(JSON.stringify(body)).not.toContain("private-unit-key");
  });
});
