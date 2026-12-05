import {
  CONNECTED_STEPS,
  type ConnectedInvestigation,
} from "@/lib/connected/types";
import { ConnectedError } from "./errors";
import { connectedConfig, type ConnectedConfig } from "./config";

export interface StoredInvestigation {
  record: ConnectedInvestigation;
  revision: string;
}
export interface InvestigationStore {
  get(id: string): Promise<StoredInvestigation | null>;
  list(since?: string): Promise<StoredInvestigation[]>;
  insert(record: ConnectedInvestigation): Promise<StoredInvestigation>;
  replace(
    previous: StoredInvestigation,
    record: ConnectedInvestigation,
  ): Promise<StoredInvestigation | null>;
}

const rowValues = (record: ConnectedInvestigation) => ({
  runId: record.id,
  scenario: record.scenario,
  seed: String(record.seed),
  stage: record.stage,
  status: record.status,
  payload: JSON.stringify(record),
});
const filter = (
  conditions: { columnName: string; condition: string; value: string }[],
) => ({ type: "and", filters: conditions });

const object = (value: unknown): value is Record<string, unknown> =>
  Boolean(value && typeof value === "object" && !Array.isArray(value));
const checks = (value: unknown) =>
  Array.isArray(value) &&
  value.length <= 32 &&
  value.every(
    (check) =>
      object(check) &&
      typeof check.id === "string" &&
      typeof check.label === "string" &&
      typeof check.detail === "string" &&
      typeof check.passed === "boolean",
  );
const resultShape = (value: unknown, summary = false) =>
  object(value) &&
  checks(value.checks) &&
  typeof value.passed === "boolean" &&
  typeof value.sourceHash === "string" &&
  typeof value.scenario === "string" &&
  Number.isSafeInteger(value.seed) &&
  typeof value.caseCount === "number" &&
  (summary ||
    (Array.isArray(value.transactions) &&
      value.transactions.every(
        (row) =>
          object(row) &&
          typeof row.id === "string" &&
          typeof row.tenant === "string" &&
          typeof row.amount === "number" &&
          typeof row.expectedAmount === "number" &&
          typeof row.charges === "number",
      ) &&
      Array.isArray(value.evidence) &&
      value.evidence.every(
        (item) =>
          object(item) &&
          typeof item.id === "string" &&
          typeof item.message === "string" &&
          typeof item.level === "string",
      )));
const suiteShape = (value: unknown) =>
  object(value) &&
  typeof value.id === "string" &&
  Array.isArray(value.requests) &&
  value.requests.length <= 256 &&
  value.requests.every(
    (item) =>
      object(item) &&
      typeof item.id === "string" &&
      typeof item.tenant === "string" &&
      typeof item.currency === "string",
  ) &&
  Array.isArray(value.conditions) &&
  object(value.initial) &&
  Array.isArray(value.initial.catalog) &&
  Array.isArray(value.initial.warmCache) &&
  object(value.faults);
const campaignShape = (value: unknown) =>
  object(value) &&
  Array.isArray(value.cells) &&
  value.cells.length <= 32 &&
  value.cells.every(
    (cell) =>
      object(cell) &&
      typeof cell.id === "string" &&
      typeof cell.label === "string" &&
      typeof cell.row === "number" &&
      typeof cell.column === "number" &&
      suiteShape(cell.suite) &&
      resultShape(cell.result, true),
  );

function nestedShape(record: ConnectedInvestigation) {
  if (
    !record.events.every(
      (item) =>
        object(item) &&
        typeof item.id === "string" &&
        typeof item.at === "string" &&
        typeof item.label === "string" &&
        typeof item.detail === "string" &&
        ["queued", ...CONNECTED_STEPS].includes(item.stage) &&
        ["started", "completed", "failed", "cancelled"].includes(item.status),
    )
  )
    return false;
  for (const value of [record.incident, record.candidate, record.verification])
    if (value !== undefined && !resultShape(value)) return false;
  for (const value of [record.candidateCampaign, record.strengthenedCampaign])
    if (value !== undefined && !campaignShape(value)) return false;
  if (
    record.witness &&
    (!suiteShape(record.witness.suite) ||
      !resultShape(record.witness.before) ||
      !resultShape(record.witness.after) ||
      !Array.isArray(record.witness.policy?.identityFields) ||
      !Array.isArray(record.witness.repairPolicy?.identityFields) ||
      typeof record.witness.invariantId !== "string" ||
      typeof record.witness.invariantLabel !== "string")
  )
    return false;
  if (
    record.research &&
    (!Array.isArray(record.research.sources) ||
      !record.research.sources.length ||
      record.research.sources.length > 6 ||
      !record.research.sources.every(
        (source) =>
          object(source) &&
          typeof source.url === "string" &&
          source.url.startsWith("https://") &&
          typeof source.title === "string" &&
          typeof source.retrievedAt === "string",
      ) ||
      record.research.provider !== "Olostep" ||
      record.research.kind !== "external-context" ||
      typeof record.research.hypothesis !== "string" ||
      typeof record.research.recommendation !== "string" ||
      typeof record.research.caveat !== "string" ||
      typeof record.research.query !== "string")
  )
    return false;
  return true;
}

function parseRow(value: unknown): StoredInvestigation | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  if (typeof row.payload !== "string" || row.payload.length > 1_500_000)
    return null;
  try {
    const record = JSON.parse(row.payload) as ConnectedInvestigation;
    if (
      record.version !== 1 ||
      record.id !== row.runId ||
      !/^[a-f0-9-]{36}$/.test(record.id) ||
      !["payments", "cache"].includes(record.scenario) ||
      !Number.isSafeInteger(record.seed) ||
      !Array.isArray(record.events) ||
      record.events.length > 64 ||
      !Number.isFinite(Date.parse(record.createdAt)) ||
      !Number.isFinite(Date.parse(record.updatedAt)) ||
      !["queued", ...CONNECTED_STEPS].includes(record.stage) ||
      !["queued", "running", "completed", "failed", "cancelled"].includes(
        record.status,
      ) ||
      (record.orchestration !== undefined &&
        !["n8n-cloud", "server-canary"].includes(record.orchestration)) ||
      !nestedShape(record)
    )
      return null;
    return { record, revision: row.payload };
  } catch {
    return null;
  }
}

export class N8nInvestigationStore implements InvestigationStore {
  constructor(
    private config: ConnectedConfig = connectedConfig(),
    private fetcher: typeof fetch = fetch,
  ) {}

  private async request(
    path: string,
    init: RequestInit = {},
  ): Promise<unknown> {
    if (!this.config.n8nOrigin || !this.config.apiKey || !this.config.tableId)
      throw new ConnectedError(
        503,
        "STORAGE_NOT_READY",
        "Connected incident history is not configured yet.",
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
      throw new ConnectedError(
        502,
        "STORAGE_UNAVAILABLE",
        "Connected incident history is temporarily unavailable.",
      );
    }
    if (!response.ok)
      throw new ConnectedError(
        502,
        "STORAGE_UNAVAILABLE",
        "Connected incident history is temporarily unavailable.",
      );
    if (response.status === 204) return null;
    try {
      return await response.json();
    } catch {
      throw new ConnectedError(
        502,
        "STORAGE_RESPONSE_INVALID",
        "Connected incident history returned an unreadable response.",
      );
    }
  }

  private async rows(
    conditions: { columnName: string; condition: string; value: string }[],
    limit = 250,
  ): Promise<StoredInvestigation[]> {
    const records: StoredInvestigation[] = [];
    let cursor = "";
    for (let page = 0; page < 4; page++) {
      const query = new URLSearchParams({
        limit: String(Math.min(limit - records.length, 250)),
        sortBy: "id:desc",
        filter: JSON.stringify(filter(conditions)),
      });
      if (cursor) query.set("cursor", cursor);
      const payload = (await this.request(`?${query}`)) as {
        data?: unknown[];
        nextCursor?: string;
      };
      const data = Array.isArray(payload) ? payload : payload?.data;
      if (!Array.isArray(data))
        throw new ConnectedError(
          502,
          "STORAGE_RESPONSE_INVALID",
          "Connected incident history returned an unreadable response.",
        );
      for (const row of data) {
        const item = parseRow(row);
        if (item) records.push(item);
      }
      cursor =
        !Array.isArray(payload) && typeof payload.nextCursor === "string"
          ? payload.nextCursor
          : "";
      if (!cursor || records.length >= limit) break;
    }
    return records
      .slice(0, limit)
      .sort((a, b) => b.record.createdAt.localeCompare(a.record.createdAt));
  }

  async get(id: string) {
    return (
      (
        await this.rows(
          [{ columnName: "runId", condition: "eq", value: id }],
          2,
        )
      )[0] ?? null
    );
  }
  async list(since?: string) {
    const cutoff = since ? new Date(since) : null;
    if (cutoff && !Number.isFinite(cutoff.getTime()))
      throw new ConnectedError(
        400,
        "INVALID_TIMESTAMP",
        "The incident history cutoff is not valid.",
      );
    // n8n's system timestamps may use a space separator. Comparing them with an
    // ISO timestamp containing T can omit the entire same-day result set.
    // Query the UTC date broadly, then enforce the precise instant on payloads.
    const records = await this.rows(
      cutoff
        ? [
            {
              columnName: "createdAt",
              condition: "gte",
              value: cutoff.toISOString().slice(0, 10),
            },
          ]
        : [],
      250,
    );
    return cutoff
      ? records.filter(
          (item) => Date.parse(item.record.createdAt) >= cutoff.getTime(),
        )
      : records;
  }

  async insert(record: ConnectedInvestigation): Promise<StoredInvestigation> {
    await this.request("", {
      method: "POST",
      body: JSON.stringify({ data: [rowValues(record)], returnType: "all" }),
    });
    const stored = await this.get(record.id);
    if (!stored)
      throw new ConnectedError(
        502,
        "STORAGE_WRITE_FAILED",
        "The incident could not be saved.",
      );
    return stored;
  }

  async replace(
    previous: StoredInvestigation,
    record: ConnectedInvestigation,
  ): Promise<StoredInvestigation | null> {
    await this.request("/update", {
      method: "PATCH",
      body: JSON.stringify({
        filter: filter([
          { columnName: "runId", condition: "eq", value: record.id },
          { columnName: "payload", condition: "eq", value: previous.revision },
        ]),
        data: rowValues(record),
        returnData: true,
      }),
    });
    const latest = await this.get(record.id);
    return latest?.revision === JSON.stringify(record) ? latest : null;
  }
}
