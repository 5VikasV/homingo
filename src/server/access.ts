import { randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import { ApiError } from "./config";
import { getAuth, authConfigured } from "./auth";
import { accessPool, initializeAccessDatabase } from "./access-db";

export type AccessUser = {
  id: string;
  name: string;
  email?: string;
  image?: string | null;
};
export type AccessResource = "ai" | "connected" | "sandbox";
export type AccessStatus = "active" | "completed" | "failed" | "cancelled";
export const ACCESS_LIMITS = {
  ai: { user: 3, global: 8, leaseMs: 10 * 60_000 },
  connected: { user: 2, global: 8, leaseMs: 10 * 60_000 },
  sandbox: { user: 3, global: 3, leaseMs: 3 * 60_000 },
} as const;

/** Deployment-owner setting only. Invalid values preserve the conservative default. */
export function sandboxDailyLimit(
  env: Record<string, string | undefined> = process.env,
): number {
  const value = env.NIGHTSHIFT_SANDBOX_DAILY_LIMIT;
  return value && /^[2-8]$/.test(value)
    ? Number(value)
    : ACCESS_LIMITS.sandbox.global;
}

export async function getAccessUser(
  request: Request,
): Promise<AccessUser | null> {
  const auth = getAuth();
  if (!auth) return null;
  try {
    await initializeAccessDatabase();
    const session = await auth.api.getSession({ headers: request.headers });
    if (!session?.user?.id) return null;
    return {
      id: session.user.id,
      name: session.user.name,
      email: session.user.email,
      image: session.user.image,
    };
  } catch {
    throw new ApiError(
      503,
      "Account sign-in is temporarily unavailable.",
      "AUTH_UNAVAILABLE",
    );
  }
}

export async function requireUser(request: Request): Promise<AccessUser> {
  const user = await requireAccount(request);
  if (!(await isApprovedAccount(user.id)))
    throw new ApiError(
      403,
      "Redeem an invitation before starting provider-backed investigations.",
      "INVITATION_REQUIRED",
    );
  return user;
}

export async function requireAccount(request: Request): Promise<AccessUser> {
  const user = await getAccessUser(request);
  if (!user)
    throw new ApiError(
      401,
      "Sign in to your account to start this operation.",
      "SIGN_IN_REQUIRED",
    );
  return user;
}

export async function isApprovedAccount(userId: string): Promise<boolean> {
  await initializeAccessDatabase();
  const rows = await accessPool().query(
    "SELECT user_id FROM ns_ai_members WHERE user_id=$1 AND active=true",
    [userId],
  );
  return rows.rows.length === 1;
}

interface ReservationRow {
  id: string;
  user_id: string;
  resource: AccessResource;
  request_key: string;
  run_id: string | null;
  status: AccessStatus;
  lease_valid: boolean;
}

export interface AccessReservation {
  id: string;
  reused: boolean;
  status: AccessStatus;
  runId?: string;
}
type ReservationInput = {
  userId: string;
  resource: AccessResource;
  key: string;
  runId?: string;
};

/** The injectable pool lets concurrency tests verify the same transaction boundary without cloud credentials. */
export class AccessLedger {
  constructor(
    private readonly pool: Pick<Pool, "connect" | "query">,
    private readonly makeId = randomUUID,
  ) {}

  async reserve(input: ReservationInput): Promise<AccessReservation> {
    const sandboxGlobalLimit = sandboxDailyLimit();
    if (
      !input.userId ||
      input.userId.length > 200 ||
      !["ai", "connected", "sandbox"].includes(input.resource) ||
      !input.key ||
      input.key.length > 256
    )
      throw new ApiError(
        400,
        "This operation has invalid reservation fields.",
        "INVALID_RESERVATION",
      );
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SET LOCAL TIME ZONE 'UTC'");
      // One lock makes user limits, all related resource limits, and admission atomic.
      const lock = await client.query(
        "SELECT id FROM ns_access_locks WHERE id='budget' FOR UPDATE",
      );
      if (lock.rows.length !== 1)
        throw new ApiError(
          503,
          "Execution admission is not initialized.",
          "ACCESS_STORAGE_UNAVAILABLE",
        );
      const member = await client.query(
        "SELECT user_id FROM ns_ai_members WHERE user_id=$1 AND active=true FOR SHARE",
        [input.userId],
      );
      if (member.rows.length !== 1)
        throw new ApiError(
          403,
          "Redeem an invitation before starting provider-backed investigations.",
          "INVITATION_REQUIRED",
        );
      await client.query(
        "UPDATE ns_access_reservations SET status='failed', finished_at=NOW() WHERE status='active' AND expires_at<=NOW()",
      );
      const existing = await client.query<ReservationRow>(
        "SELECT *, expires_at>NOW() AS lease_valid FROM ns_access_reservations WHERE user_id=$1 AND resource=$2 AND request_key=$3 AND day=CURRENT_DATE",
        [input.userId, input.resource, input.key],
      );
      if (existing.rows[0]) {
        await client.query("COMMIT");
        const row = existing.rows[0];
        return {
          id: row.id,
          reused: true,
          status: row.status,
          ...(row.run_id ? { runId: row.run_id } : {}),
        };
      }
      const active = await client.query(
        "SELECT id FROM ns_access_reservations WHERE user_id=$1 AND status='active' AND expires_at>NOW() LIMIT 1",
        [input.userId],
      );
      if (active.rows.length)
        throw new ApiError(
          409,
          "Your previous operation is still running. Its progress remains available.",
          "USER_OPERATION_ACTIVE",
        );
      // AI execution includes an isolated VM: reserve both budgets together, without nesting active leases.
      const resources: AccessResource[] =
        input.resource === "ai" ? ["ai", "sandbox"] : [input.resource];
      for (const resource of resources) {
        const usage = await client.query<{ total: number; own: number }>(
          "SELECT COUNT(*)::int AS total, COUNT(*) FILTER (WHERE user_id=$1)::int AS own FROM ns_access_charges WHERE resource=$2 AND day=CURRENT_DATE",
          [input.userId, resource],
        );
        const count = usage.rows[0],
          limit = ACCESS_LIMITS[resource];
        if (count.own >= limit.user)
          throw new ApiError(
            429,
            `Your daily ${resource} allowance is used. Saved results remain available.`,
            "USER_DAILY_LIMIT",
          );
        const globalLimit =
          resource === "sandbox" ? sandboxGlobalLimit : limit.global;
        if (count.total >= globalLimit)
          throw new ApiError(
            429,
            "Today's shared execution allowance is used. Saved results remain available.",
            "GLOBAL_DAILY_LIMIT",
          );
      }
      const id = this.makeId();
      await client.query(
        "INSERT INTO ns_access_reservations (id,user_id,resource,request_key,run_id,day,status,expires_at) VALUES ($1,$2,$3,$4,$5,CURRENT_DATE,'active',NOW()+$6::int*INTERVAL '1 millisecond')",
        [
          id,
          input.userId,
          input.resource,
          input.key,
          input.runId ?? null,
          ACCESS_LIMITS[input.resource].leaseMs,
        ],
      );
      for (const resource of resources)
        await client.query(
          "INSERT INTO ns_access_charges (reservation_id,user_id,resource,day) VALUES ($1,$2,$3,CURRENT_DATE)",
          [id, input.userId, resource],
        );
      if (input.runId)
        await this.claimRun(
          client,
          input.runId,
          input.userId,
          input.resource === "connected" ? "connected" : "ai",
        );
      await client.query("COMMIT");
      return {
        id,
        reused: false,
        status: "active",
        ...(input.runId ? { runId: input.runId } : {}),
      };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  private async claimRun(
    client: PoolClient,
    runId: string,
    userId: string,
    kind: "ai" | "connected" | "legacy",
  ) {
    const result = await client.query<{ user_id: string }>(
      "INSERT INTO ns_run_owners (run_id,user_id,kind) VALUES ($1,$2,$3) ON CONFLICT (run_id) DO UPDATE SET run_id=EXCLUDED.run_id RETURNING user_id",
      [runId, userId, kind],
    );
    if (result.rows[0].user_id !== userId)
      throw new ApiError(404, "Run not found.", "NOT_FOUND");
  }

  async finish(
    id: string,
    status: Exclude<AccessStatus, "active">,
  ): Promise<void> {
    if (!["completed", "failed", "cancelled"].includes(status))
      throw new ApiError(400, "Invalid completion status.");
    await this.pool.query(
      "UPDATE ns_access_reservations SET status=$2, finished_at=NOW() WHERE id=$1 AND status='active' AND expires_at>NOW()",
      [id, status],
    );
    // A late result never reactivates an expired or finished lease. Charges are never refunded.
  }

  async summary(userId: string) {
    const rows = await this.pool.query<{
      resource: AccessResource;
      used: number;
    }>(
      "SELECT resource,COUNT(*)::int AS used FROM ns_access_charges WHERE user_id=$1 AND day=(NOW() AT TIME ZONE 'UTC')::date GROUP BY resource",
      [userId],
    );
    const used = { ai: 0, connected: 0, sandbox: 0 };
    for (const row of rows.rows) used[row.resource] = row.used;
    const active = await this.pool.query(
      'SELECT id,resource,run_id AS "runId",expires_at AS "expiresAt" FROM ns_access_reservations WHERE user_id=$1 AND status=\'active\' AND expires_at>NOW() ORDER BY created_at DESC LIMIT 1',
      [userId],
    );
    return {
      limits: {
        ai: ACCESS_LIMITS.ai.user,
        connected: ACCESS_LIMITS.connected.user,
        sandbox: ACCESS_LIMITS.sandbox.user,
      },
      used,
      remaining: {
        ai: Math.max(
          0,
          Math.min(
            ACCESS_LIMITS.ai.user - used.ai,
            ACCESS_LIMITS.sandbox.user - used.sandbox,
          ),
        ),
        connected: Math.max(0, ACCESS_LIMITS.connected.user - used.connected),
        sandbox: Math.max(0, ACCESS_LIMITS.sandbox.user - used.sandbox),
      },
      active: active.rows[0] ?? null,
    };
  }
}

async function ledger() {
  await initializeAccessDatabase();
  return new AccessLedger(accessPool());
}
export async function reserveAccess(
  input: ReservationInput,
): Promise<AccessReservation> {
  return (await ledger()).reserve(input);
}
export async function finishAccess(
  id: string,
  status: Exclude<AccessStatus, "active">,
): Promise<void> {
  await (await ledger()).finish(id, status);
}
export async function accessSummary(userId: string) {
  return (await ledger()).summary(userId);
}

export async function bindRunOwner(
  runId: string,
  userId: string,
  kind: "ai" | "connected" | "legacy",
): Promise<void> {
  await initializeAccessDatabase();
  const result = await accessPool().query<{ user_id: string }>(
    "INSERT INTO ns_run_owners (run_id,user_id,kind) VALUES ($1,$2,$3) ON CONFLICT (run_id) DO UPDATE SET run_id=EXCLUDED.run_id RETURNING user_id",
    [runId, userId, kind],
  );
  if (result.rows[0].user_id !== userId)
    throw new ApiError(404, "Run not found.", "NOT_FOUND");
}
export async function ownsRun(runId: string, userId: string): Promise<boolean> {
  await initializeAccessDatabase();
  const result = await accessPool().query(
    "SELECT run_id FROM ns_run_owners WHERE run_id=$1 AND user_id=$2",
    [runId, userId],
  );
  return result.rows.length === 1;
}
export async function requireRunOwner(
  runId: string,
  userId: string,
): Promise<void> {
  if (!(await ownsRun(runId, userId)))
    throw new ApiError(404, "Run not found.", "NOT_FOUND");
}
export async function finishRunAccess(
  runId: string,
  status: Exclude<AccessStatus, "active">,
): Promise<void> {
  await initializeAccessDatabase();
  await accessPool().query(
    "UPDATE ns_access_reservations SET status=$2,finished_at=NOW() WHERE run_id=$1 AND status='active' AND expires_at>NOW()",
    [runId, status],
  );
}
export async function saveAccessResult(
  id: string,
  result: unknown,
): Promise<void> {
  await initializeAccessDatabase();
  const payload = JSON.stringify(result);
  if (payload.length > 100_000)
    throw new ApiError(413, "The saved execution receipt is too large.");
  await accessPool().query(
    "UPDATE ns_access_reservations SET result=$2::jsonb WHERE id=$1 AND status='active' AND result IS NULL AND expires_at>NOW()",
    [id, payload],
  );
}
export async function readAccessResult(id: string): Promise<unknown | null> {
  await initializeAccessDatabase();
  const rows = await accessPool().query(
    "SELECT result FROM ns_access_reservations WHERE id=$1",
    [id],
  );
  return rows.rows[0]?.result ?? null;
}
export async function bindReservationRun(
  id: string,
  runId: string,
  userId: string,
  kind: "ai" | "connected" | "legacy",
): Promise<void> {
  await initializeAccessDatabase();
  const client = await accessPool().connect();
  try {
    await client.query("BEGIN");
    const row = await client.query(
      "UPDATE ns_access_reservations SET run_id=$2 WHERE id=$1 AND user_id=$3 AND status='active' AND expires_at>NOW() AND (run_id IS NULL OR run_id=$2) RETURNING id",
      [id, runId, userId],
    );
    if (!row.rows.length)
      throw new ApiError(
        409,
        "The original execution reservation is no longer active.",
        "RESERVATION_CHANGED",
      );
    await client.query(
      "INSERT INTO ns_run_owners (run_id,user_id,kind) VALUES ($1,$2,$3) ON CONFLICT (run_id) DO NOTHING",
      [runId, userId, kind],
    );
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export const PUBLISHED_INVESTIGATION_IDS = new Set([
  "dda0bb4a-4e06-4a29-aa83-df7e96d0464c",
  "71d92b3f-56c0-4657-9fc0-ca01bc347e6c",
  "eeb36e2c-7cd5-4343-bad4-d98f5472cfbb",
]);

export function accessConfigured() {
  return authConfigured();
}
