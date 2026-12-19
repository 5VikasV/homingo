import { describe, expect, it, vi, afterEach, beforeEach } from "vitest";
import type { Pool } from "pg";
import {
  AccessLedger,
  sandboxDailyLimit,
  type AccessResource,
  type AccessStatus,
} from "../src/server/access";
import { authReadiness } from "../src/server/auth";

interface Row {
  id: string;
  user_id: string;
  resource: AccessResource;
  request_key: string;
  run_id: string | null;
  status: AccessStatus;
  expires: number;
  day: string;
}
/** A transaction-capable ledger fixture: concurrent callers contend on the same lock as the production admission query. */
class Database {
  now = new Date("2026-12-18T12:00:00Z");
  rows: Row[] = [];
  charges: { id: string; user: string; resource: string; day: string }[] = [];
  owners = new Map<string, string>();
  members = new Set(["a", "b", "c"]);
  lock: Promise<void> = Promise.resolve();
  logs: string[] = [];
  day() {
    return this.now.toISOString().slice(0, 10);
  }
  async connect() {
    let unlock: (() => void) | undefined;
    let snapshot: { rows: Row[]; charges: Database["charges"] } | undefined;
    return {
      query: async (sql: string, args: unknown[] = []) => {
        this.logs.push(sql);
        if (sql.includes("FOR UPDATE") && sql.includes("ns_access_locks")) {
          const previous = this.lock;
          this.lock = new Promise<void>((resolve) => {
            unlock = resolve;
          });
          await previous;
          snapshot = {
            rows: structuredClone(this.rows),
            charges: structuredClone(this.charges),
          };
          return { rows: [{ id: "budget" }] };
        }
        if (sql === "COMMIT" || sql === "ROLLBACK") {
          if (sql === "ROLLBACK" && snapshot) {
            this.rows = snapshot.rows;
            this.charges = snapshot.charges;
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
  async query(sql: string, args: unknown[] = []) {
    if (sql.includes("FROM ns_ai_members"))
      return {
        rows: this.members.has(String(args[0])) ? [{ user_id: args[0] }] : [],
      };
    if (sql.startsWith("SELECT resource,COUNT(*)")) {
      const counts = new Map<string, number>();
      for (const item of this.charges.filter(
        (c) => c.user === args[0] && c.day === this.day(),
      ))
        counts.set(item.resource, (counts.get(item.resource) ?? 0) + 1);
      return {
        rows: [...counts].map(([resource, used]) => ({ resource, used })),
      };
    }
    if (sql.startsWith("SELECT id,resource,run_id"))
      return {
        rows: this.rows.filter(
          (r) =>
            r.user_id === args[0] &&
            r.status === "active" &&
            r.expires > +this.now,
        ),
      };
    if (sql === "BEGIN" || sql.startsWith("SET LOCAL")) return { rows: [] };
    if (sql.includes("SET status='failed'")) {
      for (const r of this.rows)
        if (r.status === "active" && r.expires <= +this.now)
          r.status = "failed";
      return { rows: [] };
    }
    if (sql.includes("request_key=$3"))
      return {
        rows: this.rows.filter(
          (r) =>
            r.user_id === args[0] &&
            r.resource === args[1] &&
            r.request_key === args[2] &&
            r.day === this.day(),
        ),
      };
    if (sql.startsWith("SELECT id FROM ns_access_reservations"))
      return {
        rows: this.rows.filter(
          (r) =>
            r.user_id === args[0] &&
            r.status === "active" &&
            r.expires > +this.now,
        ),
      };
    if (sql.startsWith("SELECT COUNT")) {
      const entries = this.charges.filter(
        (c) => c.resource === args[1] && c.day === this.day(),
      );
      return {
        rows: [
          {
            total: entries.length,
            own: entries.filter((c) => c.user === args[0]).length,
          },
        ],
      };
    }
    if (sql.startsWith("INSERT INTO ns_access_reservations")) {
      this.rows.push({
        id: String(args[0]),
        user_id: String(args[1]),
        resource: args[2] as AccessResource,
        request_key: String(args[3]),
        run_id: args[4] as string | null,
        status: "active",
        day: this.day(),
        expires: +this.now + Number(args[5]),
      });
      return { rows: [] };
    }
    if (sql.startsWith("INSERT INTO ns_access_charges")) {
      this.charges.push({
        id: String(args[0]),
        user: String(args[1]),
        resource: String(args[2]),
        day: this.day(),
      });
      return { rows: [] };
    }
    if (sql.startsWith("INSERT INTO ns_run_owners")) {
      const id = String(args[0]);
      if (!this.owners.has(id)) this.owners.set(id, String(args[1]));
      return { rows: [{ user_id: this.owners.get(id) }] };
    }
    if (sql.startsWith("UPDATE ns_access_reservations SET status=$2")) {
      const r = this.rows.find((r) => r.id === args[0]);
      if (r && r.status === "active" && r.expires > +this.now)
        r.status = args[1] as AccessStatus;
      return { rows: [] };
    }
    throw new Error("Unexpected ledger statement");
  }
  ledger() {
    return new AccessLedger(this as unknown as Pick<Pool, "connect" | "query">);
  }
}

beforeEach(() => vi.stubEnv("NIGHTSHIFT_SANDBOX_DAILY_LIMIT", undefined));
afterEach(() => vi.unstubAllEnvs());
describe("transactional account admission", () => {
  it("accepts only owner-selected integer Sandbox ceilings from two through eight", () => {
    for (let limit = 2; limit <= 8; limit++)
      expect(
        sandboxDailyLimit({ NIGHTSHIFT_SANDBOX_DAILY_LIMIT: String(limit) }),
      ).toBe(limit);
    for (const value of [
      undefined,
      "",
      "0",
      "1",
      "-2",
      "9",
      "800",
      "2.5",
      "8.0",
      "3e0",
      "NaN",
      "Infinity",
      " 8 ",
      "eight",
    ])
      expect(sandboxDailyLimit({ NIGHTSHIFT_SANDBOX_DAILY_LIMIT: value })).toBe(
        3,
      );
    expect(sandboxDailyLimit({})).toBe(3);
  });
  it("atomically admits eight distinct approved AI users at an explicit ceiling of eight and rejects a ninth VM", async () => {
    vi.stubEnv("NIGHTSHIFT_SANDBOX_DAILY_LIMIT", "8");
    const db = new Database(),
      ledger = db.ledger();
    const users = Array.from({ length: 9 }, (_, index) => `approved-${index}`);
    users.forEach((user) => db.members.add(user));
    const outcomes = await Promise.allSettled(
      users.map((userId, index) =>
        ledger.reserve({
          userId,
          resource: index < 8 ? "ai" : "sandbox",
          key: `capacity-${index}`,
        }),
      ),
    );
    expect(
      outcomes.filter((outcome) => outcome.status === "fulfilled"),
    ).toHaveLength(8);
    const denied = outcomes.filter((outcome) => outcome.status === "rejected");
    expect(denied).toHaveLength(1);
    expect((denied[0] as PromiseRejectedResult).reason).toMatchObject({
      code: "GLOBAL_DAILY_LIMIT",
    });
    expect(db.rows).toHaveLength(8);
    expect(
      db.charges.filter((charge) => charge.resource === "ai"),
    ).toHaveLength(8);
    expect(
      db.charges.filter((charge) => charge.resource === "sandbox"),
    ).toHaveLength(8);
    await expect(
      ledger.reserve({ userId: users[8], resource: "ai", key: "ninth-ai" }),
    ).rejects.toMatchObject({ code: "GLOBAL_DAILY_LIMIT" });
    expect(db.charges).toHaveLength(16);
  });
  it("permits three charged AI starts per account and rejects a fourth even with spare shared capacity", async () => {
    vi.stubEnv("NIGHTSHIFT_SANDBOX_DAILY_LIMIT", "8");
    const db = new Database(),
      ledger = db.ledger();
    for (const [index, status] of [
      "completed",
      "failed",
      "cancelled",
    ].entries()) {
      const admitted = await ledger.reserve({
        userId: "a",
        resource: "ai",
        key: `attempt-${index}`,
      });
      await ledger.finish(
        admitted.id,
        status as Exclude<AccessStatus, "active">,
      );
    }
    for (const resource of ["ai", "sandbox"] as const)
      await expect(
        ledger.reserve({ userId: "a", resource, key: `fourth-${resource}` }),
      ).rejects.toMatchObject({ code: "USER_DAILY_LIMIT" });
    expect(db.rows).toHaveLength(3);
    expect(db.charges.map((charge) => charge.resource).sort()).toEqual([
      "ai",
      "ai",
      "ai",
      "sandbox",
      "sandbox",
      "sandbox",
    ]);
  });
  it("reports two remaining AI starts after one already charged investigation", async () => {
    const db = new Database(),
      ledger = db.ledger();
    const first = await ledger.reserve({
      userId: "a",
      resource: "ai",
      key: "already-charged",
    });
    await ledger.finish(first.id, "completed");
    expect(await ledger.summary("a")).toMatchObject({
      limits: { ai: 3, connected: 2, sandbox: 3 },
      used: { ai: 1, connected: 0, sandbox: 1 },
      remaining: { ai: 2, connected: 2, sandbox: 2 },
    });
    expect(
      await ledger.reserve({
        userId: "a",
        resource: "ai",
        key: "already-charged",
      }),
    ).toMatchObject({ reused: true, id: first.id });
    expect(db.charges).toHaveLength(2);
  });
  it("admits only one racing start into the account's last available slot", async () => {
    vi.stubEnv("NIGHTSHIFT_SANDBOX_DAILY_LIMIT", "8");
    const db = new Database(),
      ledger = db.ledger();
    for (const key of ["first", "second"]) {
      const admitted = await ledger.reserve({
        userId: "a",
        resource: "ai",
        key,
      });
      await ledger.finish(admitted.id, "completed");
    }
    const outcomes = await Promise.allSettled(
      ["third-a", "third-b"].map((key) =>
        ledger.reserve({ userId: "a", resource: "ai", key }),
      ),
    );
    const admitted = outcomes.filter(
      (outcome) => outcome.status === "fulfilled",
    );
    expect(admitted).toHaveLength(1);
    expect(
      outcomes.filter((outcome) => outcome.status === "rejected"),
    ).toHaveLength(1);
    await ledger.finish(
      (admitted[0] as PromiseFulfilledResult<{ id: string }>).value.id,
      "completed",
    );
    await expect(
      ledger.reserve({ userId: "a", resource: "ai", key: "fourth" }),
    ).rejects.toMatchObject({ code: "USER_DAILY_LIMIT" });
    expect(db.rows).toHaveLength(3);
    expect(db.charges).toHaveLength(6);
  });
  it("serializes racing duplicate starts and charges the user once", async () => {
    const db = new Database(),
      ledger = db.ledger();
    const outcomes = await Promise.all([
      ledger.reserve({
        userId: "a",
        resource: "connected",
        key: "same",
        runId: "run-a",
      }),
      ledger.reserve({
        userId: "a",
        resource: "connected",
        key: "same",
        runId: "run-a",
      }),
    ]);
    expect(outcomes.filter((x) => !x.reused)).toHaveLength(1);
    expect(new Set(outcomes.map((x) => x.id)).size).toBe(1);
    expect(db.charges).toHaveLength(1);
    expect(db.logs.filter((x) => x.includes("FOR UPDATE"))).toHaveLength(2);
  });
  it("permits one active operation per account across resource types", async () => {
    const db = new Database(),
      ledger = db.ledger();
    await ledger.reserve({ userId: "a", resource: "connected", key: "first" });
    await expect(
      ledger.reserve({ userId: "a", resource: "sandbox", key: "second" }),
    ).rejects.toMatchObject({ code: "USER_OPERATION_ACTIVE" });
    expect(
      (
        await ledger.reserve({
          userId: "b",
          resource: "connected",
          key: "first",
        })
      ).reused,
    ).toBe(false);
    expect(db.charges).toHaveLength(2);
  });
  it("atomically includes isolated execution in AI admission", async () => {
    const db = new Database(),
      ledger = db.ledger();
    const first = await ledger.reserve({
      userId: "a",
      resource: "ai",
      key: "repair",
    });
    expect(db.charges.map((x) => x.resource).sort()).toEqual(["ai", "sandbox"]);
    await ledger.finish(first.id, "completed");
    const separate = await ledger.reserve({
      userId: "a",
      resource: "sandbox",
      key: "separate",
    });
    await ledger.finish(separate.id, "completed");
    await ledger.reserve({ userId: "b", resource: "sandbox", key: "third" });
    await expect(
      ledger.reserve({ userId: "c", resource: "ai", key: "fourth" }),
    ).rejects.toMatchObject({ code: "GLOBAL_DAILY_LIMIT" });
    expect(db.rows).toHaveLength(3);
    expect(db.charges.filter((x) => x.resource === "ai")).toHaveLength(1);
  });
  it("retains charged failures, permits next-day admission and prevents late resurrection", async () => {
    const db = new Database(),
      ledger = db.ledger();
    const first = await ledger.reserve({
      userId: "a",
      resource: "ai",
      key: "task",
    });
    db.now = new Date(+db.now + 11 * 60_000);
    const reused = await ledger.reserve({
      userId: "a",
      resource: "ai",
      key: "task",
    });
    expect(reused).toMatchObject({
      id: first.id,
      reused: true,
      status: "failed",
    });
    await ledger.finish(first.id, "completed");
    expect(db.rows[0].status).toBe("failed");
    db.now = new Date("2026-12-19T00:00:01Z");
    expect(
      (await ledger.reserve({ userId: "a", resource: "ai", key: "task" }))
        .reused,
    ).toBe(false);
  });
  it("enforces the two connected starts per user without using another user's allowance", async () => {
    const db = new Database(),
      ledger = db.ledger();
    for (const key of ["one", "two"]) {
      const r = await ledger.reserve({
        userId: "a",
        resource: "connected",
        key,
      });
      await ledger.finish(r.id, "failed");
    }
    await expect(
      ledger.reserve({ userId: "a", resource: "connected", key: "three" }),
    ).rejects.toMatchObject({ code: "USER_DAILY_LIMIT" });
    expect(
      (
        await ledger.reserve({
          userId: "b",
          resource: "connected",
          key: "three",
        })
      ).reused,
    ).toBe(false);
  });
  it("fails closed on incomplete or invalid account configuration", () => {
    expect(authReadiness({ DATABASE_URL: "configured" }).configured).toBe(
      false,
    );
    const complete = {
      DATABASE_URL: "configured",
      BETTER_AUTH_SECRET: "x".repeat(40),
      APP_URL: "https://nightshift.example",
    };
    expect(authReadiness(complete).configured).toBe(true);
    expect(
      authReadiness({
        ...complete,
        APP_URL: "https://nightshift.example?secret=x",
      }).configured,
    ).toBe(false);
    expect(JSON.stringify(authReadiness(complete))).not.toContain(
      complete.BETTER_AUTH_SECRET,
    );
  });
  it("reports AI unavailable after the account's isolated allowance is spent", async () => {
    const db = new Database(),
      ledger = db.ledger();
    for (const key of ["vm-1", "vm-2", "vm-3"]) {
      const result = await ledger.reserve({
        userId: "a",
        resource: "sandbox",
        key,
      });
      await ledger.finish(result.id, "completed");
    }
    expect((await ledger.summary("a")).remaining).toEqual({
      ai: 0,
      connected: 2,
      sandbox: 0,
    });
  });
  it("does not charge a registered account until a private invitation approved it", async () => {
    const db = new Database(),
      ledger = db.ledger();
    await expect(
      ledger.reserve({ userId: "new-account", resource: "ai", key: "task" }),
    ).rejects.toMatchObject({ code: "INVITATION_REQUIRED", status: 403 });
    expect(db.rows).toHaveLength(0);
    expect(db.charges).toHaveLength(0);
    db.members.add("new-account");
    expect(
      (
        await ledger.reserve({
          userId: "new-account",
          resource: "ai",
          key: "task",
        })
      ).reused,
    ).toBe(false);
  });
});
