import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const calls = vi.hoisted(() => ({
  session: vi.fn(),
  connected: vi.fn(),
  isolated: vi.fn(),
  run: vi.fn(),
  workflow: vi.fn(),
  membership: vi.fn(),
}));
vi.mock("../src/server/auth", () => ({
  getAuth: () => ({ api: { getSession: calls.session } }),
  authConfigured: () => true,
}));
vi.mock("../src/server/access-db", () => ({
  initializeAccessDatabase: vi.fn(),
  accessPool: () => ({ query: calls.membership }),
}));
vi.mock("../src/server/connected/runtime", () => ({
  connectedService: calls.connected,
}));
vi.mock("../src/server/paradox/service", () => ({
  performIsolatedVerification: calls.isolated,
}));
vi.mock("../src/server/store", () => ({
  createRun: calls.run,
  abortRun: vi.fn(),
  ownedRun: vi.fn(),
  readRun: vi.fn(),
  assertNotExpired: vi.fn(),
  claimOperation: vi.fn(),
  saveRun: vi.fn(),
  event: vi.fn(),
  releaseRun: vi.fn(),
}));
vi.mock("workflow/api", () => ({ start: calls.workflow }));
vi.mock("../src/workflows/incident", () => ({
  bootstrapRun: vi.fn(),
  investigateRun: vi.fn(),
}));
import { POST as connected } from "../src/app/api/investigations/route";
import { POST as sandbox } from "../src/app/api/paradox/sandbox/route";
import { POST as live } from "../src/app/api/runs/route";
import { POST as inject } from "../src/app/api/runs/[id]/inject/route";
import { POST as challenge } from "../src/app/api/runs/[id]/challenge/route";

describe("provider endpoints require signed-in approved accounts", () => {
  it("rejects anonymous starts and old capability cookies before parsing bodies, reserving or calling providers", async () => {
    calls.session.mockResolvedValue(null);
    const request = (path: string) =>
      new NextRequest(`https://nightshift.example${path}`, {
        method: "POST",
        headers: {
          origin: "https://nightshift.example",
          cookie: `nightshift_session=${"a".repeat(64)}`,
          "content-type": "application/json",
        },
        body: "malformed",
      });
    const context = {
      params: Promise.resolve({ id: "11111111-1111-4111-8111-111111111111" }),
    };
    for (const response of [
      await connected(request("/api/investigations")),
      await sandbox(request("/api/paradox/sandbox")),
      await live(request("/api/runs")),
      await inject(request("/api/runs/a/inject"), context),
      await challenge(request("/api/runs/a/challenge"), context),
    ]) {
      expect(response.status).toBe(401);
      expect(await response.json()).toMatchObject({ code: "SIGN_IN_REQUIRED" });
    }
    for (const fn of [
      calls.connected,
      calls.isolated,
      calls.run,
      calls.workflow,
      calls.membership,
    ])
      expect(fn).not.toHaveBeenCalled();
  });
  it("blocks a signed-in account without an invitation before provider work", async () => {
    calls.session.mockResolvedValue({
      user: {
        id: "unapproved",
        name: "Reviewer",
        email: "reviewer@example.com",
      },
    });
    calls.membership.mockResolvedValue({ rows: [] });
    const request = () =>
      new NextRequest("https://nightshift.example/api/paradox/sandbox", {
        method: "POST",
        headers: {
          origin: "https://nightshift.example",
          cookie: "better-auth.session_token=opaque",
          "content-type": "application/json",
        },
        body: "malformed",
      });
    const response = await sandbox(request());
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({
      code: "INVITATION_REQUIRED",
    });
    expect(calls.isolated).not.toHaveBeenCalled();
  });
});
