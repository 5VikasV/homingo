import nextEnv from "@next/env";
import { readFile, writeFile, chmod } from "node:fs/promises";
import { randomUUID, createHash } from "node:crypto";
nextEnv.loadEnvConfig(process.cwd());
const mode = process.argv[2] ?? "--check";
function required(key: string) {
  const value = process.env[key]?.trim();
  if (!value)
    throw new Error(`Set ${key} in the ignored local server environment.`);
  return value;
}
const origin = new URL(required("N8N_BASE_URL"));
if (origin.protocol !== "https:" || !origin.hostname.endsWith(".n8n.cloud"))
  throw new Error("Use the configured HTTPS n8n Cloud workspace.");
const site = new URL(required("APP_URL"));
if (site.protocol !== "https:")
  throw new Error("The callback origin must use HTTPS.");
async function api(method: string, path: string, body?: unknown) {
  const response = await fetch(origin.origin + "/api/v1" + path, {
    method,
    headers: {
      "X-N8N-API-KEY": required("N8N_API_KEY"),
      "content-type": "application/json",
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    redirect: "error",
    signal: AbortSignal.timeout(20000),
  });
  if (!response.ok)
    throw new Error(
      `The n8n operation returned HTTP ${response.status}. No resource success was inferred.`,
    );
  if (!response.headers.get("content-type")?.includes("application/json"))
    throw new Error(
      "The n8n workspace returned a web page instead of its workflow API. Restore workspace/API access before provisioning.",
    );
  return response.json();
}
async function local(values: Record<string, string>) {
  const path = process.cwd() + "/.env.local";
  let text = await readFile(path, "utf8");
  for (const [key, value] of Object.entries(values)) {
    const pattern = new RegExp(`^${key}=.*$`, "m");
    const line = key + "=" + value;
    text = pattern.test(text)
      ? text.replace(pattern, line)
      : text.trimEnd() + "\n" + line + "\n";
  }
  await writeFile(path, text);
  await chmod(path, 0o600);
  Object.assign(process.env, values);
}
const templateNames = [
  "Nightshift · AI repair failure handler",
  "Nightshift · AI repair controller",
];
async function preflightWorkflows() {
  const found = new Map<string, { id: string; name: string }[]>();
  let cursor: string | undefined;
  do {
    const query = new URLSearchParams({ limit: "100" });
    if (cursor) query.set("cursor", cursor);
    const page = await api("GET", "/workflows?" + query);
    if (!Array.isArray(page.data))
      throw new Error("The n8n workflow list was malformed.");
    for (const resource of page.data) {
      if (templateNames.includes(resource.name))
        found.set(resource.name, [
          ...(found.get(resource.name) ?? []),
          resource,
        ]);
    }
    cursor = page.nextCursor || undefined;
  } while (cursor);
  for (const [name, idKey] of [
    [templateNames[0], "N8N_AI_ERROR_WORKFLOW_ID"],
    [templateNames[1], "N8N_AI_WORKFLOW_ID"],
  ]) {
    const matches = found.get(name) ?? [];
    if (
      matches.length > 1 ||
      (matches.length === 1 && matches[0].id !== process.env[idKey])
    )
      throw new Error(
        "An AI workflow already exists without an unambiguous application-owned identifier. Review its ownership before setting the matching local AI workflow ID. Nothing was overwritten.",
      );
  }
}
async function callbackCredential() {
  if (process.env.N8N_AI_CALLBACK_CREDENTIAL_ID)
    return process.env.N8N_AI_CALLBACK_CREDENTIAL_ID;
  const credential = await api("POST", "/credentials", {
    name: "Nightshift AI callback authentication",
    type: "httpHeaderAuth",
    data: {
      name: "x-nightshift-secret",
      value: required("N8N_WEBHOOK_SECRET"),
    },
  });
  if (typeof credential.id !== "string" || !credential.id)
    throw new Error("n8n did not return a credential identifier.");
  await local({ N8N_AI_CALLBACK_CREDENTIAL_ID: credential.id });
  return credential.id;
}
async function provision(file: string, idKey: string, errorWorkflow?: string) {
  const template = JSON.parse(
    await readFile("integrations/n8n/" + file, "utf8"),
  );
  const oldId = process.env[idKey];
  if (oldId) {
    const old = await api("GET", "/workflows/" + encodeURIComponent(oldId));
    if (old.name !== template.name)
      throw new Error(
        "The configured workflow belongs to another resource. Nothing was overwritten.",
      );
    if (
      old.nodes.some(
        (node: { credentials?: { httpHeaderAuth?: { id?: string } } }) =>
          node.credentials?.httpHeaderAuth &&
          node.credentials.httpHeaderAuth.id !==
            required("N8N_AI_CALLBACK_CREDENTIAL_ID"),
      )
    )
      throw new Error(
        "The existing AI workflow uses another callback credential. Review it without changing legacy credentials or workflows.",
      );
    return old;
  }
  const suffix = createHash("sha256")
    .update(site.origin)
    .digest("hex")
    .slice(0, 10);
  let webhook = "";
  for (const node of template.nodes) {
    if (node.type === "n8n-nodes-base.webhook") {
      webhook = "nightshift-ai-" + suffix;
      node.parameters.path = webhook;
      node.webhookId = randomUUID();
    }
    if (typeof node.parameters?.url === "string")
      node.parameters.url = node.parameters.url.replace("APP_URL", site.origin);
    if (node.credentials?.httpHeaderAuth) {
      node.credentials.httpHeaderAuth.id = required(
        "N8N_AI_CALLBACK_CREDENTIAL_ID",
      );
      node.credentials.httpHeaderAuth.name =
        "Nightshift AI callback authentication";
    }
  }
  if (errorWorkflow) template.settings.errorWorkflow = errorWorkflow;
  const result = await api("POST", "/workflows", template);
  await local({
    [idKey]: result.id,
    ...(webhook
      ? { N8N_AI_WEBHOOK_URL: origin.origin + "/webhook/" + webhook }
      : {}),
  });
  return result;
}
async function main() {
  if (mode === "--check") {
    await api("GET", "/workflows?limit=1");
    console.log("n8n workflow API authenticated.");
    for (const key of [
      "DATABASE_URL",
      "OPENAI_API_KEY",
      "BETTER_AUTH_SECRET",
      "N8N_AI_WORKFLOW_ID",
      "N8N_AI_WEBHOOK_URL",
      "N8N_AI_CALLBACK_CREDENTIAL_ID",
    ])
      console.log(key + ": " + (process.env[key] ? "configured" : "missing"));
    return;
  }
  if (mode === "--provision") {
    await preflightWorkflows();
    await callbackCredential();
    const errors = await provision(
      "nightshift-ai-error.json",
      "N8N_AI_ERROR_WORKFLOW_ID",
    );
    const parent = await provision(
      "nightshift-ai-repair.json",
      "N8N_AI_WORKFLOW_ID",
      errors.id,
    );
    console.log(
      `Provisioned inactive AI controller and failure handler. Workflow identifier: ${parent.id}. No account credentials were printed.`,
    );
    return;
  }
  if (mode === "--activate") {
    const id = required("N8N_AI_WORKFLOW_ID");
    const workflow = await api("GET", "/workflows/" + encodeURIComponent(id));
    if (workflow.name !== "Nightshift · AI repair controller")
      throw new Error("Unexpected workflow.");
    if (!workflow.active)
      await api("POST", "/workflows/" + encodeURIComponent(id) + "/activate");
    console.log(
      "AI workflow published. Public AI rollout remains separately gated until real account-backed validation.",
    );
    return;
  }
  throw new Error("Choose --check, --provision or --activate.");
}
main().catch((error) => {
  console.error(error instanceof Error ? error.message : "Setup failed.");
  process.exitCode = 1;
});
