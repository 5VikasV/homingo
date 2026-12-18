import { expect, it } from "vitest";
import { runAiCloudCanary } from "../scripts/check-ai-cloud";
import { accessPool } from "../src/server/access-db";

it.runIf(process.env.NIGHTSHIFT_AI_CLOUD_CANARY === "1")(
  "actual account-owned cloud repair @ai-cloud-canary",
  async () => {
    try {
      const report = await runAiCloudCanary("actual-ai-cloud");
      expect(report).toMatchObject({
        passed: true,
        mode: "actual-ai-cloud-validation",
        rolloutEnabledByCanary: false,
      });
      console.info(JSON.stringify(report));
    } finally {
      if (process.env.DATABASE_URL) await accessPool().end();
    }
  },
  660_000,
);

it.runIf(process.env.NIGHTSHIFT_AI_CLOUD_CUSTOM_CANARY === "1")(
  "actual account-owned custom JSON cloud repair @ai-cloud-custom-canary",
  async () => {
    try {
      const report = await runAiCloudCanary("actual-cloud", {
        contractId: "custom-json",
      });
      expect(report).toMatchObject({
        passed: true,
        mode: "actual-ai-cloud-validation",
        contractId: "custom-json",
        rolloutEnabledByCanary: false,
      });
      console.info(JSON.stringify(report));
    } finally {
      if (process.env.DATABASE_URL) await accessPool().end();
    }
  },
  660_000,
);
