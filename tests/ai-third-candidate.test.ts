import { afterAll, expect, it, vi } from "vitest";
import { AiRepairService, newAiRun } from "../src/server/ai-repair/service";
import {
  AiRunStore,
  descriptor,
  type AiAction,
  type StepDescriptor,
  type StoredAiRun,
} from "../src/server/ai-repair/store";
import {
  executeSource,
  fixtureHash,
  sourceHash,
} from "../src/server/ai-repair/executor";
import { targetContract } from "../src/lib/ai-repair/contracts";
import type { RepairFixture } from "../src/lib/ai-repair/types";
import type { AiModelAttempt } from "../src/lib/ai-repair/run-types";
import type { AgentAction } from "../src/server/ai-repair/model";
import { createLocalSourceRunner } from "./helpers/ai-source-runner";

/** In-memory persistence only; the production service, source runner and business oracle execute unchanged. */
class PipelineStore extends AiRunStore {
  current: StoredAiRun;
  operations = new Map<string, StepDescriptor>();
  modelAttempts: AiModelAttempt[] = [];
  constructor(record: StoredAiRun) {
    super();
    this.current = structuredClone(record);
  }
  override async read() {
    return structuredClone(this.current);
  }
  override async claim(_id: string, action: AiAction, revision: number) {
    const old = this.operations.get(`${revision}:${action}`);
    if (old) return { cached: old };
    if (
      revision !== this.current.revision ||
      action !== this.current.private.nextAction
    )
      throw new Error("Stale service action");
    return {
      record: structuredClone(this.current),
      lease: `lease-${revision}`,
    };
  }
  override async complete(
    record: StoredAiRun,
    _lease: string,
    action: AiAction,
  ) {
    const prior = record.revision++;
    this.current = structuredClone(record);
    const next = descriptor(record);
    this.operations.set(`${prior}:${action}`, next);
    return next;
  }
  override async rememberSandbox(_id: string, sandboxId: string) {
    this.current.private.sandboxId = sandboxId;
    return true;
  }
  override async attempts() {
    return structuredClone(this.modelAttempts);
  }
  override async terminate(
    _id: string,
    status: "cancelled" | "failed",
    message: string,
  ) {
    this.current.run.status = status;
    this.current.run.error = message;
    this.current.private.nextAction = "done";
    return structuredClone(this.current);
  }
}

const local = createLocalSourceRunner();
afterAll(local.cleanup);

it("continues beyond two rejected payment candidates and tests a third repair against a fresh withheld corpus", async () => {
  const target = targetContract("payments"),
    store = new PipelineStore(
      newAiRun(
        {
          contractId: "payments",
          source: target.source,
          examples: target.examples,
        },
        "three-candidates",
        "owner",
        "allowance",
      ),
    );
  const sources = [
    `export async function handle(event, state, api) {
      state.charges = state.charges || {};
      const key = event.tenant + ':' + event.orderId;
      if (state.charges[key]) return state.charges[key];
      const charge = await api.capture(key);
      state.charges[key] = charge;
      return charge;
    }`,
    `export async function handle(event, state, api) {
      const key = event.tenant + ':' + event.orderId;
      for (let attempt = 0; attempt < 3; attempt++) {
        try { return await api.capture(key); }
        catch (error) { if (attempt === 2) throw error; }
      }
    }`,
    `export async function handle(event, state, api) {
      const key = JSON.stringify([event.tenant, event.orderId]);
      for (let attempt = 0; attempt < 3; attempt++) {
        try { return await api.capture(key); }
        catch (error) { if (attempt === 2) throw error; }
      }
    }`,
  ];
  let calls = 0;
  const model = vi.fn(async (record: StoredAiRun) => {
    calls++;
    expect(calls).toBeLessThanOrEqual(3);
    if (calls === 2) {
      expect(record.run.candidates[0].verification?.passed).toBe(false);
      expect(
        record.run.candidates[0].verification?.checks.some(
          (check) =>
            !check.passed && check.detail.includes("Acknowledgement lost"),
        ),
      ).toBe(true);
    }
    if (calls === 3) {
      expect(record.run.candidates).toHaveLength(2);
      expect(record.run.candidates[1].verification?.passed).toBe(true);
      expect(record.run.candidates[1].certification?.passed).toBe(false);
      expect(
        record.run.candidates[1].certification?.checks.some(
          (check) => !check.passed && check.id.endsWith(":payment-unique"),
        ),
      ).toBe(true);
      expect(
        record.private.conversation.some(
          (entry) => entry.action === "bounded-counterexample",
        ),
      ).toBe(true);
    }
    const observed = record.run.events.filter(
      (event) => event.kind === "baseline" || event.kind === "verification",
    );
    const action: AgentAction = {
      id: `unit-patch-${calls}`,
      name: "propose_patch",
      arguments: {
        source: sources[calls - 1],
        rationale:
          "The next source revision addresses the observed executable business checks.",
        evidenceIds: [observed.at(-1)!.id],
      },
    };
    const attempt: AiModelAttempt = {
      id: `unit-attempt-${calls}`,
      at: new Date().toISOString(),
      provider: "OpenAI",
      model: "unit-provider-double",
      responseId: `unit-response-${calls}`,
      inputTokens: 0,
      outputTokens: 0,
      reservedMicros: 30_000,
      chargedMicros: 30_000,
      status: "completed",
      toolActions: [
        {
          name: action.name,
          arguments: { sourceBytes: sources[calls - 1].length },
        },
      ],
    };
    store.modelAttempts.push(attempt);
    return { action, attempt };
  });
  const stop = vi.fn(),
    finish = vi.fn();
  const service = new AiRepairService({
    store,
    model,
    execute: executeSource,
    session: async () => ({
      sandboxId: "local-three-candidates",
      runner: local.runner,
      stop,
    }),
    finish,
  });
  const committed: {
    candidateHash: string;
    fixtureHash: string;
    fixtures: RepairFixture[];
  }[] = [];
  for (
    let steps = 0;
    steps < 30 && store.current.private.nextAction !== "done";
    steps++
  ) {
    const record = store.current;
    if (record.private.nextAction === "certify") {
      expect(record.run.certification?.candidateHash).toBe(
        sourceHash(record.run.candidates.at(-1)!.source),
      );
      expect(record.run.certification?.fixtureHash).toBe(
        fixtureHash(record.private.finalFixtures),
      );
      expect(
        record.private.finalFixtures.every(
          (fixture) => fixture.provenance === "withheld",
        ),
      ).toBe(true);
      committed.push({
        candidateHash: record.run.certification!.candidateHash,
        fixtureHash: record.run.certification!.fixtureHash,
        fixtures: structuredClone(record.private.finalFixtures),
      });
    }
    await service.advance(
      record.run.id,
      record.private.nextAction,
      record.revision,
    );
  }
  expect(store.current.private.nextAction).toBe("done");
  expect(model).toHaveBeenCalledTimes(3);
  expect(store.current.run.candidates).toHaveLength(3);
  const [ackFailure, overfitted, stronger] = store.current.run.candidates;
  expect(ackFailure.verification?.passed).toBe(false);
  expect(overfitted.verification?.passed).toBe(true);
  expect(overfitted.certification?.passed).toBe(false);
  expect(stronger.verification?.passed).toBe(true);
  expect(stronger.certification?.passed).toBe(true);
  expect(committed).toHaveLength(2);
  expect(committed[0].candidateHash).toBe(overfitted.sourceHash);
  expect(committed[1].candidateHash).toBe(stronger.sourceHash);
  expect(committed[0].fixtureHash).not.toBe(committed[1].fixtureHash);
  expect(committed.every((corpus) => corpus.fixtures.length === 16)).toBe(true);
  expect(store.current.run.finalVerification?.passed).toBe(true);
  expect(store.current.run.finalVerification?.fixtureHash).toBe(
    committed[1].fixtureHash,
  );
  expect(store.current.run.finalVerification?.provider).toBe("local-process");
  expect(store.current.run.status).toBe("rejected");
  expect(store.current.run.providerEvidence).toBe("none");
  expect(store.current.run.usage).toMatchObject({
    attempts: 3,
    spentMicros: 90_000,
  });
  expect(stop).toHaveBeenCalled();
  expect(finish).toHaveBeenCalledWith("allowance", "completed");
}, 30_000);
