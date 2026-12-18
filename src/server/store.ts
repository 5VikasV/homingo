import { randomUUID } from "node:crypto";
import type { IncidentRun, RunPhase } from "@/lib/types";
import { getSources } from "@/lib/scenarios";
import { database, initializeDatabase } from "./db";
import { ApiError, LIMITS, MODEL } from "./config";
import { digest, secret, equalSecret } from "./http";

export interface StoredRun {
  run: IncidentRun;
  ownerHash: string;
  shareHash: string;
  sandboxId?: string;
  sandboxUrl?: string;
  expiresAt: string;
  workflowId?: string;
}
export async function readRun(id: string): Promise<StoredRun> {
  if (!/^[a-f0-9-]{36}$/.test(id))
    throw new ApiError(404, "Run not found.", "NOT_FOUND");
  await initializeDatabase();
  const rows = await database()`SELECT * FROM ns_runs WHERE id=${id}`;
  if (!rows[0]) throw new ApiError(404, "Run not found.", "NOT_FOUND");
  const row = rows[0];
  return {
    run: row.data as IncidentRun,
    ownerHash: row.owner_hash as string,
    shareHash: row.share_hash as string,
    sandboxId: row.sandbox_id as string | undefined,
    sandboxUrl: row.sandbox_url as string | undefined,
    expiresAt: String(row.expires_at),
    workflowId: row.workflow_id as string | undefined,
  };
}
export async function ownedRun(id: string, hash: string) {
  const value = await readRun(id);
  if (!equalSecret(value.ownerHash, hash))
    throw new ApiError(404, "Run not found.", "NOT_FOUND");
  return value;
}
export async function saveRun(run: IncidentRun) {
  run.updatedAt = new Date().toISOString();
  await database()`UPDATE ns_runs SET data=${JSON.stringify(run)}::jsonb WHERE id=${run.id}`;
}
export function event(
  run: IncidentRun,
  phase: RunPhase,
  title: string,
  detail: string,
  evidenceIds?: string[],
) {
  run.phase = phase;
  run.events.push({
    id: randomUUID(),
    at: new Date().toISOString(),
    phase,
    title,
    detail,
    evidenceIds,
  });
  return run;
}
export async function createRun(
  scenario: IncidentRun["scenario"],
  seed: number,
  ownerHash: string,
) {
  await initializeDatabase();
  const id = randomUUID(),
    share = secret();
  const sql = database();
  const reserved =
    await sql`UPDATE ns_quota SET day=CURRENT_DATE, used=CASE WHEN day=CURRENT_DATE THEN used+1 ELSE 1 END, active_run=${id}, active_until=NOW()+INTERVAL '8 minutes' WHERE id='global' AND (active_run IS NULL OR active_until<NOW()) AND (day<>CURRENT_DATE OR used<${LIMITS.daily}) RETURNING used`;
  if (!reserved[0])
    throw new ApiError(
      429,
      "Live capacity is currently full. Please use the guided lab or try again later.",
      "LIVE_CAPACITY",
    );
  const now = new Date().toISOString();
  const run: IncidentRun = {
    id,
    scenario,
    seed,
    mode: "live",
    phase: "healthy",
    startedAt: now,
    updatedAt: now,
    events: [],
    challenges: [],
    source: getSources(scenario),
    tokenUsage: 0,
    model: MODEL,
  };
  event(
    run,
    "healthy",
    "Live session reserved",
    "Preparing an isolated Node application. No real money or customer data is used.",
  );
  try {
    await sql`INSERT INTO ns_runs (id,owner_hash,share_hash,data,expires_at) VALUES (${id},${ownerHash},${digest(share)},${JSON.stringify(run)}::jsonb,NOW()+INTERVAL '8 minutes')`;
  } catch (error) {
    await releaseRun(id);
    throw error;
  }
  return { run, share };
}
export async function releaseRun(id: string) {
  await database()`UPDATE ns_quota SET active_run=NULL, active_until=NULL WHERE id='global' AND active_run=${id}`;
  const { finishRunAccess } = await import("./access");
  const stored = await readRun(id).catch(() => null);
  await finishRunAccess(
    id,
    stored && ["verified", "expired"].includes(stored.run.phase)
      ? "completed"
      : "failed",
  );
}
export async function abortRun(id: string, detail: string) {
  const { run } = await readRun(id);
  run.error = detail;
  event(run, "escalated", "Live session could not continue", detail);
  try {
    await saveRun(run);
  } finally {
    const { stopSandbox } = await import("./sandbox");
    await stopSandbox(id);
    await releaseRun(id);
  }
  return run;
}
export async function assertNotExpired(stored: StoredRun) {
  if (new Date(stored.expiresAt).getTime() < Date.now())
    throw new ApiError(
      410,
      "This live sandbox session has expired. Its report is still available.",
      "RUN_EXPIRED",
    );
}
export async function claimOperation(runId: string, operation: string) {
  const rows =
    await database()`INSERT INTO ns_operations (run_id,operation) VALUES (${runId},${operation}) ON CONFLICT DO NOTHING RETURNING operation`;
  return Boolean(rows[0]);
}
export async function completedOperation<T>(
  runId: string,
  operation: string,
): Promise<T | null> {
  const rows =
    await database()`SELECT result FROM ns_operations WHERE run_id=${runId} AND operation=${operation}`;
  return (rows[0]?.result as T | null) ?? null;
}
export async function completeOperation(
  runId: string,
  operation: string,
  result: unknown,
) {
  await database()`INSERT INTO ns_operations (run_id,operation,result) VALUES (${runId},${operation},${JSON.stringify(result)}::jsonb) ON CONFLICT (run_id,operation) DO UPDATE SET result=EXCLUDED.result`;
}
