import { afterAll, describe, expect, it, vi } from "vitest";
import {
  callRepairModel,
  modelContext,
  modelToolPolicy,
} from "../src/server/ai-repair/model";
import {
  AiRepairService,
  newAiRun,
  verification,
} from "../src/server/ai-repair/service";
import {
  AiRunStore,
  descriptor,
  type StoredAiRun,
} from "../src/server/ai-repair/store";
import { AI_LIMITS, AI_MODEL } from "../src/server/ai-repair/config";
import {
  TARGET_CONTRACTS,
  generateFixtures,
} from "../src/lib/ai-repair/contracts";
import type { AiModelAttempt } from "../src/lib/ai-repair/run-types";
import { executeSource } from "../src/server/ai-repair/executor";
import { createLocalSourceRunner } from "./helpers/ai-source-runner";
const { runner, cleanup } = createLocalSourceRunner();
afterAll(cleanup);
function record() {
  const r = newAiRun(
    { contractId: "payments", source: TARGET_CONTRACTS.payments.source },
    "unit-progress",
    "owner",
    "reservation",
  );
  r.run.events.push({
    id: "observed-baseline",
    at: new Date().toISOString(),
    kind: "baseline",
    title: "Failure observed",
    detail: "The retained baseline violated payment uniqueness.",
  });
  return r;
}
function attempt(name: string, index: number): AiModelAttempt {
  return {
    id: `unit-attempt-${index}`,
    at: new Date().toISOString(),
    provider: "OpenAI",
    model: AI_MODEL,
    responseId: `unit-response-${index}`,
    inputTokens: 10,
    outputTokens: 10,
    reservedMicros: AI_LIMITS.attemptMicros,
    chargedMicros: AI_LIMITS.attemptMicros,
    status: "completed",
    toolActions: [
      {
        name,
        arguments: name === "inspect" ? { kind: "source", offset: 0 } : {},
      },
    ],
  };
}
function budget(index: number) {
  return {
    reserveModel: vi.fn(async () => ({
      ...attempt("propose_patch", index),
      status: "reserved" as const,
    })),
    finishModel: vi.fn(async () => undefined),
  };
}
const source = `export async function handle(event,state,api){for(let i=0;i<3;i++){try{return await api.capture(JSON.stringify([event.tenant,event.orderId]));}catch(error){if(i===2)throw error;}}}`;
function response(name = "propose_patch") {
  return Response.json({
    id: "unit-provider-response",
    status: "completed",
    usage: { input_tokens: 100, output_tokens: 100 },
    output: [
      {
        type: "function_call",
        name,
        call_id: "unit-call",
        arguments: JSON.stringify(
          name === "propose_patch"
            ? {
                source,
                rationale: "The observed retry produced another charge.",
                evidenceIds: ["observed-baseline"],
              }
            : name === "run_experiment"
              ? {
                  seed: 2026,
                  kind: "generated",
                  reason:
                    "Investigate the executed final-check failure with a fresh diagnostic workload.",
                }
              : { kind: "source", offset: 0 },
        ),
      },
    ],
  });
}
describe("bounded agent progress", () => {
  it("forces a real patch proposal on call three instead of spending all six calls inspecting", async () => {
    const r = record();
    expect(modelToolPolicy(r).patchRequired).toBe(false);
    r.run.modelAttempts = [attempt("inspect", 1), attempt("inspect", 2)];
    const policy = modelToolPolicy(r);
    expect(policy.patchRequired).toBe(true);
    expect(policy.diagnosticCallsSincePatch).toBe(2);
    expect(policy.availableTools).toEqual(["propose_patch"]);
    let payload: Record<string, unknown> | undefined;
    const b = budget(3),
      fetcher = vi.fn(async (_url: unknown, init?: RequestInit) => {
        payload = JSON.parse(String(init?.body));
        return response();
      });
    const result = await callRepairModel(r, b, fetcher as typeof fetch);
    expect(result.action.name).toBe("propose_patch");
    expect(payload?.tool_choice).toBe("required");
    expect(
      (payload?.tools as { name: string }[]).map((tool) => tool.name),
    ).toEqual(["propose_patch"]);
    expect(b.reserveModel).toHaveBeenCalledOnce();
    expect(b.finishModel).toHaveBeenCalledWith(
      expect.objectContaining({ status: "completed" }),
    );
  });
  it("reserves revision progress after at most one further diagnostic request", async () => {
    const r = record();
    r.run.modelAttempts = [
      attempt("inspect", 1),
      attempt("inspect", 2),
      attempt("propose_patch", 3),
    ];
    r.run.candidates = [
      {
        id: "unit-candidate",
        source,
        sourceHash: "unit-hash",
        rationale: "Unit fixture",
        evidenceIds: ["observed-baseline"],
        createdAt: new Date().toISOString(),
      },
    ];
    expect(modelToolPolicy(r).patchRequired).toBe(false);
    r.run.modelAttempts.push(attempt("inspect", 4));
    expect(modelToolPolicy(r).patchRequired).toBe(true);
    expect(modelToolPolicy(r).diagnosticCallsSincePatch).toBe(1);
    let payload: Record<string, unknown> | undefined;
    const result = await callRepairModel(
      r,
      budget(5),
      vi.fn(async (_url: unknown, init?: RequestInit) => {
        payload = JSON.parse(String(init?.body));
        return response();
      }) as typeof fetch,
    );
    expect(result.action.name).toBe("propose_patch");
    expect(payload?.tool_choice).toBe("required");
    expect(
      (payload?.tools as { name: string }[]).map((tool) => tool.name),
    ).toEqual(["propose_patch"]);
  });
  it("rejects an out-of-policy returned action even when the provider response is otherwise well formed", async () => {
    const r = record();
    r.run.modelAttempts = [attempt("inspect", 1), attempt("inspect", 2)];
    const b = budget(3);
    await expect(
      callRepairModel(
        r,
        b,
        vi.fn(async () => response("inspect")) as typeof fetch,
      ),
    ).rejects.toThrow();
    expect(b.finishModel).toHaveBeenCalledWith(
      expect.objectContaining({ status: "failed" }),
    );
  });
  it("offers a fresh experiment after real withheld failures instead of inspecting the passing training ledger", async () => {
    const r = record();
    const weak = `export async function handle(event,state,api){for(let i=0;i<3;i++){try{return await api.capture(event.tenant+':'+event.orderId);}catch(error){if(i===2)throw error;}}}`;
    const certification = verification(
      await executeSource({
        source: weak,
        contractId: "payments",
        fixtures: generateFixtures("payments", 2026, undefined, {
          count: 16,
          provenance: "withheld",
        }),
        runner,
      }),
    );
    expect(certification.passed).toBe(false);
    r.run.candidates.push({
      id: "candidate-withheld-failure",
      source: weak,
      sourceHash: certification.sourceHash,
      rationale: "Observed diagnostic repair",
      evidenceIds: ["observed-baseline"],
      createdAt: new Date().toISOString(),
      certification,
    });
    r.run.modelAttempts = [attempt("propose_patch", 1)];
    expect(modelToolPolicy(r).availableTools).toEqual(["run_experiment"]);
    let payload: Record<string, unknown> | undefined;
    await callRepairModel(
      r,
      budget(2),
      vi.fn(async (_url: unknown, init?: RequestInit) => {
        payload = JSON.parse(String(init?.body));
        return response("run_experiment");
      }) as typeof fetch,
    );
    expect(
      (payload?.tools as { name: string }[]).map((tool) => tool.name),
    ).toEqual(["run_experiment"]);
    r.run.modelAttempts.push(attempt("run_experiment", 2));
    expect(modelToolPolicy(r).availableTools).toEqual(["propose_patch"]);
  });
  it("supplies observed baseline runtime errors while keeping final fixtures out of model context", async () => {
    const r = record();
    r.run.baseline = verification(
      await executeSource({
        source: `export async function handle(event,state,api){return await api.capturePayment(event.orderId);}`,
        contractId: "payments",
        fixtures: r.private.training,
        runner,
      }),
    );
    r.private.finalFixtures = [
      {
        id: "sealed-final",
        input: { sealed: "unseen-final-sentinel" },
        expected: 1,
      },
    ];
    const serialized = JSON.stringify(modelContext(r));
    expect(serialized).toContain("capturePayment");
    expect(serialized).toContain("not a function");
    expect(serialized).not.toContain("unseen-final-sentinel");
    expect(serialized).not.toContain("sealed-final");
  });
  it("reports a complete source inspection as complete rather than perpetually truncated", async () => {
    const r = record();
    r.private.nextAction = "inspect";
    r.private.pendingTool = {
      id: "inspect-call",
      name: "inspect",
      arguments: { kind: "source", offset: 0 },
    };
    class InspectStore extends AiRunStore {
      override async claim() {
        return { record: r, lease: "unit-lease" };
      }
      override async complete(updated: StoredAiRun) {
        updated.revision++;
        return descriptor(updated);
      }
    }
    const service = new AiRepairService({ store: new InspectStore() });
    await service.advance(r.run.id, "inspect", 0);
    const last = r.private.conversation.at(-1) as {
      observation: {
        source: string;
        totalCharacters: number;
        truncated: boolean;
      };
    };
    expect(last.observation.source).toBe(r.run.originalSource);
    expect(last.observation.totalCharacters).toBe(r.run.originalSource.length);
    expect(last.observation.truncated).toBe(false);
  });
});
