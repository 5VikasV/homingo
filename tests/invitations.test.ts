import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import type { Pool } from "pg";
import { AccessInvitations } from "../src/server/invitations";

interface Invite {
  id: string;
  code_hash: string;
  email_hash: string;
  used_at: Date | null;
  valid: boolean;
  used_by?: string;
}
class InvitationDatabase {
  invites: Invite[] = [];
  members = new Map<string, string>();
  lock = Promise.resolve();
  async query(
    sql: string,
    args: unknown[] = [],
  ): Promise<{ rows: Record<string, unknown>[] }> {
    if (sql === "BEGIN") return { rows: [] };
    if (sql.startsWith("INSERT INTO ns_access_invites")) {
      this.invites.push({
        id: String(args[0]),
        code_hash: String(args[1]),
        email_hash: String(args[2]),
        used_at: null,
        valid: true,
      });
      return { rows: [{ expires_at: new Date("2026-12-25T12:00:00Z") }] };
    }
    if (sql.includes("FROM ns_access_invites"))
      return {
        rows: this.invites.filter(
          (x) => x.code_hash === args[0],
        ) as unknown as Record<string, unknown>[],
      };
    if (sql.startsWith("UPDATE ns_access_invites")) {
      const row = this.invites.find((x) => x.id === args[0] && !x.used_at);
      if (!row) return { rows: [] };
      row.used_at = new Date();
      row.used_by = String(args[1]);
      return { rows: [{ id: row.id }] };
    }
    if (sql.startsWith("INSERT INTO ns_ai_members")) {
      this.members.set(String(args[0]), String(args[1]));
      return { rows: [] };
    }
    throw new Error("Unexpected invitation statement");
  }
  async connect() {
    let unlock: (() => void) | undefined;
    let snapshot:
      { invites: Invite[]; members: Map<string, string> } | undefined;
    return {
      query: async (sql: string, args: unknown[] = []) => {
        if (sql.includes("FOR UPDATE")) {
          const previous = this.lock;
          this.lock = new Promise<void>((resolve) => {
            unlock = resolve;
          });
          await previous;
          snapshot = {
            invites: structuredClone(this.invites),
            members: new Map(this.members),
          };
        }
        if (sql === "COMMIT" || sql === "ROLLBACK") {
          if (sql === "ROLLBACK" && snapshot) {
            this.invites = snapshot.invites;
            this.members = snapshot.members;
          }
          unlock?.();
          unlock = undefined;
          return { rows: [] };
        }
        return this.query(sql, args);
      },
      release() {
        unlock?.();
      },
    };
  }
  service() {
    return new AccessInvitations(
      this as unknown as Pick<Pool, "connect" | "query">,
      "invitation-unit-test-email-digest-secret",
      () => "x".repeat(43),
    );
  }
}
const account = {
  id: "reviewer",
  name: "Reviewer",
  email: "reviewer@example.com",
};
describe("private account invitations", () => {
  it("stores only hashes and binds the private code to the normalized account email", async () => {
    const db = new InvitationDatabase(),
      service = db.service();
    const issued = await service.create(" REVIEWER@Example.com ");
    expect(issued.email).toBe(account.email);
    expect(db.invites[0].code_hash).toBe(
      createHash("sha256").update(issued.code).digest("hex"),
    );
    expect(JSON.stringify(db.invites)).not.toContain(issued.code);
    expect(JSON.stringify(db.invites)).not.toContain(account.email);
    await service.redeem(account, issued.code);
    expect(db.members.has(account.id)).toBe(true);
  });
  it("rejects another email without consuming the invitation", async () => {
    const db = new InvitationDatabase(),
      service = db.service();
    const issued = await service.create(account.email);
    await expect(
      service.redeem(
        { ...account, id: "outsider", email: "other@example.com" },
        issued.code,
      ),
    ).rejects.toMatchObject({ code: "INVITATION_INVALID", status: 403 });
    expect(db.members.size).toBe(0);
    expect(db.invites[0].used_at).toBeNull();
    await service.redeem(account, issued.code);
    expect(db.members.has(account.id)).toBe(true);
  });
  it("permits exactly one redemption when requests race", async () => {
    const db = new InvitationDatabase(),
      service = db.service();
    const issued = await service.create(account.email);
    const outcomes = await Promise.allSettled([
      service.redeem(account, issued.code),
      service.redeem(account, issued.code),
    ]);
    expect(outcomes.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const failure = outcomes.find(
      (r) => r.status === "rejected",
    ) as PromiseRejectedResult;
    expect(failure.reason).toMatchObject({
      code: "INVITATION_USED",
      status: 409,
    });
    expect(db.members.size).toBe(1);
  });
  it("rejects expired and malformed codes without approving an account", async () => {
    const db = new InvitationDatabase(),
      service = db.service();
    const issued = await service.create(account.email);
    db.invites[0].valid = false;
    for (const code of [issued.code, "bad-code", "y".repeat(43)])
      await expect(service.redeem(account, code)).rejects.toMatchObject({
        code: "INVITATION_INVALID",
        status: 403,
      });
    expect(db.members.size).toBe(0);
    expect(db.invites[0].used_at).toBeNull();
  });
});
