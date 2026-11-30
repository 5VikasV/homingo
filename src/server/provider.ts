import { randomUUID } from "node:crypto";
import type { ScenarioId } from "@/lib/types";
import {
  generatePaymentCases,
  generateCacheCases,
  type PaymentCase,
  type CacheCase,
} from "@/lib/workload";
import { database } from "./db";
import { ApiError } from "./config";
import { digest, secret, equalSecret } from "./http";

export interface BranchData {
  scenario: ScenarioId;
  seed: number;
  healthy: boolean;
  sourceHash: string;
  payments: PaymentCase[];
  catalog: CacheCase[];
}
export async function createBranch(
  runId: string,
  id: string,
  data: BranchData,
) {
  const token = secret();
  await database()`INSERT INTO ns_branches (id,run_id,token_hash,data,expires_at) VALUES (${id},${runId},${digest(token)},${JSON.stringify(data)}::jsonb,NOW()+INTERVAL '8 minutes') ON CONFLICT DO NOTHING`;
  return token;
}
export function branchCases(
  scenario: ScenarioId,
  seed: number,
  holdout: boolean,
  healthy: boolean,
  sourceHash: string,
): BranchData {
  return {
    scenario,
    seed,
    healthy,
    sourceHash,
    payments:
      scenario === "payments" ? generatePaymentCases(seed, holdout) : [],
    catalog: scenario === "cache" ? generateCacheCases(seed, holdout) : [],
  };
}

/** The trusted provider does not accept an amount, tenant or order identity from patched code. */
export async function providerOperation(
  input: { branchId: string; caseId: string; key?: string },
  bearer: string,
) {
  const sql = database();
  const rows =
    await sql`SELECT token_hash,data,expires_at FROM ns_branches WHERE id=${input.branchId}`;
  const row = rows[0];
  if (!row || !equalSecret(String(row.token_hash), digest(bearer)))
    throw new ApiError(403, "Invalid branch capability.");
  if (new Date(String(row.expires_at)).getTime() < Date.now())
    throw new ApiError(410, "Branch expired.");
  const budget =
    await sql`UPDATE ns_branches SET requests=requests+1 WHERE id=${input.branchId} AND requests<200 RETURNING requests`;
  if (!budget[0])
    throw new ApiError(429, "Branch request allowance exhausted.");
  const data = row.data as BranchData;
  if (data.scenario === "cache") {
    const item = data.catalog.find((value) => value.id === input.caseId);
    if (!item)
      throw new ApiError(
        404,
        "Catalog request is outside this branch's workload.",
      );
    return {
      status: 200,
      delayMs: 0,
      body: {
        amount: item.expectedAmount,
        tenant: item.tenant,
        currency: item.currency,
        version: item.version,
      },
    };
  }
  const item = data.payments.find((value) => value.id === input.caseId);
  if (!item || !input.key || input.key.length > 512)
    throw new ApiError(400, "Invalid payment request.");
  const operation = JSON.stringify([item.tenant, item.orderId]);
  // PostgreSQL uniqueness provides atomic idempotency even under concurrent retries.
  const charge =
    await sql`INSERT INTO ns_charges (id,branch_id,idem_key,tenant,order_id,amount) VALUES (${randomUUID()},${input.branchId},${input.key},${item.tenant},${item.orderId},${item.amount}) ON CONFLICT (branch_id,idem_key) DO UPDATE SET idem_key=EXCLUDED.idem_key RETURNING id,amount,tenant,order_id`;
  const delivery =
    await sql`INSERT INTO ns_deliveries (branch_id,operation) VALUES (${input.branchId},${operation}) ON CONFLICT (branch_id,operation) DO UPDATE SET calls=ns_deliveries.calls+1 RETURNING calls`;
  const first = Number(delivery[0]?.calls) === 1;
  // The underlying charge is already durable before gateway acknowledgement loss.
  if (!data.healthy && first && item.fault === "lost_ack")
    return {
      status: 504,
      delayMs: 0,
      body: { error: "The gateway did not acknowledge the payment outcome." },
    };
  return {
    status: 200,
    delayMs: !data.healthy && first && item.fault === "slow_ack" ? 1_400 : 0,
    body: {
      id: charge[0].id,
      amount: Number(charge[0].amount),
      tenant: charge[0].tenant,
      orderId: charge[0].order_id,
    },
  };
}
