import { randomUUID } from "node:crypto";
import { accessPool, initializeAccessDatabase } from "../access-db";
import { AI_LIMITS, AI_MODEL, AiRepairError } from "./config";
import type { AiRepairRun, AiModelAttempt } from "@/lib/ai-repair/run-types";
import type { RepairExample, RepairFixture } from "@/lib/ai-repair/types";
export type AiAction =
  | "prepare"
  | "baseline"
  | "model"
  | "inspect"
  | "experiment"
  | "patch"
  | "freeze"
  | "certify"
  | "finalize"
  | "done";
export interface StepDescriptor {
  runId: string;
  action: AiAction;
  revision: number;
  status: string;
}
export interface StoredAiRun {
  run: AiRepairRun;
  ownerId: string;
  reservationId: string;
  revision: number;
  private: {
    inputHash?: string;
    nextAction: AiAction;
    training: RepairFixture[];
    validationExamples?: RepairExample[];
    fixtureGeneratorVersion?: 1 | 2;
    finalFixtures: RepairFixture[];
    conversation: Record<string, unknown>[];
    pendingTool?: {
      id: string;
      name: string;
      arguments: Record<string, unknown>;
    };
    sandboxId?: string;
    candidateFrozenHash?: string;
  };
}
let initialization: Promise<void> | undefined;
export function initializeAiDatabase() {
  return (initialization ??= (async () => {
    await initializeAccessDatabase();
    const pool = accessPool();
    await pool.query(
      `CREATE TABLE IF NOT EXISTS ns_ai_runs (id text PRIMARY KEY, owner_id text NOT NULL, reservation_id text NOT NULL, revision integer NOT NULL DEFAULT 0, status text NOT NULL, data jsonb NOT NULL, workflow_execution_id text, lease_token text, lease_until timestamptz, created_at timestamptz NOT NULL DEFAULT NOW(), updated_at timestamptz NOT NULL DEFAULT NOW())`,
    );
    await pool.query(
      `CREATE TABLE IF NOT EXISTS ns_ai_shares (token_hash text PRIMARY KEY, run_id text NOT NULL REFERENCES ns_ai_runs(id), expires_at timestamptz NOT NULL, created_at timestamptz NOT NULL DEFAULT NOW())`,
    );
    await pool.query(
      `CREATE INDEX IF NOT EXISTS ns_ai_runs_owner_idx ON ns_ai_runs(owner_id,created_at DESC)`,
    );
    await pool.query(
      `CREATE TABLE IF NOT EXISTS ns_ai_operations (run_id text NOT NULL REFERENCES ns_ai_runs(id), operation text NOT NULL, result jsonb NOT NULL, PRIMARY KEY(run_id,operation))`,
    );
    await pool.query(
      `CREATE TABLE IF NOT EXISTS ns_ai_model_budget (id text PRIMARY KEY, charged_micros bigint NOT NULL DEFAULT 0)`,
    );
    await pool.query(
      `INSERT INTO ns_ai_model_budget(id) VALUES('validation-v1') ON CONFLICT DO NOTHING`,
    );
    await pool.query(
      `CREATE TABLE IF NOT EXISTS ns_ai_model_attempts (id text PRIMARY KEY, run_id text NOT NULL REFERENCES ns_ai_runs(id), data jsonb NOT NULL, charged_micros bigint NOT NULL)`,
    );
  })().catch((e) => {
    initialization = undefined;
    throw e;
  }));
}
export function descriptor(record: StoredAiRun): StepDescriptor {
  return {
    runId: record.run.id,
    action: record.private.nextAction,
    revision: record.revision,
    status: record.run.status,
  };
}
export class AiRunStore {
  async create(record: StoredAiRun) {
    await initializeAiDatabase();
    await accessPool().query(
      "INSERT INTO ns_ai_runs(id,owner_id,reservation_id,status,data) VALUES($1,$2,$3,$4,$5::jsonb) ON CONFLICT(id) DO NOTHING",
      [
        record.run.id,
        record.ownerId,
        record.reservationId,
        record.run.status,
        JSON.stringify(record),
      ],
    );
    return this.read(record.run.id, record.ownerId);
  }
  async read(id: string, ownerId?: string): Promise<StoredAiRun> {
    await initializeAiDatabase();
    const result = await accessPool().query(
      "SELECT data,revision FROM ns_ai_runs WHERE id=$1" +
        (ownerId ? " AND owner_id=$2" : ""),
      ownerId ? [id, ownerId] : [id],
    );
    if (!result.rows[0])
      throw new AiRepairError(404, "Investigation not found.", "NOT_FOUND");
    return { ...result.rows[0].data, revision: result.rows[0].revision };
  }
  async list(ownerId: string) {
    await initializeAiDatabase();
    const result = await accessPool().query(
      "SELECT data,revision FROM ns_ai_runs WHERE owner_id=$1 ORDER BY created_at DESC LIMIT 20",
      [ownerId],
    );
    return result.rows.map(
      (r) => ({ ...r.data, revision: r.revision }) as StoredAiRun,
    );
  }
  async claim(
    id: string,
    action: AiAction,
    revision: number,
  ): Promise<
    { record: StoredAiRun; lease: string } | { cached: StepDescriptor }
  > {
    await initializeAiDatabase();
    const c = await accessPool().connect();
    try {
      await c.query("BEGIN");
      const old = await c.query(
        "SELECT result FROM ns_ai_operations WHERE run_id=$1 AND operation=$2",
        [id, `${revision}:${action}`],
      );
      if (old.rows[0]) {
        await c.query("COMMIT");
        return { cached: old.rows[0].result };
      }
      const q = await c.query(
        "SELECT data,revision,lease_token,lease_until FROM ns_ai_runs WHERE id=$1 FOR UPDATE",
        [id],
      );
      const row = q.rows[0];
      if (!row) throw new AiRepairError(404, "Investigation not found.");
      const record: StoredAiRun = { ...row.data, revision: row.revision };
      if (
        ["cancelled", "failed", "verified"].includes(record.run.status) ||
        (record.run.status === "rejected" &&
          record.private.nextAction !== "finalize")
      ) {
        await c.query("COMMIT");
        return { cached: { ...descriptor(record), action: "done" } };
      }
      if (row.revision !== revision || record.private.nextAction !== action)
        throw new AiRepairError(
          409,
          "This workflow action is stale.",
          "STALE_ACTION",
        );
      if (
        row.lease_token &&
        (!row.lease_until || new Date(row.lease_until).getTime() <= Date.now())
      )
        throw new AiRepairError(
          410,
          "The interrupted action expired. It cannot be replayed as a fresh paid request.",
          "ACTION_EXPIRED",
        );
      if (row.lease_token) {
        throw new AiRepairError(
          409,
          "This action is already running. A repeated callback cannot spend again.",
          "ACTION_RUNNING",
        );
      }
      if (Date.now() - Date.parse(record.run.createdAt) > AI_LIMITS.runMs)
        throw new AiRepairError(
          410,
          "The investigation reached its execution deadline.",
          "RUN_EXPIRED",
        );
      const lease = randomUUID();
      await c.query(
        "UPDATE ns_ai_runs SET lease_token=$2,lease_until=NOW()+INTERVAL '120 seconds' WHERE id=$1",
        [id, lease],
      );
      await c.query("COMMIT");
      return { record, lease };
    } catch (e) {
      await c.query("ROLLBACK");
      throw e;
    } finally {
      c.release();
    }
  }
  async complete(record: StoredAiRun, lease: string, action: AiAction) {
    const prior = record.revision;
    record.revision++;
    record.run.updatedAt = new Date().toISOString();
    const c = await accessPool().connect();
    try {
      await c.query("BEGIN");
      const q = await c.query(
        "UPDATE ns_ai_runs SET data=$2::jsonb,revision=$3,status=$4,lease_token=NULL,lease_until=NULL,updated_at=NOW() WHERE id=$1 AND revision=$5 AND lease_token=$6 AND status NOT IN ('cancelled','failed') RETURNING id",
        [
          record.run.id,
          JSON.stringify(record),
          record.revision,
          record.run.status,
          prior,
          lease,
        ],
      );
      if (!q.rows.length)
        throw new AiRepairError(
          409,
          "The run changed while this action was executing.",
          "STALE_ACTION",
        );
      const next = descriptor(record);
      await c.query(
        "INSERT INTO ns_ai_operations(run_id,operation,result) VALUES($1,$2,$3::jsonb)",
        [record.run.id, `${prior}:${action}`, JSON.stringify(next)],
      );
      await c.query("COMMIT");
      return next;
    } catch (e) {
      await c.query("ROLLBACK");
      throw e;
    } finally {
      c.release();
    }
  }
  async terminate(
    id: string,
    status: "cancelled" | "failed",
    message: string,
    ownerId?: string,
  ) {
    const c = await accessPool().connect();
    try {
      await c.query("BEGIN");
      const q = await c.query(
        "SELECT data,revision FROM ns_ai_runs WHERE id=$1" +
          (ownerId ? " AND owner_id=$2" : "") +
          " FOR UPDATE",
        ownerId ? [id, ownerId] : [id],
      );
      if (!q.rows[0]) throw new AiRepairError(404, "Investigation not found.");
      const r: StoredAiRun = {
        ...q.rows[0].data,
        revision: q.rows[0].revision,
      };
      if (
        ["verified", "failed", "cancelled"].includes(r.run.status) ||
        (r.run.status === "rejected" && r.private.nextAction === "done")
      ) {
        await c.query("COMMIT");
        return r;
      }
      r.run.status = status;
      r.run.error = message;
      r.run.currentStage = status;
      r.run.updatedAt = new Date().toISOString();
      r.private.nextAction = "done";
      r.revision++;
      r.run.events.push({
        id: randomUUID(),
        at: r.run.updatedAt,
        kind: status,
        title:
          status === "cancelled"
            ? "Investigation stopped"
            : "Investigation interrupted",
        detail: message,
      });
      await c.query(
        "UPDATE ns_ai_runs SET data=$2::jsonb,status=$3,revision=$4,lease_token=NULL,lease_until=NULL,updated_at=NOW() WHERE id=$1",
        [id, JSON.stringify(r), status, r.revision],
      );
      await c.query("COMMIT");
      return r;
    } catch (e) {
      await c.query("ROLLBACK");
      throw e;
    } finally {
      c.release();
    }
  }
  async share(id: string, ownerId: string, tokenHash: string) {
    const record = await this.read(id, ownerId);
    if (record.run.status !== "verified")
      throw new AiRepairError(
        409,
        "Only a verified completed investigation can be published.",
      );
    await accessPool().query(
      "INSERT INTO ns_ai_shares(token_hash,run_id,expires_at) VALUES($1,$2,NOW()+INTERVAL '7 days')",
      [tokenHash, id],
    );
  }
  async shared(tokenHash: string): Promise<StoredAiRun> {
    await initializeAiDatabase();
    const q = await accessPool().query(
      "SELECT r.data,r.revision FROM ns_ai_shares s JOIN ns_ai_runs r ON r.id=s.run_id WHERE s.token_hash=$1 AND s.expires_at>NOW() AND r.status='verified'",
      [tokenHash],
    );
    if (!q.rows[0])
      throw new AiRepairError(404, "Published proof not found.", "NOT_FOUND");
    return { ...q.rows[0].data, revision: q.rows[0].revision };
  }
  async revokeShares(id: string, ownerId: string) {
    await this.read(id, ownerId);
    await accessPool().query("DELETE FROM ns_ai_shares WHERE run_id=$1", [id]);
  }
  async rememberWorkflow(id: string, executionId: string) {
    await accessPool().query(
      "UPDATE ns_ai_runs SET workflow_execution_id=$2 WHERE id=$1 AND (workflow_execution_id IS NULL OR workflow_execution_id=$2)",
      [id, executionId],
    );
  }
  async findByWorkflow(executionId: string): Promise<StoredAiRun> {
    await initializeAiDatabase();
    const q = await accessPool().query(
      "SELECT data,revision FROM ns_ai_runs WHERE workflow_execution_id=$1",
      [executionId],
    );
    if (q.rows.length !== 1)
      throw new AiRepairError(
        404,
        "No investigation matches this workflow execution.",
      );
    return { ...q.rows[0].data, revision: q.rows[0].revision };
  }
  async rememberSandbox(id: string, sandboxId: string): Promise<boolean> {
    const q = await accessPool().query(
      "UPDATE ns_ai_runs SET data=jsonb_set(data,'{private,sandboxId}',to_jsonb($2::text)) WHERE id=$1 AND status='running' AND lease_token IS NOT NULL AND lease_until>NOW() RETURNING id",
      [id, sandboxId],
    );
    return q.rows.length === 1;
  }
  async reserveModel(runId: string): Promise<AiModelAttempt> {
    await initializeAiDatabase();
    const c = await accessPool().connect();
    try {
      await c.query("BEGIN");
      const admitted = await c.query(
        "SELECT id FROM ns_ai_runs WHERE id=$1 AND status='running' AND lease_token IS NOT NULL AND lease_until>NOW() AND data->'private'->>'nextAction'='model' FOR UPDATE",
        [runId],
      );
      if (!admitted.rows.length)
        throw new AiRepairError(
          409,
          "This investigation no longer authorizes a model request.",
          "MODEL_ADMISSION_EXPIRED",
        );
      await c.query(
        "SELECT id FROM ns_ai_model_budget WHERE id='validation-v1' FOR UPDATE",
      );
      const q = await c.query(
        "SELECT COUNT(*)::int AS attempts,COALESCE(SUM(charged_micros),0)::bigint AS spent FROM ns_ai_model_attempts WHERE run_id=$1",
        [runId],
      );
      const total = await c.query(
        "SELECT charged_micros FROM ns_ai_model_budget WHERE id='validation-v1'",
      );
      if (
        q.rows[0].attempts >= AI_LIMITS.attempts ||
        Number(q.rows[0].spent) + AI_LIMITS.attemptMicros >
          AI_LIMITS.perRunMicros ||
        Number(total.rows[0].charged_micros) + AI_LIMITS.attemptMicros >
          AI_LIMITS.totalMicros
      )
        throw new AiRepairError(
          429,
          "The reserved model budget is exhausted. No further request was made.",
          "MODEL_BUDGET_EXHAUSTED",
        );
      const attempt: AiModelAttempt = {
        id: randomUUID(),
        at: new Date().toISOString(),
        provider: "OpenAI",
        model: AI_MODEL,
        inputTokens: 0,
        outputTokens: 0,
        reservedMicros: AI_LIMITS.attemptMicros,
        chargedMicros: AI_LIMITS.attemptMicros,
        status: "reserved",
        toolActions: [],
      };
      await c.query(
        "INSERT INTO ns_ai_model_attempts(id,run_id,data,charged_micros) VALUES($1,$2,$3::jsonb,$4)",
        [attempt.id, runId, JSON.stringify(attempt), attempt.chargedMicros],
      );
      await c.query(
        "UPDATE ns_ai_model_budget SET charged_micros=charged_micros+$1 WHERE id='validation-v1'",
        [attempt.chargedMicros],
      );
      await c.query("COMMIT");
      return attempt;
    } catch (e) {
      await c.query("ROLLBACK");
      throw e;
    } finally {
      c.release();
    }
  }
  async finishModel(attempt: AiModelAttempt) {
    await accessPool().query(
      "UPDATE ns_ai_model_attempts SET data=$2::jsonb WHERE id=$1",
      [attempt.id, JSON.stringify(attempt)],
    );
  }
  async attempts(runId: string): Promise<AiModelAttempt[]> {
    const q = await accessPool().query(
      "SELECT data FROM ns_ai_model_attempts WHERE run_id=$1 ORDER BY data->>'at'",
      [runId],
    );
    return q.rows.map((r) => r.data);
  }
}
