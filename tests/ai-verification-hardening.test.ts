import { afterAll, expect, it, vi } from "vitest";
import { generateFixtures } from "../src/lib/ai-repair/contracts";
import { assertValidationExamples } from "../src/lib/ai-repair/validation-examples";
import { parseAiInput } from "../src/server/ai-repair/http";
import { modelContext } from "../src/server/ai-repair/model";
import {
  executeSource,
  portableRuntimeFiles,
  LEGACY_SOURCE_RUNTIME_VERSION,
  SOURCE_RUNTIME_VERSION,
  sourceHash,
  fixtureHash,
} from "../src/server/ai-repair/executor";
import {
  newAiRun,
  finalFixtures,
  experimentFixtures,
  publicAiRun,
  AiRepairService,
} from "../src/server/ai-repair/service";
import { createLocalSourceRunner } from "./helpers/ai-source-runner";
import { ServiceTestStore } from "./helpers/ai-service-store";
import type { AiRepairInput } from "../src/lib/ai-repair/run-types";

const local = createLocalSourceRunner();
afterAll(local.cleanup);
const custom: AiRepairInput = {
  contractId: "custom-json",
  source: "export async function handle(event,state,api){return {total:6};}",
  examples: [{ input: { items: [3, 1, 2] }, expected: { total: 6 } }],
  validationExamples: [
    { input: { items: [9871, -1] }, expected: { total: 9870 } },
  ],
  relations: ["order-independent"],
};

it("ends rejected custom certification without feeding the holdout back into another model revision", async () => {
  const record = newAiRun(custom, "custom-no-reuse", "owner", "reservation");
  record.run.status = "running";
  record.private.nextAction = "certify";
  record.private.finalFixtures = finalFixtures(record, 99);
  record.private.candidateFrozenHash = sourceHash(custom.source);
  record.run.candidates = [
    {
      id: "constant",
      source: custom.source,
      sourceHash: sourceHash(custom.source),
      rationale: "Unit-only candidate",
      evidenceIds: [],
      createdAt: new Date().toISOString(),
    },
  ];
  record.run.certification = {
    candidateHash: sourceHash(custom.source),
    fixtureHash: fixtureHash(record.private.finalFixtures),
    committedAt: new Date().toISOString(),
  };
  const store = new ServiceTestStore(record),
    model = vi.fn();
  const service = new AiRepairService({
    store,
    model,
    session: async () => ({
      sandboxId: "local-holdout",
      runner: local.runner,
      stop: async () => undefined,
    }),
  });
  const next = await service.advance(record.run.id, "certify", 0);
  expect(next.action).toBe("finalize");
  expect(store.current.run.status).toBe("rejected");
  expect(store.current.private.conversation).toEqual([]);
  expect(model).not.toHaveBeenCalled();
});

it("stops the VM immediately when remembering its identity fails", async () => {
  const record = newAiRun(
    {
      ...custom,
      source: "export async function handle(event,state,api){return event;}",
    },
    "remember-failure",
    "owner",
    "reservation",
  );
  record.run.status = "running";
  record.private.nextAction = "baseline";
  const store = new ServiceTestStore(record),
    stop = vi.fn(async () => undefined);
  vi.spyOn(store, "rememberSandbox").mockRejectedValue(
    new Error("storage unavailable"),
  );
  const service = new AiRepairService({
    store,
    session: async () => ({
      sandboxId: "local-memory-failure",
      runner: local.runner,
      stop,
    }),
  });
  await expect(
    service.advance(record.run.id, "baseline", 0),
  ).rejects.toMatchObject({ code: "AI_EXECUTION_FAILED" });
  expect(stop).toHaveBeenCalledTimes(1);
  expect(store.current.run.status).toBe("failed");
});

it("rejects other orders' real charge IDs even when every returned owner and amount appears correct", async () => {
  const result = await executeSource({
    source: `export async function handle(event,state,api){let own;for(let i=0;i<3;i++){try{own=await api.capture(JSON.stringify([event.tenant,event.orderId]));break;}catch(error){if(i===2)throw error;}}state.firstId=state.firstId||own.id;return {...own,id:state.firstId};}`,
    contractId: "payments",
    fixtures: generateFixtures("payments", 12487, undefined, { count: 4 }),
    runner: local.runner,
  });
  expect(result.passed).toBe(false);
  for (const fixture of result.results) {
    expect(fixture.checks.find((c) => c.id === "payment-unique")?.passed).toBe(
      true,
    );
    expect(
      fixture.checks.find((c) => c.id === "payment-integrity")?.passed,
    ).toBe(true);
    expect(
      fixture.checks.find((c) => c.id === "payment-response")?.passed,
    ).toBe(false);
  }
});

it("executes overlapping payment requests and checks one final ledger after all requests finish", async () => {
  const fixtures = generateFixtures("payments", 1223, undefined, {
    count: 4,
  }).slice(1);
  const result = await executeSource({
    source: `export async function handle(event,state,api){state.started=(state.started||0)+1;for(let i=0;i<3;i++){try{const own=await api.capture(JSON.stringify([event.tenant,event.orderId]));return {...own,started:state.started};}catch(error){if(i===2)throw error;}}}`,
    contractId: "payments",
    fixtures,
    runner: local.runner,
  });
  expect(result.passed, JSON.stringify(result.results)).toBe(true);
  for (const fixture of result.results) {
    expect(fixture.outputs).toHaveLength(3);
    expect(
      fixture.outputs.every(
        (row) => (row as { started: number }).started === 3,
      ),
    ).toBe(true);
    expect(fixture.observations.charges).toHaveLength(2);
  }
});

it("waits for a concurrent peer's late commit when another request throws", async () => {
  const result = await executeSource({
    source: `export async function handle(event,state,api){if(event.orderId==='early')throw Error('early rejection');for(let i=0;i<10;i++)await Promise.resolve();return await api.capture(JSON.stringify([event.tenant,event.orderId]));}`,
    contractId: "payments",
    fixtures: [
      {
        id: "settlement",
        input: {
          events: [
            {
              id: "a",
              tenant: "t",
              orderId: "early",
              amount: 1,
              currency: "USD",
              concurrentGroup: "wave",
            },
            {
              id: "b",
              tenant: "t",
              orderId: "late",
              amount: 2,
              currency: "USD",
              concurrentGroup: "wave",
            },
          ],
        },
      },
    ],
    runner: local.runner,
  });
  expect(result.passed).toBe(false);
  expect(result.results[0].error).toContain("early rejection");
  expect(result.results[0].observations.charges).toEqual([
    expect.objectContaining({ orderId: "late" }),
  ]);
});

it("rejects constant-output overfitting on genuinely different held-out custom inputs without leaking them to model tools", async () => {
  const record = newAiRun(custom, "holdout", "owner", "reservation");
  expect(JSON.stringify(modelContext(record))).not.toContain("9871");
  expect(JSON.stringify(publicAiRun(record))).not.toContain("9871");
  for (const kind of ["generated", "retry", "reverse"] as const) {
    if (kind === "retry") continue;
    expect(
      JSON.stringify(experimentFixtures(record, { seed: 42, kind })),
    ).not.toContain("9871");
  }
  const training = await executeSource({
    source: custom.source,
    contractId: "custom-json",
    fixtures: record.private.training,
    runner: local.runner,
  });
  expect(training.passed).toBe(true);
  const final = await executeSource({
    source: custom.source,
    contractId: "custom-json",
    fixtures: finalFixtures(record, 28),
    runner: local.runner,
  });
  expect(final.passed).toBe(false);
  expect(record.run.verificationScope).toBe("held-out-examples");
});

it("requires custom holdouts at admission and rejects duplicate or reordered diagnostic inputs", async () => {
  const request = (input: unknown) =>
    new Request("https://nightshift.example/api/ai-runs", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(input),
    });
  await expect(
    parseAiInput(request({ ...custom, validationExamples: undefined })),
  ).rejects.toMatchObject({ code: "CUSTOM_VALIDATION_REQUIRED" });
  expect(() =>
    assertValidationExamples({
      ...custom,
      validationExamples: [
        { input: { items: [2, 3, 1] }, expected: { total: 6 } },
      ],
    }),
  ).toThrow("must differ");
  expect(() =>
    assertValidationExamples({
      ...custom,
      validationExamples: [
        ...custom.validationExamples!,
        ...custom.validationExamples!,
      ],
    }),
  ).toThrow("must differ");
  await expect(parseAiInput(request(custom))).resolves.toEqual(custom);
});

it("terminates timed-out and native-memory-growing workers before executing the next fixture", async () => {
  for (const body of [
    "while(true){}",
    "const bytes=new Uint8Array(192*1024*1024);bytes.fill(1);while(true){}",
  ]) {
    const result = await executeSource({
      source: `export async function handle(event,state,api){if(event.stop){${body}}return event;}`,
      contractId: "custom-json",
      fixtures: [
        { id: "bounded", input: { stop: true }, expected: null },
        { id: "after", input: { value: 7 }, expected: { value: 7 } },
      ],
      fixtureTimeoutMs: body.startsWith("while") ? 300 : 2500,
      runner: local.runner,
    });
    expect(result.results[0].passed).toBe(false);
    expect(result.results[0].error).toContain(
      body.startsWith("while") ? "time allowance" : "memory growth allowance",
    );
    expect(result.results[1].passed).toBe(true);
  }
}, 15000);

it("retains archived v1 runtime and fixture generation while new runs use v2 checks", async () => {
  const [legacy, current] = await Promise.all([
    portableRuntimeFiles(LEGACY_SOURCE_RUNTIME_VERSION),
    portableRuntimeFiles(SOURCE_RUNTIME_VERSION),
  ]);
  expect(legacy.get("runner.mjs")).toContain(
    "nightshift-source-execution/1.0.0",
  );
  expect(legacy.get("runner.mjs")).not.toContain("memoryMonitor");
  expect(current.get("runner.mjs")).toContain("memoryMonitor");
  expect(current.get("oracle.mjs")).toContain("nightshift-source-oracle/2.0.0");
  const record = newAiRun(
    { contractId: "payments", source: custom.source },
    "version",
    "owner",
    "reservation",
  );
  expect(finalFixtures(record, 42)).toEqual(
    generateFixtures("payments", 42, undefined, {
      count: 16,
      provenance: "withheld",
      version: 2,
    }),
  );
  delete record.private.fixtureGeneratorVersion;
  expect(finalFixtures(record, 42)).toEqual(
    generateFixtures("payments", 42, undefined, {
      count: 16,
      provenance: "withheld",
      version: 1,
    }),
  );
  expect(JSON.stringify(finalFixtures(record, 42))).not.toContain(
    "concurrentGroup",
  );
});
