import { afterAll, expect, it } from "vitest";
import { cloudCanaryInput } from "../scripts/check-ai-cloud";
import { finalFixtures, newAiRun } from "../src/server/ai-repair/service";
import { executeSource } from "../src/server/ai-repair/executor";
import { createLocalSourceRunner } from "./helpers/ai-source-runner";

const local = createLocalSourceRunner();
afterAll(local.cleanup);

it("the custom validation contract exposes the omitted weighted items and checks declared order independence", async () => {
  const input = cloudCanaryInput("custom-json"),
    plan = newAiRun(input, "custom-plan", "owner", "reservation");
  expect(input.examples?.map((example) => example.expected)).toEqual([
    { totalCents: 3948 },
    { totalCents: 2510 },
  ]);
  expect(input.relations).toEqual(["order-independent"]);
  expect(plan.private.training).toHaveLength(4);
  const broken = await executeSource({
    source: input.source,
    contractId: input.contractId,
    fixtures: plan.private.training,
    runner: local.runner,
  });
  expect(broken.passed).toBe(false);
  expect(broken.results).toHaveLength(4);
  const corrected = `export async function handle(event, state, api) { return { totalCents: event.items.reduce((sum, item) => sum + item.unitPriceCents * item.quantity, 0) }; }`;
  const final = finalFixtures(plan, 987654321);
  expect(final).toHaveLength(4);
  expect(final.every((fixture) => fixture.provenance === "withheld")).toBe(
    true,
  );
  const checked = await executeSource({
    source: corrected,
    contractId: input.contractId,
    fixtures: [...plan.private.training, ...final],
    runner: local.runner,
  });
  expect(checked.passed).toBe(true);
  expect(checked.executionProvider).toBe("local-process");
  expect(plan.run.scope).toContain(
    "does not establish correctness for unspecified inputs",
  );
});
