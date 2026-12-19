import { afterEach, describe, expect, it, vi } from "vitest";
import { parseAiInput } from "../src/server/ai-repair/http";
import { aiReadiness } from "../src/server/ai-repair/config";

const source =
  "export async function handle(event, state, api) { return event; }";
const request = (body: unknown) =>
  new Request("https://nightshift.example/api/ai-runs", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
afterEach(() => vi.unstubAllEnvs());

describe("AI target admission", () => {
  it("keeps malformed workflow configuration and unvalidated rollout disabled", () => {
    for (const [key, value] of Object.entries({
      DATABASE_URL: "postgresql://local/test",
      BETTER_AUTH_SECRET: "x".repeat(48),
      BETTER_AUTH_URL: "https://nightshift.example",
      OPENAI_API_KEY: "not-a-real-key",
      VERCEL_TOKEN: "test-token",
      VERCEL_PROJECT_ID: "project",
      VERCEL_TEAM_ID: "team",
      N8N_BASE_URL: "https://nightshift.n8n.cloud",
      N8N_AI_WEBHOOK_URL: "https://nightshift.n8n.cloud/webhook/repair",
      N8N_WEBHOOK_SECRET: "s".repeat(48),
      NIGHTSHIFT_AI_REPAIR_ENABLED: "false",
    }))
      vi.stubEnv(key, value);
    expect(aiReadiness()).toMatchObject({
      configured: true,
      enabled: false,
      ready: false,
    });
    vi.stubEnv(
      "N8N_AI_WEBHOOK_URL",
      "https://another.n8n.cloud/webhook/repair",
    );
    expect(aiReadiness().configured).toBe(false);
    vi.stubEnv(
      "N8N_AI_WEBHOOK_URL",
      "https://nightshift.n8n.cloud/webhook/repair?secret=value",
    );
    expect(aiReadiness().configured).toBe(false);
  });
  it("accepts a bounded custom contract with explicit expected business behavior", async () => {
    const target = {
      contractId: "custom-json",
      source,
      examples: [{ input: [1, 2], expected: 3 }],
      relations: ["order-independent"],
      validationExamples: [{ input: [4, 5], expected: 9 }],
    };
    await expect(parseAiInput(request(target))).resolves.toEqual(target);
    await expect(
      parseAiInput(request({ ...target, examples: [{ input: [1, 2] }] })),
    ).rejects.toMatchObject({ code: "CUSTOM_CONTRACT_REQUIRED" });
  });

  it("rejects configured provider secrets before they can enter model context or public evidence", async () => {
    const credential = "private-provider-value-for-admission-test";
    vi.stubEnv("OLOSTEP_API_KEY", credential);
    await expect(
      parseAiInput(
        request({ contractId: "payments", source, description: credential }),
      ),
    ).rejects.toMatchObject({ code: "CREDENTIAL_IN_INPUT" });
    await expect(
      parseAiInput(
        request({
          contractId: "payments",
          source,
          description: `sk-proj-${"X".repeat(40)}`,
        }),
      ),
    ).rejects.toMatchObject({ code: "CREDENTIAL_IN_INPUT" });
  });

  it("bounds streamed request bytes and JSON nesting before recursive schema validation", async () => {
    await expect(
      parseAiInput(
        request({
          contractId: "payments",
          source: source + " ".repeat(65_536),
        }),
      ),
    ).rejects.toMatchObject({ status: 413 });
    let nested: unknown = 1;
    for (let i = 0; i < 20; i++) nested = [nested];
    await expect(
      parseAiInput(
        request({
          contractId: "custom-json",
          source,
          examples: [{ input: nested, expected: 1 }],
          relations: ["equal"],
        }),
      ),
    ).rejects.toMatchObject({ code: "JSON_TOO_COMPLEX" });
  });
});
