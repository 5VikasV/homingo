import { existsSync } from "node:fs";
import { Sandbox } from "@vercel/sandbox";
import { neon } from "@neondatabase/serverless";

async function main() {
  if (existsSync(".env.local")) process.loadEnvFile(".env.local");
  const required = ["GROQ_API_KEY", "DATABASE_URL", "APP_URL"];
  const missing = required.filter((name) => !process.env[name]);
  if (
    !process.env.VERCEL_OIDC_TOKEN &&
    !(
      process.env.VERCEL_TOKEN &&
      process.env.VERCEL_PROJECT_ID &&
      process.env.VERCEL_TEAM_ID
    )
  )
    missing.push("Vercel Sandbox authentication");
  if (missing.length) {
    console.error(
      `Live smoke test not run. Configure: ${missing.join(", ")}. No credentials were printed.`,
    );
    process.exit(1);
  }

  let sandbox: Sandbox | undefined;
  try {
    const origin = new URL(process.env.APP_URL!);
    if (origin.protocol !== "https:")
      throw new Error("APP_URL must be a public HTTPS origin");
    const sql = neon(process.env.DATABASE_URL!);
    await sql`SELECT 1 AS ready`;
    console.log("PASS: Neon responds to an authenticated read-only query.");
    const model = await fetch(
      "https://api.groq.com/openai/v1/chat/completions",
      {
        method: "POST",
        headers: {
          authorization: `Bearer ${process.env.GROQ_API_KEY}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          model: "openai/gpt-oss-120b",
          messages: [{ role: "user", content: "Reply with the word ready." }],
          max_completion_tokens: 32,
        }),
        signal: AbortSignal.timeout(30_000),
      },
    );
    if (!model.ok) throw new Error(`Groq returned HTTP ${model.status}`);
    console.log("PASS: Groq accepts a bounded real inference request.");
    const credentials =
      process.env.VERCEL_TOKEN &&
      process.env.VERCEL_PROJECT_ID &&
      process.env.VERCEL_TEAM_ID
        ? {
            token: process.env.VERCEL_TOKEN,
            projectId: process.env.VERCEL_PROJECT_ID,
            teamId: process.env.VERCEL_TEAM_ID,
          }
        : {};
    sandbox = await Sandbox.create({
      ...credentials,
      persistent: false,
      resources: { vcpus: 1 },
      timeout: 60_000,
      networkPolicy: "deny-all",
    });
    const command = await sandbox.runCommand({
      cmd: "node",
      args: ["-e", "console.log('nightshift-sandbox-ready')"],
    });
    if (
      command.exitCode !== 0 ||
      !(await command.stdout()).includes("nightshift-sandbox-ready")
    )
      throw new Error("Sandbox command did not produce its expected output");
    console.log(
      "PASS: A real isolated Node process executed in Vercel Sandbox.",
    );
    const status = await fetch(`${origin.origin}/api/status`, {
      signal: AbortSignal.timeout(15_000),
    });
    if (!status.ok)
      throw new Error(`Public application returned HTTP ${status.status}`);
    console.log("PASS: Public application is reachable.");
    console.log(
      "Infrastructure checks passed. Set NIGHTSHIFT_LIVE_SMOKE_PASSED=true and NIGHTSHIFT_LIVE_ENABLED=true in Vercel, redeploy, then complete an actual live incident before submission. No plan upgrades or payment settings were changed.",
    );
  } catch (error) {
    console.error(
      `Live smoke test failed: ${error instanceof Error ? error.message : "Unknown infrastructure failure"}`,
    );
    process.exitCode = 1;
  } finally {
    await sandbox?.stop().catch(() => undefined);
  }
}
void main();
