import { expect, it } from "vitest";
import { loadPrivateEnvironment } from "../scripts/check-account-access";
import { accessPool } from "../src/server/access-db";
import { fixtureHash } from "../src/server/ai-repair/executor";
import type { RepairFixture } from "../src/lib/ai-repair/types";

it.runIf(process.env.NIGHTSHIFT_JSONB_HASH_CANARY === "1")(
  "fixture commitment survives a real JSONB round-trip @jsonb-hash-canary",
  async () => {
    loadPrivateEnvironment();
    try {
      const fixtures = [
        {
          provenance: "withheld",
          input: {
            transactionLabel: "first",
            items: [
              { quantity: 2, unitPriceCents: 1299 },
              { quantity: 3, unitPriceCents: 450 },
            ],
            active: true,
          },
          id: "withheld-a",
          seed: 123,
        },
        {
          provenance: "withheld",
          input: {
            transactionLabel: "second",
            items: [
              { quantity: 5, unitPriceCents: 199 },
              { quantity: 1, unitPriceCents: 875 },
            ],
            active: true,
          },
          id: "withheld-b",
          seed: 456,
        },
      ] satisfies RepairFixture[];
      // This is SELECT-only: no schema initialization, account, lease, charge or provider action.
      const result = await accessPool().query<{ fixtures: typeof fixtures }>(
        "SELECT $1::jsonb AS fixtures",
        [JSON.stringify(fixtures)],
      );
      const persisted = result.rows[0].fixtures;
      expect(persisted).toEqual(fixtures);
      expect(JSON.stringify(persisted)).not.toBe(JSON.stringify(fixtures));
      expect(fixtureHash(persisted)).toBe(fixtureHash(fixtures));
      const changedValue = structuredClone(persisted);
      changedValue[0].input.items[0].quantity++;
      expect(fixtureHash(changedValue)).not.toBe(fixtureHash(fixtures));
      expect(fixtureHash([...persisted].reverse())).not.toBe(
        fixtureHash(fixtures),
      );
      const changedEventOrder = structuredClone(persisted);
      changedEventOrder[0].input.items.reverse();
      expect(fixtureHash(changedEventOrder)).not.toBe(fixtureHash(fixtures));
      console.info(
        JSON.stringify({
          mode: "read-only-jsonb-hash-validation",
          actualObjectKeyReordering: true,
          canonicalCommitmentPreserved: true,
          valueChangeDetected: true,
          arrayOrderChangeDetected: true,
          providerCalls: 0,
          databaseWrites: 0,
        }),
      );
    } finally {
      await accessPool().end();
    }
  },
  60_000,
);
