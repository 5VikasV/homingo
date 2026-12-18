import { afterAll, expect, it, vi } from "vitest";
import {
  AiRepairService,
  newAiRun,
  observedEvidenceIds,
  verification,
} from "../src/server/ai-repair/service";
import { executeSource, sourceHash } from "../src/server/ai-repair/executor";
import {
  generateFixtures,
  targetContract,
} from "../src/lib/ai-repair/contracts";
import type { StoredAiRun } from "../src/server/ai-repair/store";
import type { AiModelAttempt } from "../src/lib/ai-repair/run-types";
import type { AgentAction } from "../src/server/ai-repair/model";
import { createLocalSourceRunner } from "./helpers/ai-source-runner";
import { ServiceTestStore } from "./helpers/ai-service-store";

const local = createLocalSourceRunner();
afterAll(local.cleanup);
const repair = `export async function handle(event,state,api){const key=JSON.stringify([event.tenant,event.orderId]);for(let attempt=0;attempt<3;attempt++){try{return await api.capture(key);}catch(error){if(attempt===2)throw error;}}}`;

async function pipeline(citation: (record: StoredAiRun) => string) {
  const target = targetContract("payments"),
    store = new ServiceTestStore(
      newAiRun(
        {
          contractId: "payments",
          source: target.source,
          examples: target.examples,
        },
        "citation-run",
        "owner",
        "allowance",
      ),
    );
  const execute = vi.fn(executeSource);
  const model = vi.fn(async (record: StoredAiRun) => {
    const action: AgentAction = {
      id: "unit-call",
      name: "propose_patch",
      arguments: {
        source: repair,
        rationale: "Address the observed executable payment check.",
        evidenceIds: [citation(record)],
      },
    };
    const attempt: AiModelAttempt = {
      id: "unit-attempt",
      at: new Date().toISOString(),
      provider: "OpenAI",
      model: "unit-provider-double",
      responseId: "resp_unit_self_citation",
      status: "completed",
      inputTokens: 0,
      outputTokens: 0,
      reservedMicros: 30_000,
      chargedMicros: 30_000,
      toolActions: [
        {
          name: action.name,
          arguments: { evidenceIds: action.arguments.evidenceIds },
        },
      ],
    };
    store.modelAttempts.push(attempt);
    return { action, attempt };
  });
  const service = new AiRepairService({
    store,
    model,
    execute,
    session: async () => ({
      sandboxId: "local-citations",
      runner: local.runner,
      stop: async () => undefined,
    }),
  });
  for (const action of ["prepare", "baseline", "model"] as const)
    await service.advance(store.current.run.id, action, store.current.revision);
  return { store, service, execute };
}

it("accepts an actual executed check citation and runs the proposed source against business invariants", async () => {
  const { store, service, execute } = await pipeline(
    (record) => record.run.baseline!.checks.find((check) => !check.passed)!.id,
  );
  const checkId = store.current.run.baseline!.checks.find(
    (check) => !check.passed,
  )!.id;
  expect(observedEvidenceIds(store.current).has(checkId)).toBe(true);
  await service.advance(store.current.run.id, "patch", store.current.revision);
  expect(execute).toHaveBeenCalledTimes(2);
  expect(store.current.run.candidates[0].sourceHash).toBe(sourceHash(repair));
  expect(store.current.run.candidates[0].verification?.passed).toBe(true);
  expect(store.current.run.candidates[0].verification?.provider).toBe(
    "local-process",
  );
  expect(store.current.private.nextAction).toBe("freeze");
  const fixtures = generateFixtures("payments", 123456, undefined, {
    count: 1,
    provenance: "withheld",
  });
  const final = verification(
    await executeSource({
      source: repair,
      contractId: "payments",
      fixtures,
      runner: local.runner,
    }),
  );
  store.current.run.candidates[0].certification = final;
  store.current.run.experiments.push({
    id: "observed-experiment",
    reason: "Retained independently executed controls",
    fixtures,
    verification: final,
  });
  store.current.private.finalFixtures = generateFixtures(
    "payments",
    654321,
    undefined,
    { count: 1, provenance: "withheld" },
  );
  const ids = observedEvidenceIds(store.current);
  expect(ids.has(final.checks[0].id)).toBe(true);
  expect(ids.has(fixtures[0].id)).toBe(true);
  expect(ids.has("observed-experiment")).toBe(true);
  expect(ids.has(store.current.private.finalFixtures[0].id)).toBe(false);
  expect(ids.has("resp_unit_self_citation")).toBe(false);
}, 30_000);

it.each(["unknown-check", "provider-response", "model-event"])(
  "rejects %s citations before executing a candidate",
  async (kind) => {
    const { store, service, execute } = await pipeline(() =>
      kind === "provider-response"
        ? "resp_unit_self_citation"
        : "generated-unexecuted:payment-unique",
    );
    if (kind === "model-event")
      store.current.private.pendingTool!.arguments.evidenceIds = [
        store.current.run.events.find((event) => event.kind === "model")!.id,
      ];
    await expect(
      service.advance(store.current.run.id, "patch", store.current.revision),
    ).rejects.toMatchObject({ code: "UNOBSERVED_EVIDENCE" });
    expect(execute).toHaveBeenCalledTimes(1);
    expect(store.current.run.candidates).toHaveLength(0);
    expect(store.current.run.status).toBe("failed");
  },
  30_000,
);
