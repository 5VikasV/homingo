import { describe, it, expect, vi, afterAll } from "vitest";
import { readFileSync } from "node:fs";
import {
  AiRepairService,
  newAiRun,
  finalFixtures,
  digest,
} from "../src/server/ai-repair/service";
import {
  AiRunStore,
  descriptor,
  type StoredAiRun,
  type AiAction,
  type StepDescriptor,
} from "../src/server/ai-repair/store";
import {
  executeSource,
  sourceHash,
  fixtureHash,
} from "../src/server/ai-repair/executor";
import { createLocalSourceRunner } from "./helpers/ai-source-runner";
import type { AgentAction } from "../src/server/ai-repair/model";
import type { AiModelAttempt } from "../src/lib/ai-repair/run-types";
class MemoryStore extends AiRunStore {
  current: StoredAiRun;
  completed = new Map<string, StepDescriptor>();
  privateAttempts: AiModelAttempt[] = [];
  constructor(r: StoredAiRun) {
    super();
    this.current = structuredClone(r);
  }
  override async read() {
    return structuredClone(this.current);
  }
  override async claim(_id: string, action: AiAction, rev: number) {
    const old = this.completed.get(`${rev}:${action}`);
    if (old) return { cached: old };
    if (
      this.current.revision !== rev ||
      this.current.private.nextAction !== action
    )
      throw new Error("stale");
    return { record: structuredClone(this.current), lease: "lease" };
  }
  override async complete(r: StoredAiRun, _lease: string, action: AiAction) {
    const old = r.revision;
    r.revision++;
    this.current = structuredClone(r);
    const next = descriptor(r);
    this.completed.set(`${old}:${action}`, next);
    return next;
  }
  override async rememberSandbox(_id: string, id: string) {
    this.current.private.sandboxId = id;
    return true;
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
  override async attempts() {
    return structuredClone(this.privateAttempts);
  }
}
const local = createLocalSourceRunner();
afterAll(local.cleanup);
const source = "export async function handle(event,state,api){return event;}";
const repaired =
  "export async function handle(event,state,api){return {total:event.items.reduce((sum,item)=>sum+item,0)};}";
function initial() {
  return newAiRun(
    {
      contractId: "custom-json",
      source,
      examples: [{ input: { items: [3, 1, 2] }, expected: { total: 6 } }],
      relations: ["order-independent"],
    },
    "test-run",
    "owner",
    "reservation",
  );
}
describe("real source orchestration with an independent local execution harness", () => {
  it("commits unseen final inputs only after freezing source, while local evidence never becomes a cloud certificate", async () => {
    const store = new MemoryStore(initial()),
      finish = vi.fn(),
      stop = vi.fn();
    let calls = 0;
    const model = vi.fn(async (r: StoredAiRun) => {
      expect(r.private.finalFixtures).toHaveLength(0);
      calls++;
      const action: AgentAction =
        calls === 1
          ? { id: "inspect", name: "inspect", arguments: { kind: "evidence" } }
          : {
              id: "patch",
              name: "propose_patch",
              arguments: {
                source: repaired,
                rationale:
                  "The observed input was returned without summing its items.",
                evidenceIds: [
                  r.run.events.find((e) => e.kind === "baseline")!.id,
                ],
              },
            };
      const attempt: AiModelAttempt = {
        id: "m" + calls,
        at: new Date().toISOString(),
        provider: "OpenAI",
        model: "unit-provider-double",
        responseId: "unit-response-" + calls,
        inputTokens: 10,
        outputTokens: 10,
        reservedMicros: 30000,
        chargedMicros: 30000,
        status: "completed",
        toolActions: [{ name: action.name, arguments: action.arguments }],
      };
      store.privateAttempts.push(attempt);
      return { action, attempt };
    });
    const service = new AiRepairService({
      store,
      model,
      session: async () => ({
        sandboxId: "local-test",
        runner: local.runner,
        stop,
      }),
      execute: executeSource,
      finish,
    });
    for (
      let i = 0;
      i < 20 && store.current.private.nextAction !== "done";
      i++
    ) {
      const r = store.current;
      if (r.private.nextAction === "certify") {
        expect(r.run.certification?.candidateHash).toBe(sourceHash(repaired));
        expect(r.run.certification?.fixtureHash).toBe(
          fixtureHash(r.private.finalFixtures),
        );
        expect(
          r.private.finalFixtures.every((f) => f.provenance === "withheld"),
        ).toBe(true);
      }
      await service.advance(r.run.id, r.private.nextAction, r.revision);
    }
    expect(store.current.run.baseline?.passed).toBe(false);
    expect(store.current.run.candidates[0].verification?.passed).toBe(true);
    expect(store.current.run.finalVerification?.passed).toBe(true);
    expect(store.current.run.status).toBe("rejected");
    expect(store.current.run.providerEvidence).toBe("none");
    expect(model).toHaveBeenCalledTimes(2);
    expect(stop).toHaveBeenCalled();
    expect(finish).toHaveBeenCalledWith("reservation", "completed");
  }, 30000);
  it("repeated completed callback returns its recorded descriptor without another execution", async () => {
    const store = new MemoryStore(initial());
    const service = new AiRepairService({ store });
    const first = await service.advance("test-run", "prepare", 0);
    const next = await service.advance("test-run", "prepare", 0);
    expect(next).toEqual(first);
    expect(store.current.run.events).toHaveLength(1);
  });
  it("different final entropy creates distinct retained corpora and leaves training inputs unchanged", () => {
    const r = initial(),
      before = JSON.stringify(r.private.training);
    expect(fixtureHash(finalFixtures(r, 41))).not.toBe(
      fixtureHash(finalFixtures(r, 42)),
    );
    expect(JSON.stringify(r.private.training)).toBe(before);
    expect(digest(source)).not.toBe(digest(repaired));
  });
  it("n8n routes every actual action and rejects unsupported workflow states", () => {
    const file = JSON.parse(
      readFileSync("integrations/n8n/nightshift-ai-repair.json", "utf8"),
    );
    const routes = file.nodes.find(
      (n: { type: string }) => n.type === "n8n-nodes-base.switch",
    ).parameters.rules.values;
    expect(
      routes.map(
        (r: { conditions: { conditions: { rightValue: string }[] } }) =>
          r.conditions.conditions[0].rightValue,
      ),
    ).toEqual([
      "baseline",
      "model",
      "inspect",
      "experiment",
      "patch",
      "freeze",
      "certify",
      "finalize",
      "done",
    ]);
    expect(
      file.nodes.some(
        (n: { type: string }) => n.type === "n8n-nodes-base.stopAndError",
      ),
    ).toBe(true);
    expect(JSON.stringify(file)).not.toMatch(/sk-[A-Za-z0-9]{20}/);
  });
});
