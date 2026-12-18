import { afterAll, expect, it } from "vitest";
import {
  experimentFixtures,
  finalFixtures,
  initialFixtures,
  newAiRun,
} from "../src/server/ai-repair/service";
import {
  executeSource,
  validateFixtures,
} from "../src/server/ai-repair/executor";
import { trainingFixtures } from "../src/lib/ai-repair/contracts";
import { createLocalSourceRunner } from "./helpers/ai-source-runner";
const { runner, cleanup } = createLocalSourceRunner();
afterAll(cleanup);
it("retains all sixteen custom examples within the certification execution bound", () => {
  const examples = Array.from({ length: 16 }, (_, index) => ({
    input: { caseId: index, items: [index, 1, 2] },
    expected: { caseId: index, total: index + 3 },
  }));
  const record = newAiRun(
    {
      contractId: "custom-json",
      source: "export async function handle(event,state,api){return event;}",
      examples,
      relations: ["order-independent", "retry-idempotency"],
    },
    "custom-sixteen",
    "owner",
    "allowance",
  );
  const fixtures = finalFixtures(record, 123456789);
  expect(fixtures.length).toBeLessThanOrEqual(24);
  expect(fixtures).toHaveLength(16);
  expect(
    new Set(
      fixtures.map((fixture) => (fixture.input as { caseId: number }).caseId),
    ).size,
  ).toBe(16);
  expect(
    fixtures.every((fixture) => fixture.relation?.kind === "retry-idempotency"),
  ).toBe(true);
  expect(() => validateFixtures("custom-json", fixtures)).not.toThrow();
  expect(record.private.training).toHaveLength(24);
  expect(
    record.private.training.filter((fixture) => !fixture.id.endsWith("-order")),
  ).toHaveLength(16);
  expect(() =>
    validateFixtures("custom-json", record.private.training),
  ).not.toThrow();
  expect(
    initialFixtures({
      contractId: "custom-json",
      examples,
      relations: record.run.relations,
    }),
  ).toEqual(record.private.training);
  expect(finalFixtures(record, 123456789)).toEqual(fixtures);
});
it("a model-requested retry experiment exposes a shared-state error that the single request misses", async () => {
  const source = `export async function handle(event,state,api){state.calls=(state.calls||0)+1;return {value:event.value*state.calls};}`;
  const record = newAiRun(
    {
      contractId: "custom-json",
      source,
      examples: [{ input: { value: 3 }, expected: { value: 3 } }],
      relations: ["retry-idempotency"],
    },
    "custom-retry",
    "owner",
    "allowance",
  );
  const single = await executeSource({
    source,
    contractId: "custom-json",
    fixtures: trainingFixtures("custom-json", record.run.examples),
    runner,
  });
  expect(single.passed).toBe(true);
  const initial = await executeSource({
    source,
    contractId: "custom-json",
    fixtures: record.private.training,
    runner,
  });
  expect(initial.passed).toBe(false);
  expect(initial.results[0].outputs).toHaveLength(2);
  const fixtures = experimentFixtures(record, { seed: 1234, kind: "retry" });
  expect(
    fixtures.every((fixture) => fixture.relation?.kind === "retry-idempotency"),
  ).toBe(true);
  const retried = await executeSource({
    source,
    contractId: "custom-json",
    fixtures,
    runner,
  });
  expect(retried.passed).toBe(false);
  expect(retried.results.every((result) => result.outputs.length === 2)).toBe(
    true,
  );
  expect(retried.results[0].outputs).toEqual([{ value: 3 }, { value: 6 }]);
});
it("does not invent retry expectations for a custom target without that declared relationship", () => {
  const record = newAiRun(
    {
      contractId: "custom-json",
      source: "export async function handle(event,state,api){return event;}",
      examples: [{ input: { value: 3 }, expected: { value: 3 } }],
      relations: ["equal"],
    },
    "custom-no-retry",
    "owner",
    "allowance",
  );
  expect(() =>
    experimentFixtures(record, { seed: 1234, kind: "retry" }),
  ).toThrow("not declared");
});

it("initial declared order checks expose a bug even when the ordinary example passes", async () => {
  const source = `export async function handle(event,state,api){return {value:event.items[0]};}`;
  const record = newAiRun(
    {
      contractId: "custom-json",
      source,
      examples: [{ input: { items: [3, 1, 2] }, expected: { value: 3 } }],
      relations: ["order-independent"],
    },
    "custom-order",
    "owner",
    "allowance",
  );
  const ordinary = await executeSource({
    source,
    contractId: "custom-json",
    fixtures: trainingFixtures("custom-json", record.run.examples),
    runner,
  });
  expect(ordinary.passed).toBe(true);
  const checked = await executeSource({
    source,
    contractId: "custom-json",
    fixtures: record.private.training,
    runner,
  });
  expect(checked.passed).toBe(false);
  expect(record.private.training).toHaveLength(2);
  expect(checked.results.map((result) => result.passed)).toEqual([true, false]);
});
