import { z } from "zod";
import { IsolationError, type IsolationConfig } from "./config";
import type {
  IsolationQuotaState,
  IsolationQuotaStore,
  QuotaSnapshot,
} from "./quota";

export const QUOTA_KEY = "nightshift-paradox-quota-v1";
const verification = z.object({
  provider: z.literal("Vercel Sandbox"),
  status: z.enum(["passed", "failed"]),
  scenario: z.enum(["payments", "cache"]),
  seed: z.number().int().min(0).max(0xffffffff),
  modelVersion: z.string().min(1).max(128),
  oracleVersion: z.string().min(1).max(128),
  runtimeVersion: z.string().min(1).max(128),
  configurationHash: z.string().regex(/^[a-f0-9]{64}$/),
  sourceHashes: z.record(z.string(), z.string().regex(/^[a-f0-9]{64}$/)),
  completedAt: z.iso.datetime(),
  sandboxId: z.string().min(1).max(200),
  exitCode: z.number().int(),
  complete: z.boolean(),
  testsPassed: z.number().int().min(0).max(10_000),
  testsFailed: z.number().int().min(0).max(10_000),
  stdout: z.string().max(8_000),
  scope: z.literal("isolated-reference-execution"),
});
const schema = z
  .object({
    version: z.literal(1),
    day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    used: z.number().int().min(0).max(2),
    active: z
      .object({
        id: z.string().uuid(),
        key: z.string().regex(/^[a-f0-9]{64}$/),
        expiresAt: z.iso.datetime(),
      })
      .optional(),
    results: z
      .array(
        z.object({
          key: z.string().regex(/^[a-f0-9]{64}$/),
          at: z.iso.datetime(),
          verification: verification.optional(),
          error: z.string().max(300).optional(),
        }),
      )
      .max(8),
  })
  .strict();

export class N8nIsolationQuotaStore implements IsolationQuotaStore {
  constructor(
    private readonly config: IsolationConfig,
    private readonly fetcher: typeof fetch = fetch,
  ) {}
  private async request(
    path: string,
    init: RequestInit = {},
  ): Promise<unknown> {
    if (!this.config.tableId || !this.config.n8nOrigin || !this.config.apiKey)
      throw new IsolationError(
        503,
        "ISOLATION_STORAGE_NOT_READY",
        "Isolated verification storage is not configured yet.",
      );
    let response: Response;
    try {
      response = await this.fetcher(
        `${this.config.n8nOrigin}/api/v1/data-tables/${encodeURIComponent(this.config.tableId)}/rows${path}`,
        {
          ...init,
          headers: {
            "X-N8N-API-KEY": this.config.apiKey,
            "Content-Type": "application/json",
            Accept: "application/json",
          },
          cache: "no-store",
          redirect: "error",
          signal: AbortSignal.timeout(12_000),
        },
      );
    } catch {
      throw new IsolationError(
        502,
        "ISOLATION_STORAGE_UNAVAILABLE",
        "Isolated verification storage is temporarily unavailable.",
      );
    }
    if (!response.ok)
      throw new IsolationError(
        502,
        "ISOLATION_STORAGE_UNAVAILABLE",
        "Isolated verification storage is temporarily unavailable.",
      );
    if (response.status === 204) return null;
    try {
      return await response.json();
    } catch {
      throw new IsolationError(
        502,
        "ISOLATION_STORAGE_INVALID",
        "Isolated verification storage returned an unreadable result.",
      );
    }
  }
  async read(): Promise<QuotaSnapshot> {
    const filter = {
      type: "and",
      filters: [{ columnName: "key", condition: "eq", value: QUOTA_KEY }],
    };
    const query = new URLSearchParams({
      limit: "2",
      filter: JSON.stringify(filter),
    });
    const payload = await this.request(`?${query}`);
    const rows = Array.isArray(payload)
      ? payload
      : (payload as { data?: unknown[] })?.data;
    if (!Array.isArray(rows) || rows.length !== 1)
      throw new IsolationError(
        503,
        "ISOLATION_STORAGE_NOT_BOOTSTRAPPED",
        "Isolated verification storage needs its singleton quota record before use.",
      );
    const row = rows[0] as { key?: unknown; payload?: unknown };
    if (
      row.key !== QUOTA_KEY ||
      typeof row.payload !== "string" ||
      row.payload.length > 100_000
    )
      throw new IsolationError(
        502,
        "ISOLATION_STORAGE_INVALID",
        "The isolated verification quota record is not valid.",
      );
    try {
      return {
        state: schema.parse(JSON.parse(row.payload)) as IsolationQuotaState,
        revision: row.payload,
      };
    } catch {
      throw new IsolationError(
        502,
        "ISOLATION_STORAGE_INVALID",
        "The isolated verification quota record is not valid.",
      );
    }
  }
  async replace(
    previous: QuotaSnapshot,
    state: IsolationQuotaState,
  ): Promise<boolean> {
    const payload = JSON.stringify(schema.parse(state));
    await this.request("/update", {
      method: "PATCH",
      body: JSON.stringify({
        filter: {
          type: "and",
          filters: [
            { columnName: "key", condition: "eq", value: QUOTA_KEY },
            {
              columnName: "payload",
              condition: "eq",
              value: previous.revision,
            },
          ],
        },
        data: { key: QUOTA_KEY, payload },
        returnData: true,
      }),
    });
    return (await this.read()).revision === payload;
  }
}
