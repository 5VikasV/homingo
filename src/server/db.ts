import { neon } from "@neondatabase/serverless";
import { ApiError } from "./config";

export function database() {
  if (!process.env.DATABASE_URL)
    throw new ApiError(
      503,
      "The live database is not connected.",
      "DATABASE_UNAVAILABLE",
    );
  return neon(process.env.DATABASE_URL);
}

let initialized: Promise<void> | undefined;
export async function initializeDatabase() {
  if (!initialized)
    initialized = (async () => {
      const sql = database();
      await sql`CREATE TABLE IF NOT EXISTS ns_runs (id text PRIMARY KEY, owner_hash text NOT NULL, share_hash text NOT NULL, data jsonb NOT NULL, sandbox_id text, sandbox_url text, expires_at timestamptz NOT NULL, workflow_id text)`;
      await sql`CREATE TABLE IF NOT EXISTS ns_quota (id text PRIMARY KEY, day date NOT NULL DEFAULT CURRENT_DATE, used integer NOT NULL DEFAULT 0, active_run text, active_until timestamptz)`;
      await sql`INSERT INTO ns_quota (id) VALUES ('global') ON CONFLICT DO NOTHING`;
      await sql`CREATE TABLE IF NOT EXISTS ns_branches (id text PRIMARY KEY, run_id text NOT NULL REFERENCES ns_runs(id), token_hash text NOT NULL, data jsonb NOT NULL, requests integer NOT NULL DEFAULT 0, expires_at timestamptz NOT NULL)`;
      await sql`CREATE TABLE IF NOT EXISTS ns_charges (id text PRIMARY KEY, branch_id text NOT NULL REFERENCES ns_branches(id), idem_key text NOT NULL, tenant text NOT NULL, order_id text NOT NULL, amount integer NOT NULL, UNIQUE(branch_id, idem_key))`;
      await sql`CREATE TABLE IF NOT EXISTS ns_deliveries (branch_id text NOT NULL REFERENCES ns_branches(id), operation text NOT NULL, calls integer NOT NULL DEFAULT 1, PRIMARY KEY(branch_id, operation))`;
      await sql`CREATE TABLE IF NOT EXISTS ns_operations (run_id text NOT NULL REFERENCES ns_runs(id), operation text NOT NULL, result jsonb, PRIMARY KEY(run_id, operation))`;
    })().catch((error) => {
      initialized = undefined;
      throw error;
    });
  return initialized;
}
