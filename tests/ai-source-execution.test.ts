import { afterAll, describe, expect, it } from "vitest";
import {
  STARTER_TARGETS,
  generateFixtures,
  trainingFixtures,
} from "../src/lib/ai-repair/contracts";
import { validateSource } from "../src/lib/ai-repair/source";
import {
  executeSource,
  validateFixtures,
} from "../src/server/ai-repair/executor";
import type { ContractId } from "../src/lib/ai-repair/types";

import { createLocalSourceRunner } from "./helpers/ai-source-runner";

const { runner: localRunner, cleanup } = createLocalSourceRunner();
afterAll(cleanup);
const repairs: Record<Exclude<ContractId, "custom-json">, string> = {
  payments: `export async function handle(event, state, api) { const key = JSON.stringify([event.tenant,event.orderId]); for(let attempt=0;attempt<3;attempt++){try{return await api.capture(key);}catch(error){if(attempt===2)throw error;}} }`,
  cache: `export async function handle(event, state, api) { state.cache=state.cache||{}; const key=JSON.stringify([event.tenant,event.currency,event.productId,event.version]); if(!state.cache[key])state.cache[key]=await api.catalog(); return state.cache[key]; }`,
  webhooks: `export async function handle(event, state, api) { state.orders=state.orders||{}; const previous=state.orders[event.orderId]; if(previous && event.sequence<=previous.sequence)return previous; const result=await api.apply(); state.orders[event.orderId]=result; return result; }`,
  inventory: `export async function handle(event,state,api) { for(let attempt=0;attempt<10;attempt++){const stock=await api.readStock();if(stock.available<event.quantity)return {ok:false};await api.yield();const result=await api.writeReservation({available:stock.available-event.quantity,expectedVersion:stock.version});if(result.ok)return result;}return {ok:false}; }`,
  refunds: `export async function handle(event,state,api) { state.done=state.done||{};const key=JSON.stringify([event.refundId]);if(state.done[key])return state.done[key];const balance=await api.balance();if(event.amount>balance.captured-balance.refunded)return {ok:false};const result=await api.refund(key);state.done[key]=result;return result; }`,
  accounting: `export async function handle(event,state,api) { return await api.post({debit:event.amount,credit:event.amount,key:JSON.stringify([event.tenant,event.invoiceId])}); }`,
};
describe("actual generated-source execution", () => {
  it.each(STARTER_TARGETS.filter((target) => target.id !== "custom-json"))(
    "$id: executes distinct faulty and repaired handler bytes",
    async (target) => {
      const broken = await executeSource({
        source: target.source,
        contractId: target.id,
        fixtures: trainingFixtures(target.id),
        runner: localRunner,
      });
      expect(broken.passed).toBe(false);
      expect(
        broken.results.some((row) => row.checks.some((check) => !check.passed)),
      ).toBe(true);
      const fixture = generateFixtures(target.id, 24681357, undefined, {
        count: 2,
        provenance: "withheld",
      });
      const repaired = await executeSource({
        source: repairs[target.id as keyof typeof repairs],
        contractId: target.id,
        fixtures: fixture,
        runner: localRunner,
      });
      expect(repaired.passed, JSON.stringify(repaired.results)).toBe(true);
      expect(repaired.sourceHash).not.toBe(broken.sourceHash);
      expect(repaired.installedSourceHash).toBe(repaired.sourceHash);
      expect(repaired.executionProvider).toBe("local-process");
      expect(repaired.receipt.completed).toBe(true);
    },
    20_000,
  );
  it("executes custom code against user expectations rather than selecting a policy", async () => {
    const result = await executeSource({
      source: `export async function handle(event,state,api){ return { total: event.items.reduce((sum,value)=>sum+value,0) }; }`,
      contractId: "custom-json",
      fixtures: [
        {
          id: "custom-a",
          input: { items: [8, -2, 3] },
          expected: { total: 9 },
        },
        { id: "custom-b", input: { items: [0, 7] }, expected: { total: 7 } },
      ],
      runner: localRunner,
    });
    expect(result.passed).toBe(true);
  });
  it("keeps process, network and filesystem capabilities outside the candidate compartment", async () => {
    const result = await executeSource({
      source: `export async function handle(event,state,api){ let escaped=false; try { api.constructor.constructor('return process')(); escaped=true; } catch(error) {} return {process:typeof process,require:typeof require,fetch:typeof fetch,escaped}; }`,
      contractId: "custom-json",
      fixtures: [
        {
          id: "isolation",
          input: {},
          expected: {
            process: "undefined",
            require: "undefined",
            fetch: "undefined",
            escaped: false,
          },
        },
      ],
      runner: localRunner,
    });
    expect(result.passed, JSON.stringify(result.results)).toBe(true);
  });
  it("terminates a non-returning handler without marking the corpus passing", async () => {
    const result = await executeSource({
      source: `export async function handle(event,state,api){ while(true){} }`,
      contractId: "custom-json",
      fixtures: [{ id: "loop", input: {}, expected: null }],
      runner: localRunner,
      fixtureTimeoutMs: 300,
    });
    expect(result.passed).toBe(false);
    expect(result.results[0].error).toContain("time allowance");
  });
  it("retains committed financial evidence when the editable handler throws", async () => {
    const result = await executeSource({
      source: `export async function handle(event,state,api){return await api.capture(event.orderId);}`,
      contractId: "payments",
      fixtures: trainingFixtures("payments"),
      runner: localRunner,
    });
    expect(result.passed).toBe(false);
    expect(result.results[0].error).toContain("Acknowledgement lost");
    expect(result.results[0].observations.charges).toHaveLength(1);
    expect(
      result.results[0].trace.some((event) => event.kind === "capture"),
    ).toBe(true);
  });
  it("does not accept success-shaped candidate outputs as ledger proof", async () => {
    const result = await executeSource({
      source: `export async function handle(event,state,api){ return {ok:true,passed:true}; }`,
      contractId: "accounting",
      fixtures: trainingFixtures("accounting"),
      runner: localRunner,
    });
    expect(result.passed).toBe(false);
    expect(
      result.results[0].checks.find((check) => check.id === "accounting-unique")
        ?.passed,
    ).toBe(false);
  });
  it("checks repeated custom requests in the same state against the declared expected output", async () => {
    const fixtures = [
      {
        id: "custom-retry",
        input: { value: 3 },
        expected: { value: 3 },
        relation: {
          kind: "retry-idempotency" as const,
          sourceFixtureId: "user-example",
        },
      },
    ];
    const good = await executeSource({
      source: `export async function handle(event,state,api){return event;}`,
      contractId: "custom-json",
      fixtures,
      runner: localRunner,
    });
    expect(good.passed).toBe(true);
    expect(good.results[0].outputs).toHaveLength(2);
    const bad = await executeSource({
      source: `export async function handle(event,state,api){state.n=(state.n||0)+1;return {value:event.value*state.n};}`,
      contractId: "custom-json",
      fixtures,
      runner: localRunner,
    });
    expect(bad.passed).toBe(false);
  });
  it("rejects altered installed hashes and incomplete result corpora", async () => {
    await expect(
      executeSource({
        source: STARTER_TARGETS[0].source,
        contractId: "payments",
        fixtures: trainingFixtures("payments"),
        runner: async (input) => ({
          installedSourceHash: "wrong",
          results: [],
          completed: true,
          exitCode: 0,
          provider: "local-process",
        }),
      }),
    ).rejects.toThrow("complete execution");
  });
  it("rejects contradictory or malformed contract fixtures before launching any runner", () => {
    expect(() =>
      validateFixtures("inventory", [
        {
          id: "bad",
          input: { initial: { stock: -1 }, events: [{ id: "a", quantity: 1 }] },
        },
      ]),
    ).toThrow();
    expect(() =>
      validateFixtures("payments", [
        {
          id: "bad",
          input: {
            events: [
              {
                id: "a",
                tenant: "t",
                orderId: "o",
                currency: "USD",
                amount: 1,
              },
              {
                id: "b",
                tenant: "t",
                orderId: "o",
                currency: "USD",
                amount: 2,
              },
            ],
          },
        },
      ]),
    ).toThrow("authoritative");
    expect(() =>
      validateFixtures("cache", [
        {
          id: "bad",
          input: { initial: { catalog: [] }, events: [{ id: "a" }] },
        },
      ]),
    ).toThrow("catalog");
  });
  it("rejects imports, alternate module shapes and oversized source before execution", () => {
    for (const source of [
      `import fs from 'node:fs'; export async function handle(e,s,a){return 1;}`,
      `export async function handle(e,s,a){return import('node:fs');}`,
      `export const handle=()=>1;`,
      `export async function handle(e,s,a){return 1;}\nexport const x=1;`,
    ])
      expect(() => validateSource(source)).toThrow();
    expect(() => validateSource(" ".repeat(25000))).toThrow("24 KiB");
  });
});
