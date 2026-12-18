#!/usr/bin/env node
/** Explicit account integration checks. No model, n8n workflow or Sandbox request is made. */
import { randomBytes, randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { accessPool, initializeAccessDatabase } from "../src/server/access-db";
import { authReadiness, getAuth } from "../src/server/auth";
import {
  bindRunOwner,
  finishAccess,
  getAccessUser,
  isApprovedAccount,
  ownsRun,
  requireUser,
  reserveAccess,
} from "../src/server/access";
import { AccessInvitations } from "../src/server/invitations";

export function loadPrivateEnvironment() {
  const file = resolve(process.cwd(), ".env.local");
  if (!existsSync(file)) return;
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    if (line.trim().startsWith("#") || !line.includes("=")) continue;
    const at = line.indexOf("="),
      key = line.slice(0, at).trim();
    let value = line.slice(at + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    )
      value = value.slice(1, -1);
    if (process.env[key] === undefined) process.env[key] = value;
  }
}
function check(condition: unknown): asserts condition {
  if (!condition) throw new Error("Account canary assertion failed");
}
function cookies(response: Response) {
  return response.headers
    .getSetCookie()
    .map((value) => value.split(";", 1)[0])
    .join("; ");
}

/** SELECT-only: it does not call the schema initializer, register accounts or issue invitations. */
export async function checkAccountPreflight() {
  loadPrivateEnvironment();
  const configured = authReadiness();
  if (!configured.database)
    return {
      ...configured,
      databaseReachable: false,
      schemaReady: false,
      mode: "read-only-preflight",
    };
  try {
    const result = await accessPool().query<{
      users: boolean;
      sessions: boolean;
      invites: boolean;
      members: boolean;
      charges: boolean;
    }>(
      "SELECT to_regclass('ns_auth_users') IS NOT NULL AS users,to_regclass('ns_auth_sessions') IS NOT NULL AS sessions,to_regclass('ns_access_invites') IS NOT NULL AS invites,to_regclass('ns_ai_members') IS NOT NULL AS members,to_regclass('ns_access_charges') IS NOT NULL AS charges",
    );
    return {
      ...configured,
      databaseReachable: true,
      schemaReady: Object.values(result.rows[0]).every(Boolean),
      mode: "read-only-preflight",
    };
  } catch {
    return {
      ...configured,
      databaseReachable: false,
      schemaReady: false,
      mode: "read-only-preflight",
    };
  }
}

/** Creates only uniquely named synthetic accounts/invites and non-provider quota records, then removes that exact cohort. */
export async function runAccountCanary() {
  loadPrivateEnvironment();
  const auth = getAuth();
  if (!auth) throw new Error("Account configuration is incomplete");
  const tag = randomUUID(),
    emails = [
      `nightshift-canary-${tag}-a@example.invalid`,
      `nightshift-canary-${tag}-b@example.invalid`,
    ];
  const invitationIds: string[] = [];
  let cleanup = false;
  const origin = new URL(process.env.BETTER_AUTH_URL || process.env.APP_URL!)
    .origin;
  const request = (path: string, cookie = "", body?: unknown) =>
    new Request(origin + path, {
      method: body === undefined ? "GET" : "POST",
      headers: {
        origin,
        ...(cookie ? { cookie } : {}),
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  const accounts: {
    id: string;
    email: string;
    password: string;
    cookie: string;
  }[] = [];
  try {
    await initializeAccessDatabase();
    for (const email of emails) {
      const password = randomBytes(32).toString("base64url");
      const response = await auth.handler(
        request("/api/auth/sign-up/email", "", {
          name: "Synthetic account canary",
          email,
          password,
        }),
      );
      check(response.ok);
      const body = (await response.json()) as {
        user?: { id?: string; emailVerified?: boolean };
      };
      check(body.user?.id && body.user.emailVerified === false);
      const cookie = cookies(response);
      check(cookie);
      const account = { id: body.user.id, email, password, cookie };
      accounts.push(account);
      const logout = await auth.handler(
        request("/api/auth/sign-out", cookie, {}),
      );
      check(logout.ok);
      check((await getAccessUser(request("/api/access", cookie))) === null);
      const login = await auth.handler(
        request("/api/auth/sign-in/email", "", { email, password }),
      );
      check(login.ok);
      account.cookie = cookies(login);
      check(account.cookie);
      const current = await getAccessUser(
        request("/api/access", account.cookie),
      );
      check(current?.id === account.id);
      check(!(await isApprovedAccount(account.id)));
      let blocked = false;
      try {
        await requireUser(request("/api/access", account.cookie));
      } catch (error) {
        blocked = Boolean(
          error &&
          typeof error === "object" &&
          "code" in error &&
          error.code === "INVITATION_REQUIRED",
        );
      }
      check(blocked);
      const hash = await accessPool().query<{ password: string }>(
        "SELECT password FROM ns_auth_accounts WHERE user_id=$1 AND provider_id='credential'",
        [account.id],
      );
      check(
        hash.rows.length === 1 &&
          hash.rows[0].password &&
          hash.rows[0].password !== password,
      );
    }
    for (let i = 0; i < accounts.length; i++) {
      const account = accounts[i],
        id = randomUUID();
      invitationIds.push(id);
      const invitation = await new AccessInvitations(
        accessPool(),
        process.env.BETTER_AUTH_SECRET!,
        undefined,
        () => id,
      ).create(account.email, 1);
      const owner = await getAccessUser(request("/api/access", account.cookie));
      check(owner);
      if (i === 0) {
        const other = await getAccessUser(
          request("/api/access", accounts[1].cookie),
        );
        check(other);
        let denied = false;
        try {
          await new AccessInvitations(accessPool()).redeem(
            other,
            invitation.code,
          );
        } catch (error) {
          denied = Boolean(
            error &&
            typeof error === "object" &&
            "code" in error &&
            error.code === "INVITATION_INVALID",
          );
        }
        check(denied);
      }
      await new AccessInvitations(accessPool()).redeem(owner, invitation.code);
      check(await isApprovedAccount(owner.id));
      let replayDenied = false;
      try {
        await new AccessInvitations(accessPool()).redeem(
          owner,
          invitation.code,
        );
      } catch (error) {
        replayDenied = Boolean(
          error &&
          typeof error === "object" &&
          "code" in error &&
          error.code === "INVITATION_USED",
        );
      }
      check(replayDenied);
    }
    const runId = randomUUID(),
      key = `account-canary:${tag}`;
    const starts = await Promise.all([
      reserveAccess({
        userId: accounts[0].id,
        resource: "connected",
        key,
        runId,
      }),
      reserveAccess({
        userId: accounts[0].id,
        resource: "connected",
        key,
        runId,
      }),
    ]);
    check(
      starts.filter((x) => !x.reused).length === 1 &&
        starts[0].id === starts[1].id,
    );
    check(await ownsRun(runId, accounts[0].id));
    check(!(await ownsRun(runId, accounts[1].id)));
    await finishAccess(starts[0].id, "completed");
    for (const account of accounts) {
      const response = await auth.handler(
        request("/api/auth/sign-out", account.cookie, {}),
      );
      check(response.ok);
      check(
        (await getAccessUser(request("/api/access", account.cookie))) === null,
      );
    }
  } finally {
    const client = await accessPool().connect();
    try {
      await client.query("BEGIN");
      const users = await client.query<{ id: string }>(
        "SELECT id FROM ns_auth_users WHERE email=ANY($1::text[])",
        [emails],
      );
      const ids = users.rows.map((row) => row.id);
      await client.query(
        "DELETE FROM ns_access_charges WHERE user_id=ANY($1::text[])",
        [ids],
      );
      await client.query(
        "DELETE FROM ns_access_reservations WHERE user_id=ANY($1::text[])",
        [ids],
      );
      await client.query(
        "DELETE FROM ns_run_owners WHERE user_id=ANY($1::text[])",
        [ids],
      );
      await client.query("DELETE FROM ns_auth_users WHERE id=ANY($1::text[])", [
        ids,
      ]);
      await client.query(
        "DELETE FROM ns_access_invites WHERE id=ANY($1::text[])",
        [invitationIds],
      );
      await client.query("COMMIT");
      cleanup = true;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }
  return {
    passed: true,
    mode: "account-database-canary",
    syntheticAccounts: 2,
    passwordHashesChecked: 2,
    signIns: 2,
    singleUseInvitations: 2,
    privateOwnership: true,
    atomicDuplicateAdmission: true,
    emailVerificationClaimed: false,
    providerCalls: 0,
    cleanup,
  };
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  if (process.argv.includes("--help"))
    console.log(
      "Usage: node --import tsx scripts/check-account-access.ts --check | --canary\n--check is SELECT-only. --canary registers two synthetic accounts, checks invitation/ownership/quota behavior, then cleans only its own records. No model or Sandbox calls.",
    );
  else
    try {
      const report = process.argv.includes("--canary")
        ? await runAccountCanary()
        : await checkAccountPreflight();
      console.log(JSON.stringify(report));
      if (
        "passed" in report
          ? !report.passed
          : !report.databaseReachable || !report.schemaReady
      )
        process.exitCode = 1;
    } catch {
      console.error(
        JSON.stringify({
          passed: false,
          mode: process.argv.includes("--canary")
            ? "account-database-canary"
            : "read-only-preflight",
          error:
            "Account check could not complete. No credentials, passwords, invite codes or SQL were printed.",
        }),
      );
      process.exitCode = 1;
    } finally {
      if (process.env.DATABASE_URL) await accessPool().end();
    }
}
