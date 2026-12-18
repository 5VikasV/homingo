import { expect, it } from "vitest";
import { runAccountCanary } from "../scripts/check-account-access";
import { accessPool } from "../src/server/access-db";

const explicitlySelected =
  process.env.NIGHTSHIFT_ACCOUNT_CANARY === "1" ||
  process.argv.some(
    (value, index) =>
      ["-t", "--testNamePattern"].includes(value) &&
      process.argv[index + 1] === "@account-canary",
  );
it.runIf(explicitlySelected)(
  "real account registration, invitation and ownership @account-canary",
  async () => {
    try {
      const result = await runAccountCanary();
      expect(result).toMatchObject({
        passed: true,
        syntheticAccounts: 2,
        providerCalls: 0,
        cleanup: true,
      });
    } finally {
      if (process.env.DATABASE_URL) await accessPool().end();
    }
  },
  120_000,
);
