import { describe, it, expect, vi } from "vitest";
import { newAiRun } from "../src/server/ai-repair/service";
import { callRepairModel, modelContext } from "../src/server/ai-repair/model";
import { AI_LIMITS, AI_MODEL } from "../src/server/ai-repair/config";
import type { AiModelAttempt } from "../src/lib/ai-repair/run-types";
function record() {
  const r = newAiRun(
    {
      contractId: "custom-json",
      source: "export async function handle(event,state,api){return event;}",
      examples: [{ input: { items: [3, 1, 2] }, expected: { total: 6 } }],
      relations: ["order-independent"],
    },
    "test-run",
    "owner",
    "reservation",
  );
  r.private.finalFixtures = [
    {
      id: "secret-final",
      input: { secret: "server-only-final-corpus" },
      expected: 42,
    },
  ];
  r.run.events.push({
    id: "observed-failure",
    at: new Date().toISOString(),
    kind: "baseline",
    title: "Failure observed",
    detail: "Expected total did not match.",
  });
  return r;
}
function budget() {
  const attempt: AiModelAttempt = {
    id: "attempt-1",
    at: new Date().toISOString(),
    provider: "OpenAI",
    model: AI_MODEL,
    inputTokens: 0,
    outputTokens: 0,
    reservedMicros: AI_LIMITS.attemptMicros,
    chargedMicros: AI_LIMITS.attemptMicros,
    status: "reserved",
    toolActions: [],
  };
  return {
    reserveModel: vi.fn(async () => structuredClone(attempt)),
    finishModel: vi.fn(async () => undefined),
  };
}
describe("bounded model-driven source repair", () => {
  it("reserves before requesting a real structured action and never supplies final fixtures", async () => {
    const r = record(),
      b = budget();
    let payload: Record<string, unknown> | undefined;
    const fetcher = vi.fn(async (_url: unknown, init?: RequestInit) => {
      expect(b.reserveModel).toHaveBeenCalledOnce();
      payload = JSON.parse(String(init?.body));
      expect(JSON.stringify(payload)).not.toContain("server-only-final-corpus");
      return Response.json({
        id: "observed-provider-response",
        status: "completed",
        usage: { input_tokens: 100, output_tokens: 50 },
        output: [
          {
            type: "function_call",
            name: "inspect",
            call_id: "call-1",
            arguments: '{"kind":"evidence"}',
          },
        ],
      });
    });
    const result = await callRepairModel(r, b, fetcher as typeof fetch);
    expect(result.action.name).toBe("inspect");
    expect(result.attempt.responseId).toBe("observed-provider-response");
    expect(result.attempt.chargedMicros).toBe(AI_LIMITS.attemptMicros);
    expect(payload).toMatchObject({
      model: AI_MODEL,
      store: false,
      tool_choice: "required",
      reasoning: { effort: "medium" },
    });
    expect(b.finishModel).toHaveBeenCalledWith(
      expect.objectContaining({
        status: "completed",
        inputTokens: 100,
        outputTokens: 50,
      }),
    );
  });
  it("retains the full reservation when a provider request fails", async () => {
    const b = budget();
    await expect(
      callRepairModel(
        record(),
        b,
        vi.fn(async () => new Response("", { status: 429 })) as typeof fetch,
      ),
    ).rejects.toThrow("reserved allowance remains charged");
    expect(b.reserveModel).toHaveBeenCalledOnce();
    expect(b.finishModel).toHaveBeenCalledWith(
      expect.objectContaining({
        status: "failed",
        chargedMicros: AI_LIMITS.attemptMicros,
      }),
    );
  });
  it("a denied reservation makes no model request", async () => {
    const b = budget();
    b.reserveModel.mockRejectedValue(new Error("budget exhausted"));
    const fetcher = vi.fn();
    await expect(
      callRepairModel(record(), b, fetcher as typeof fetch),
    ).rejects.toThrow("budget exhausted");
    expect(fetcher).not.toHaveBeenCalled();
  });
  it("rejects incomplete or unsupported actions without inventing a patch", async () => {
    for (const body of [
      { id: "p", status: "incomplete", output: [] },
      {
        id: "p",
        status: "completed",
        output: [
          { type: "function_call", name: "declare_success", arguments: "{}" },
        ],
      },
      {
        id: "p",
        status: "completed",
        output: [
          { type: "function_call", name: "inspect", arguments: "bad json" },
        ],
      },
    ]) {
      const b = budget();
      await expect(
        callRepairModel(
          record(),
          b,
          vi.fn(async () => Response.json(body)) as typeof fetch,
        ),
      ).rejects.toThrow();
      expect(b.finishModel).toHaveBeenCalledWith(
        expect.objectContaining({ status: "failed" }),
      );
    }
  });
  it("caps oversized contexts before any provider reservation", async () => {
    const r = record();
    r.private.conversation = [{ observation: "x".repeat(25000) }];
    const b = budget(),
      f = vi.fn();
    await expect(callRepairModel(r, b, f as typeof fetch)).rejects.toThrow(
      "input budget",
    );
    expect(b.reserveModel).not.toHaveBeenCalled();
    expect(f).not.toHaveBeenCalled();
    expect(JSON.stringify(modelContext(r))).not.toContain(
      "server-only-final-corpus",
    );
  });
  it("retains actual provider identifiers and usage for an incomplete charged response without promoting it", async () => {
    const b = budget();
    await expect(
      callRepairModel(
        record(),
        b,
        vi.fn(async () =>
          Response.json({
            id: "observed-incomplete-response",
            status: "incomplete",
            usage: { input_tokens: 270, output_tokens: 3000 },
            output: [],
          }),
        ) as typeof fetch,
      ),
    ).rejects.toThrow("complete structured action");
    expect(b.finishModel).toHaveBeenCalledWith(
      expect.objectContaining({
        status: "failed",
        providerStatus: "incomplete",
        reasoningEffort: "medium",
        responseId: "observed-incomplete-response",
        inputTokens: 270,
        outputTokens: 3000,
        chargedMicros: AI_LIMITS.attemptMicros,
      }),
    );
  });
});
