import { createHash, randomUUID } from "node:crypto";
import { readFile, writeFile, chmod } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { loadEnvConfig } from "@next/env";

const root = fileURLToPath(new URL("../", import.meta.url));
loadEnvConfig(root, true, { info() {}, error() {} });
const args = new Set(process.argv.slice(2));
const selected = ["--check", "--provision", "--activate"].filter((arg) =>
  args.has(arg),
);
class SetupError extends Error {}
interface NamedResource {
  id: string;
  name: string;
  active?: boolean;
}
interface ResourceList<T> {
  data: T[];
  nextCursor?: string | null;
}
interface TableResource extends NamedResource {
  columns?: { name: string; type: string }[];
}
interface WorkflowNode {
  webhookId?: string;
  type: string;
  parameters: Record<string, unknown>;
  credentials: { httpHeaderAuth: { id: string; name: string } };
}
interface WorkflowTemplate {
  name: string;
  nodes: WorkflowNode[];
  connections: unknown;
  settings: unknown;
}

function required(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new SetupError(`${name} is missing from .env.local.`);
  if (/[\r\n]/.test(value))
    throw new SetupError(`${name} has invalid formatting.`);
  return value;
}
function n8nOrigin(): string {
  const value = new URL(required("N8N_BASE_URL"));
  if (
    value.protocol !== "https:" ||
    !/(^|\.)n8n\.cloud$/i.test(value.hostname) ||
    value.username ||
    value.password
  )
    throw new SetupError(
      "N8N_BASE_URL must be your HTTPS n8n Cloud workspace origin.",
    );
  return value.origin;
}
function appOrigin(): string {
  const value = new URL(required("APP_URL"));
  if (value.protocol !== "https:" || value.username || value.password)
    throw new SetupError(
      "APP_URL must be the public HTTPS origin of your deployed Nightshift website.",
    );
  return value.origin;
}
async function api<T>(
  method: string,
  path: string,
  body?: unknown,
): Promise<T> {
  const response = await fetch(n8nOrigin() + "/api/v1" + path, {
    method,
    headers: {
      "X-N8N-API-KEY": required("N8N_API_KEY"),
      Accept: "application/json",
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    redirect: "error",
    signal: AbortSignal.timeout(25_000),
  });
  if (!response.ok)
    throw new SetupError(
      `n8n ${method} operation returned HTTP ${response.status}. Check the API key's required workflow, credential, and data-table scopes.`,
    );
  return (response.status === 204 ? undefined : await response.json()) as T;
}
async function saveLocal(values: Record<string, string>): Promise<void> {
  const path = root + ".env.local";
  let contents: string;
  try {
    contents = await readFile(path, "utf8");
  } catch {
    throw new SetupError(
      "Create the ignored .env.local file before provisioning.",
    );
  }
  const lines = contents.split(/\r?\n/);
  for (const [name, value] of Object.entries(values)) {
    const index = lines.findIndex((line) => line.startsWith(name + "="));
    if (index >= 0) lines[index] = name + "=" + value;
    else lines.push(name + "=" + value);
    process.env[name] = value;
  }
  await writeFile(path, lines.join("\n").replace(/\n*$/, "\n"), {
    mode: 0o600,
  });
  await chmod(path, 0o600);
}
async function balance(): Promise<void> {
  const response = await fetch("https://api.olostep.com/user/credits/info", {
    headers: { Authorization: "Bearer " + required("OLOSTEP_API_KEY") },
    redirect: "error",
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok)
    throw new SetupError(
      `Olostep account check returned HTTP ${response.status}.`,
    );
  const data = (await response.json()) as {
    credits?: number;
    allow_usage?: boolean;
  };
  if (data.allow_usage !== true)
    throw new SetupError(
      "Olostep does not currently allow usage on this account.",
    );
  console.log(
    `Olostep: access verified; ${typeof data.credits === "number" ? data.credits : "available"} credits. No research request made.`,
  );
}
async function main(mode: string): Promise<void> {
  // Read-only readiness checks always precede account changes.
  const workflows = await api<ResourceList<NamedResource>>(
    "GET",
    "/workflows?limit=100",
  );
  console.log("n8n API: access verified.");
  await balance();
  if (mode === "--check") {
    if (process.env.N8N_DATA_TABLE_ID)
      await api(
        "GET",
        "/data-tables/" + encodeURIComponent(process.env.N8N_DATA_TABLE_ID),
      );
    if (process.env.N8N_WORKFLOW_ID) {
      const workflow = await api<NamedResource>(
        "GET",
        "/workflows/" + encodeURIComponent(process.env.N8N_WORKFLOW_ID),
      );
      console.log(
        `Nightshift workflow: ${workflow.active ? "published" : "inactive"}.`,
      );
    }
    console.log(
      "Read-only account checks finished. These do not establish a successful investigation.",
    );
    return;
  }
  if (mode === "--activate") {
    const id = required("N8N_WORKFLOW_ID");
    const workflow = await api<NamedResource>(
      "GET",
      "/workflows/" + encodeURIComponent(id),
    );
    if (workflow.name !== "Nightshift · Connected investigation")
      throw new SetupError(
        "The configured workflow is not the Nightshift workflow. No changes made.",
      );
    const response = await fetch(appOrigin() + "/api/investigations/status", {
      redirect: "error",
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok)
      throw new SetupError(
        "Deploy the connected Nightshift endpoints before publishing the workflow.",
      );
    const readiness = (await response.json()) as { configured?: boolean };
    if (!readiness.configured)
      throw new SetupError(
        "Set the connected environment variables in Vercel before publishing the workflow.",
      );
    if (!workflow.active)
      await api(
        "POST",
        "/workflows/" + encodeURIComponent(id) + "/activate",
        {},
      );
    console.log(
      "Nightshift workflow published. Public rollout is unchanged. Complete an authenticated private investigation first, then set NIGHTSHIFT_CONNECTED_ENABLED=true in Vercel to make it available to visitors.",
    );
    return;
  }
  const origin = appOrigin();
  required("N8N_WEBHOOK_SECRET");
  const columns = ["runId", "scenario", "seed", "status", "stage", "payload"];
  let tableId = process.env.N8N_DATA_TABLE_ID;
  if (!tableId) {
    const tables = await api<ResourceList<TableResource>>(
      "GET",
      "/data-tables?limit=100",
    );
    const existing = tables.data.find(
      (table) => table.name === "Nightshift investigations",
    );
    tableId =
      existing?.id ??
      (
        await api<TableResource>("POST", "/data-tables", {
          name: "Nightshift investigations",
          columns: columns.map((name) => ({ name, type: "string" })),
        })
      ).id;
    await saveLocal({ N8N_DATA_TABLE_ID: tableId });
  }
  const table = await api<TableResource>(
    "GET",
    "/data-tables/" + encodeURIComponent(tableId),
  );
  if (
    !columns.every((name) =>
      table.columns?.some(
        (column) => column.name === name && column.type === "string",
      ),
    )
  )
    throw new SetupError(
      "The configured data table does not match the Nightshift schema. Existing rows were left unchanged.",
    );
  let workflow = process.env.N8N_WORKFLOW_ID
    ? await api<NamedResource>(
        "GET",
        "/workflows/" + encodeURIComponent(process.env.N8N_WORKFLOW_ID),
      )
    : workflows.data.find(
        (item) => item.name === "Nightshift · Connected investigation",
      );
  const path =
    "nightshift-investigate-" +
    createHash("sha256").update(origin).digest("hex").slice(0, 10);
  if (!workflow) {
    let credentialId = process.env.N8N_CALLBACK_CREDENTIAL_ID;
    if (!credentialId) {
      const credential = await api<NamedResource>("POST", "/credentials", {
        name: "Nightshift callback authentication",
        type: "httpHeaderAuth",
        data: {
          name: "x-nightshift-secret",
          value: required("N8N_WEBHOOK_SECRET"),
        },
      });
      credentialId = credential.id;
      await saveLocal({ N8N_CALLBACK_CREDENTIAL_ID: credentialId });
    }
    const template = JSON.parse(
      await readFile(
        root + "integrations/n8n/nightshift-investigation.json",
        "utf8",
      ),
    ) as WorkflowTemplate;
    for (const node of template.nodes) {
      node.credentials.httpHeaderAuth.id = credentialId;
      if (node.type === "n8n-nodes-base.webhook") {
        node.webhookId = randomUUID();
        node.parameters.path = path;
      } else
        node.parameters.url = String(node.parameters.url).replace(
          "APP_URL",
          origin,
        );
    }
    workflow = await api<NamedResource>("POST", "/workflows", template);
  }
  if (workflow.name !== "Nightshift · Connected investigation")
    throw new SetupError(
      "The configured workflow does not belong to this setup. Existing resources left unchanged.",
    );
  await saveLocal({
    N8N_WORKFLOW_ID: workflow.id,
    N8N_WEBHOOK_URL: n8nOrigin() + "/webhook/" + path,
  });
  console.log(
    "Nightshift table and workflow are provisioned. Existing workflows were not overwritten. Resource identifiers saved in ignored .env.local; no credential values printed.",
  );
  console.log(
    "Deploy the connected endpoints and environment, then run --activate. Research and scheduled monitoring have not been started.",
  );
}

if (selected.length !== 1 || args.size !== 1) {
  console.error(
    "Usage: npm run setup:connected -- --check | --provision | --activate",
  );
  process.exitCode = 1;
} else {
  try {
    await main(selected[0]);
  } catch (error) {
    // Provider bodies and request headers can contain credentials: never print them.
    const message =
      error instanceof SetupError
        ? error.message
        : "Setup could not finish. Check connectivity and the configured account permissions.";
    console.error(message);
    process.exitCode = 1;
  }
}
