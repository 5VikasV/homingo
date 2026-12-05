import { mkdir, writeFile } from "node:fs/promises";
import { expect, it } from "vitest";
import { CONNECTED_STEPS } from "../src/lib/connected/types";
import {
  connectedConfig,
  connectedReadiness,
  requireConnectedConfiguration,
} from "../src/server/connected/config";
import { fetchIncidentResearch } from "../src/server/connected/research";
import { createInvestigationService } from "../src/server/connected/service";
import { N8nInvestigationStore } from "../src/server/connected/store";

// Account-backed checks never run as part of the default unit suite.
// Explicit command: npm test -- tests/connected-account.test.ts -t @connected-account
const workerPattern = (
  globalThis as typeof globalThis & {
    __vitest_worker__?: { config?: { testNamePattern?: unknown } };
  }
).__vitest_worker__?.config?.testNamePattern;
const enabled =
  process.argv.some((argument) => argument.includes("@connected-account")) ||
  String(workerPattern ?? "").includes("@connected-account");

async function localAccountConfig() {
  const { default: nextEnv } = await import("@next/env");
  // Next intentionally ignores .env.local under NODE_ENV=test. This explicit,
  // opt-in account check reads the same local setup as the development server.
  const nodeEnvironment = process.env.NODE_ENV;
  Object.assign(process.env, { NODE_ENV: "development" });
  try {
    nextEnv.loadEnvConfig(process.cwd(), true, { info() {}, error() {} }, true);
  } finally {
    Object.assign(process.env, { NODE_ENV: nodeEnvironment });
  }
  const localConfig = connectedConfig();
  const incomplete = Object.entries(localConfig)
    .filter(([name, value]) => name !== "enabled" && !value)
    .map(([name]) => name);
  expect(
    connectedReadiness(localConfig).configured,
    `Incomplete local setup fields: ${incomplete.join(", ") || "shared secret length"}`,
  ).toBe(true);
  return requireConnectedConfiguration(localConfig);
}

it.skipIf(!enabled)(
  "validates real storage, cited research, and verification stages @connected-account",
  async () => {
    const config = await localAccountConfig();
    const rollout = process.env.NIGHTSHIFT_CONNECTED_ENABLED;
    let billableCalls = 0;
    const service = createInvestigationService({
      store: new N8nInvestigationStore(config),
      research: async (scenario) => {
        billableCalls++;
        if (billableCalls > 1)
          throw new Error("Account check refused another research request.");
        return fetchIncidentResearch(scenario, config.olostepKey);
      },
      // This check intentionally does not claim to exercise the n8n Cloud workflow.
      trigger: async () => {},
      orchestration: "server-canary",
    });
    const created = await service.create("payments", 1842);
    let record = created.investigation;
    for (const step of CONNECTED_STEPS)
      record = await service.advance(created.id, step);
    record = await service.get(created.id);
    expect(record.status).toBe("completed");
    expect(record.research?.provider).toBe("Olostep");
    expect(record.research?.sources.length).toBeGreaterThan(0);
    expect(record.witness?.reducedCount).toBe(2);
    expect(
      record.candidateCampaign?.cells.filter((cell) => !cell.result.passed),
    ).toHaveLength(8);
    expect(record.strengthenedCampaign?.completed).toBe(32);
    expect(
      record.strengthenedCampaign?.cells.every((cell) => cell.result.passed),
    ).toBe(true);
    expect(billableCalls).toBeLessThanOrEqual(1);
    expect(process.env.NIGHTSHIFT_CONNECTED_ENABLED).toBe(rollout);
    await mkdir("artifacts", { recursive: true });
    await writeFile(
      "artifacts/connected-account-receipt.json",
      JSON.stringify(
        {
          validation:
            "Real n8n DataTables persistence, Olostep research, and server verification stages. The n8n Cloud orchestration webhook was not executed by this check.",
          validatedAt: new Date().toISOString(),
          researchRequests: billableCalls,
          investigation: record,
        },
        null,
        2,
      ),
      { mode: 0o600 },
    );
  },
  180_000,
);

