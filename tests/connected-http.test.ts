import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ConnectedInvestigation } from "../src/lib/connected/types";
import { connectedConfig } from "../src/server/connected/config";
import { investigationOwnerCookie } from "../src/server/connected/http";
import { ApiError } from "../src/server/config";
import {
  POST as startPublic,
  GET as listPublic,
} from "../src/app/api/investigations/route";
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
const account = vi.hoisted(() => ({ id: "account-one" as string | null }));
vi.mock("../src/server/access", () => ({
  requireUser: async () => {
    if (!account.id)
      throw new ApiError(401, "Sign in with GitHub.", "SIGN_IN_REQUIRED");
    return { id: account.id, name: "Reviewer" };
  },
  requireRunOwner: async (_id: string, userId: string) => {
    if (userId !== "account-one")
      throw new ApiError(404, "Run not found.", "NOT_FOUND");
  },
  PUBLISHED_INVESTIGATION_IDS: new Set([
    "dda0bb4a-4e06-4a29-aa83-df7e96d0464c",
  ]),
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
  ownerId: "account-one",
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
  account.id = "account-one";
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
  methods.list.mockResolvedValue([record()]);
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

  it("uses the verified account for new and reused runs instead of anonymous browser cookies", async () => {
    const response = await startPublic(request("/api/investigations"));
    expect(response.status).toBe(202);
    expect((await response.json()).canCancel).toBe(true);
    expect(response.headers.get("Set-Cookie")).toBeNull();
    expect(methods.create).toHaveBeenCalledWith(
      "payments",
      1842,
      "account-one",
    );
    methods.create.mockResolvedValue({
      id,
      reused: true,
      investigation: record(),
    });
    const reused = await startPublic(request("/api/investigations"));
    expect((await reused.json()).canCancel).toBe(true);
    expect(reused.headers.get("Set-Cookie")).toBeNull();
  });

  it("rejects cross-origin creation and cancellation from a different account", async () => {
    expect(
      (
        await startPublic(
          request("/api/investigations", { foreignOrigin: true }),
        )
      ).status,
    ).toBe(403);
    const context = { params: Promise.resolve({ id }) };
    account.id = "other-account";
    expect(
      (await stop(request(`/api/investigations/${id}`), context)).status,
    ).toBe(404);
    expect(methods.cancel).not.toHaveBeenCalled();
    account.id = "account-one";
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

  it("rejects anonymous creation before calling the investigation service", async () => {
    account.id = null;
    const result = await startPublic(request("/api/investigations"));
    expect(result.status).toBe(401);
    expect(methods.create).not.toHaveBeenCalled();
  });

  it("does not expose another account's private progress", async () => {
    account.id = "other-account";
    const response = await read(
      new Request(`${origin}/api/investigations/${id}`),
      { params: Promise.resolve({ id }) },
    );
    expect(response.status).toBe(404);
  });

  it("filters history through the authenticated account", async () => {
    const response = await listPublic(
      new Request(`${origin}/api/investigations`),
    );
    expect(response.status).toBe(200);
    expect(methods.list).toHaveBeenCalledWith("account-one");
  });

  it("preserves only curated, completed, ownerless legacy receipts for public reading", async () => {
    account.id = null;
    const legacyId = "dda0bb4a-4e06-4a29-aa83-df7e96d0464c";
    methods.get.mockResolvedValue({
      ...record(),
      id: legacyId,
      status: "completed",
      ownerId: undefined,
    });
    const context = { params: Promise.resolve({ id: legacyId }) };
    const response = await read(
      new Request(`${origin}/api/investigations/${legacyId}`),
      context,
    );
    expect(response.status).toBe(200);
    expect((await response.json()).canCancel).toBe(false);
    methods.get.mockResolvedValue({
      ...record(),
      id: legacyId,
      status: "running",
      ownerId: undefined,
    });
    expect(
      (
        await read(
          new Request(`${origin}/api/investigations/${legacyId}`),
          context,
        )
      ).status,
    ).toBe(404);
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
