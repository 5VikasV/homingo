import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../src/server/config";
const calls = vi.hoisted(() => ({ account: vi.fn(), redeem: vi.fn() }));
vi.mock("../src/server/access", () => ({ requireAccount: calls.account }));
vi.mock("../src/server/invitations", () => ({
  redeemAccessInvitation: calls.redeem,
}));
import { POST } from "../src/app/api/access/redeem/route";
const user = {
  id: "session-account",
  name: "Reviewer",
  email: "reviewer@example.com",
};
const request = (body: unknown, origin = "https://nightshift.example") =>
  new Request("https://nightshift.example/api/access/redeem", {
    method: "POST",
    headers: { origin, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
beforeEach(() => {
  vi.clearAllMocks();
  calls.account.mockResolvedValue(user);
  calls.redeem.mockResolvedValue(undefined);
});
describe("invitation redemption endpoint", () => {
  it("uses only the signed-in account and rejects a forged user ID", async () => {
    expect(
      (await POST(request({ code: "x".repeat(43), userId: "another-account" })))
        .status,
    ).toBe(400);
    expect(calls.redeem).not.toHaveBeenCalled();
    const response = await POST(request({ code: "x".repeat(43) }));
    expect(await response.json()).toEqual({ approved: true });
    expect(calls.redeem).toHaveBeenCalledWith(user, "x".repeat(43));
  });
  it("requires a session and same-origin request before reading or consuming codes", async () => {
    expect(
      (await POST(request({ code: "x".repeat(43) }, "https://other.example")))
        .status,
    ).toBe(403);
    calls.account.mockRejectedValue(
      new ApiError(401, "Sign in.", "SIGN_IN_REQUIRED"),
    );
    expect((await POST(request({ code: "x".repeat(43) }))).status).toBe(401);
    expect(calls.redeem).not.toHaveBeenCalled();
  });
  it("retains bounded input error statuses without consuming a code", async () => {
    const response = await POST(
      new Request("https://nightshift.example/api/access/redeem", {
        method: "POST",
        headers: {
          origin: "https://nightshift.example",
          "content-type": "application/json",
        },
        body: "malformed",
      }),
    );
    expect(response.status).toBe(400);
    expect(await POST(request({ code: "x".repeat(3000) }))).toHaveProperty(
      "status",
      413,
    );
    expect(calls.redeem).not.toHaveBeenCalled();
  });
});
