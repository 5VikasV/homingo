import { expect, it } from "vitest";
import { runActualModelLocalCanary } from "../scripts/check-ai-model-local";
import { accessPool } from "../src/server/access-db";

it.runIf(process.env.NIGHTSHIFT_ACTUAL_MODEL_LOCAL_CANARY === "1")(
  "actual model with local source execution @ai-model-local-canary",
  async () => {
    try {
      const report = await runActualModelLocalCanary("actual-model-local");
      expect(report).toMatchObject({
        passed: true,
        executionProvider: "local-process",
        cloudCertificateEstablished: false,
        workflowProviderCalled: false,
        sandboxProviderCalled: false,
      });
      console.info(JSON.stringify(report));
    } finally {
      if (process.env.DATABASE_URL) await accessPool().end();
    }
  },
  540_000,
);
