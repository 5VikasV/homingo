import {
  createHash,
  createHmac,
  randomBytes,
  randomUUID,
  timingSafeEqual,
} from "node:crypto";
import type { Pool } from "pg";
import type { AccessUser } from "./access";
import { accessPool, initializeAccessDatabase } from "./access-db";
import { ApiError } from "./config";

const codeHash = (code: string) =>
  createHash("sha256").update(code).digest("hex");
function hashEqual(a: string, b: string): boolean {
  const first = Buffer.from(a, "hex"),
    second = Buffer.from(b, "hex");
  return (
    first.length === 32 &&
    second.length === 32 &&
    timingSafeEqual(first, second)
  );
}

export class AccessInvitations {
  constructor(
    private readonly pool: Pick<Pool, "query" | "connect">,
    private readonly secret = process.env.BETTER_AUTH_SECRET || "",
    private readonly makeCode = () => randomBytes(32).toString("base64url"),
    private readonly makeId = randomUUID,
  ) {}
  private emailHash(email: string): string {
    if (this.secret.length < 32)
      throw new ApiError(
        503,
        "Invitation storage is not configured.",
        "INVITATION_UNAVAILABLE",
      );
    return createHmac("sha256", this.secret)
      .update(email.trim().toLowerCase())
      .digest("hex");
  }
  /** Administrative CLI only. No public issuance endpoint exists. */
  async create(email: string, ttlHours = 168) {
    const normalized = email.trim().toLowerCase();
    if (
      normalized.length > 254 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized) ||
      !Number.isInteger(ttlHours) ||
      ttlHours < 1 ||
      ttlHours > 720
    )
      throw new ApiError(
        400,
        "Supply a valid invitation email and a lifetime of 1–720 hours.",
        "INVALID_INVITATION",
      );
    const id = this.makeId(),
      code = this.makeCode();
    const response = await this.pool.query<{ expires_at: Date | string }>(
      "INSERT INTO ns_access_invites (id,code_hash,email_hash,expires_at) VALUES ($1,$2,$3,NOW()+$4::int*INTERVAL '1 hour') RETURNING expires_at",
      [id, codeHash(code), this.emailHash(normalized), ttlHours],
    );
    return {
      id,
      code,
      email: normalized,
      expiresAt: new Date(response.rows[0].expires_at).toISOString(),
    };
  }
  async redeem(user: AccessUser, code: string): Promise<void> {
    if (!/^[A-Za-z0-9_-]{43}$/.test(code) || !user.email)
      throw new ApiError(
        403,
        "This invitation is invalid, expired or belongs to another email.",
        "INVITATION_INVALID",
      );
    const hash = codeHash(code),
      email = this.emailHash(user.email);
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const result = await client.query<{
        id: string;
        code_hash: string;
        email_hash: string;
        used_at: Date | null;
        valid: boolean;
      }>(
        "SELECT id,code_hash,email_hash,used_at,expires_at>NOW() AS valid FROM ns_access_invites WHERE code_hash=$1 FOR UPDATE",
        [hash],
      );
      const invitation = result.rows[0];
      if (
        !invitation ||
        !hashEqual(invitation.code_hash, hash) ||
        !hashEqual(invitation.email_hash, email) ||
        !invitation.valid
      )
        throw new ApiError(
          403,
          "This invitation is invalid, expired or belongs to another email.",
          "INVITATION_INVALID",
        );
      if (invitation.used_at)
        throw new ApiError(
          409,
          "This invitation has already been redeemed.",
          "INVITATION_USED",
        );
      const claimed = await client.query(
        "UPDATE ns_access_invites SET used_at=NOW(),used_by=$2 WHERE id=$1 AND used_at IS NULL RETURNING id",
        [invitation.id, user.id],
      );
      if (!claimed.rows.length)
        throw new ApiError(
          409,
          "This invitation has already been redeemed.",
          "INVITATION_USED",
        );
      await client.query(
        "INSERT INTO ns_ai_members (user_id,invitation_id,active) VALUES ($1,$2,true) ON CONFLICT (user_id) DO UPDATE SET active=true,invitation_id=EXCLUDED.invitation_id,approved_at=NOW()",
        [user.id, invitation.id],
      );
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }
}

export async function createAccessInvitation(email: string, ttlHours?: number) {
  await initializeAccessDatabase();
  return new AccessInvitations(accessPool()).create(email, ttlHours);
}
export async function redeemAccessInvitation(user: AccessUser, code: string) {
  await initializeAccessDatabase();
  return new AccessInvitations(accessPool()).redeem(user, code);
}
