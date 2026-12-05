import nextEnv from "@next/env";
import { readFile, writeFile, chmod } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { initialQuotaState } from "../src/server/paradox/quota";
import { QUOTA_KEY, N8nIsolationQuotaStore } from "../src/server/paradox/store";
import {
  isolationConfig,
  isolationReadiness,
} from "../src/server/paradox/config";

const root = fileURLToPath(new URL("../", import.meta.url));
nextEnv.loadEnvConfig(root, true, { info() {}, error() {} });
const mode = process.argv.slice(2);
class SetupError extends Error {}
interface Table {
  id: string;
  name: string;
  columns?: { name: string; type: string }[];
}

async function api<T>(
  method: string,
  path: string,
  body?: unknown,
): Promise<T> {
  const config = isolationConfig();
  if (!config.n8nOrigin || !config.apiKey)
    throw new SetupError(
      "Configure N8N_BASE_URL and N8N_API_KEY in the ignored .env.local file first.",
    );
  let response: Response;
  try {
    response = await fetch(config.n8nOrigin + "/api/v1" + path, {
      method,
      headers: {
        "X-N8N-API-KEY": config.apiKey,
        Accept: "application/json",
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      redirect: "error",
      signal: AbortSignal.timeout(25_000),
    });
  } catch {
    throw new SetupError(
      "The n8n account could not be reached. No provider credentials were printed.",
    );
  }
  if (!response.ok)
    throw new SetupError(
      `The n8n setup operation returned HTTP ${response.status}. Check data-table permissions.`,
    );
  try {
    return (await response.json()) as T;
  } catch {
    throw new SetupError("The n8n setup operation returned unreadable JSON.");
  }
}

async function saveLocal(tableId: string) {
  const path = root + ".env.local";
  const existing = await readFile(path, "utf8").catch(() => {
    throw new SetupError(
      "Create the ignored .env.local file before provisioning.",
    );
  });
  const lines = existing.split(/\r?\n/);
  const values: Record<string, string> = { N8N_PARADOX_TABLE_ID: tableId };
  if (
    !lines.some((line) =>
      line.startsWith("NIGHTSHIFT_PARADOX_SANDBOX_ENABLED="),
    )
  )
    values.NIGHTSHIFT_PARADOX_SANDBOX_ENABLED = "false";
  for (const [key, value] of Object.entries(values)) {
    const index = lines.findIndex((line) => line.startsWith(key + "="));
    if (index >= 0) lines[index] = key + "=" + value;
    else lines.push(key + "=" + value);
    process.env[key] = value;
  }
  await writeFile(path, lines.join("\n").replace(/\n*$/, "\n"), {
    mode: 0o600,
  });
  await chmod(path, 0o600);
}

async function main() {
  if (mode.length !== 1 || !["--check", "--provision"].includes(mode[0]))
    throw new SetupError(
      "Use --check for read-only storage checks or --provision to create NIGHTSHIFT's separate quota table.",
    );
  let tableId = process.env.N8N_PARADOX_TABLE_ID?.trim();
  if (mode[0] === "--provision") {
    if (!tableId) {
      let cursor = "",
        found: Table | undefined;
      for (let page = 0; page < 4; page++) {
        const query = new URLSearchParams({
          limit: "100",
          ...(cursor ? { cursor } : {}),
        });
        const list = await api<{ data: Table[]; nextCursor?: string }>(
          "GET",
          `/data-tables?${query}`,
        );
        found = list.data.find(
          (table) => table.name === "Nightshift PARADOX isolation",
        );
        if (found || !list.nextCursor) break;
        cursor = list.nextCursor;
      }
      tableId =
        found?.id ??
        (
          await api<Table>("POST", "/data-tables", {
            name: "Nightshift PARADOX isolation",
            columns: [
              { name: "key", type: "string" },
              { name: "payload", type: "string" },
            ],
          })
        ).id;
    }
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(tableId))
      throw new SetupError("The PARADOX table identifier is not valid.");
    const table = await api<Table>(
      "GET",
      `/data-tables/${encodeURIComponent(tableId)}`,
    );
    if (
      table.name !== "Nightshift PARADOX isolation" ||
      !["key", "payload"].every((name) =>
        table.columns?.some(
          (column) => column.name === name && column.type === "string",
        ),
      )
    )
      throw new SetupError(
        "The configured table is not NIGHTSHIFT's PARADOX quota table. No row was changed.",
      );
    const query = new URLSearchParams({
      limit: "2",
      filter: JSON.stringify({
        type: "and",
        filters: [{ columnName: "key", condition: "eq", value: QUOTA_KEY }],
      }),
    });
    const result = await api<{ data: unknown[] } | unknown[]>(
      "GET",
      `/data-tables/${encodeURIComponent(tableId)}/rows?${query}`,
    );
    const rows = Array.isArray(result) ? result : result.data;
    if (!Array.isArray(rows) || rows.length > 1)
      throw new SetupError(
        "The singleton quota record needs review. No existing quota was reset.",
      );
    if (!rows.length)
      await api("POST", `/data-tables/${encodeURIComponent(tableId)}/rows`, {
        data: [
          { key: QUOTA_KEY, payload: JSON.stringify(initialQuotaState()) },
        ],
        returnType: "all",
      });
    await saveLocal(tableId);
  }
  const config = isolationConfig();
  if (!config.tableId)
    throw new SetupError(
      "The PARADOX quota table is not configured. Run --provision first.",
    );
  const snapshot = await new N8nIsolationQuotaStore(config).read();
  console.log(
    JSON.stringify({
      storageConfirmed: true,
      quotaVersion: snapshot.state.version,
      configured: isolationReadiness(config).configured,
      enabled: config.enabled,
      sandboxExecuted: false,
    }),
  );
  console.log(
    "Storage checks do not establish isolated execution. Keep public rollout disabled until a private Sandbox request returns a checked receipt. No existing investigation workflow or quota was changed.",
  );
}
main().catch((error: unknown) => {
  console.error(
    error instanceof SetupError
      ? error.message
      : "PARADOX setup could not finish. No provider credential was printed.",
  );
  process.exitCode = 1;
});
