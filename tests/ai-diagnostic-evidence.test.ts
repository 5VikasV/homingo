import { afterAll, describe, expect, it } from "vitest";
import {
  diagnosticEvidence,
  DIAGNOSTIC_EVIDENCE_MAX_CHARACTERS,
} from "../src/server/ai-repair/evidence";
import {
  experimentFixtures,
  newAiRun,
  verification,
} from "../src/server/ai-repair/service";
import { executeSource } from "../src/server/ai-repair/executor";
import { createLocalSourceRunner } from "./helpers/ai-source-runner";

const { runner, cleanup } = createLocalSourceRunner();
afterAll(cleanup);
const ambiguousKeySource = `export async function handle(event,state,api){for(let attempt=0;attempt<3;attempt++){try{return await api.capture(event.tenant+':'+event.orderId);}catch(error){if(attempt===2)throw error;}}}`;

function paymentRecord() {
  return newAiRun(
    { contractId: "payments", source: ambiguousKeySource },
    "unit-diagnostic-evidence",
    "owner",
    "allowance",
  );
}

describe("model-requested diagnostic counterexamples", () => {
  it("reveals an actually executed generated identity collision without revealing the final corpus", async () => {
    const record = paymentRecord();
    const seed = 712345;
    const fixtures = experimentFixtures(record, { seed, kind: "generated" });
    const execution = await executeSource({
      source: ambiguousKeySource,
      contractId: "payments",
      fixtures,
      runner,
    });
    expect(execution.passed).toBe(false);
    record.run.experiments.push({
      id: "requested-generated-experiment",
      reason: "Challenge the observed identity key with generated requests.",
      fixtures,
      verification: verification(execution),
    });
    record.private.finalFixtures = [
      {
        id: "private-final-fixture-id",
        provenance: "withheld",
        input: { secret: "hidden-final-fixture-sentinel" },
      },
    ];
    const evidence = diagnosticEvidence(record);
    expect(evidence?.experimentId).toBe("requested-generated-experiment");
    expect(evidence?.sourceHash).toBe(execution.sourceHash);
    expect(evidence?.fixtureHash).toBe(execution.fixtureHash);
    const collision = evidence!.counterexamples[0];
    expect(collision.seed).toBe(seed);
    expect(collision.inputExcerpt).toContain(`"tenant":"org:${seed}"`);
    expect(collision.inputExcerpt).toContain('"tenant":"org"');
    expect(collision.inputExcerpt).toContain(`"orderId":"${seed}:order-`);
    expect(collision.failedChecks.length).toBeGreaterThan(0);
    expect(collision.failedChecks.every((check) => !check.passed)).toBe(true);
    const retained = execution.results.find(
      (result) => result.fixtureId === collision.fixtureId,
    )!;
    expect(collision.trace.map((entry) => entry.index)).toEqual(
      retained.trace.slice(-6).map((entry) => entry.index),
    );
    expect(collision.trace.some((entry) => entry.kind === "capture")).toBe(
      true,
    );
    const serialized = JSON.stringify(evidence);
    expect(serialized).not.toContain("hidden-final-fixture-sentinel");
    expect(serialized).not.toContain("private-final-fixture-id");
    expect(serialized.length).toBeLessThanOrEqual(
      DIAGNOSTIC_EVIDENCE_MAX_CHARACTERS,
    );
  });

  it("selects only the latest executed experiment and supplies its real runtime failure", async () => {
    const record = paymentRecord();
    const fixtures = experimentFixtures(record, {
      seed: 91,
      kind: "generated",
    });
    const execution = await executeSource({
      source:
        "export async function handle(event,state,api){return await api.inventedMethod();}",
      contractId: "payments",
      fixtures,
      runner,
    });
    record.run.experiments.push(
      {
        id: "earlier-experiment",
        reason: "Earlier diagnostic data must not be selected.",
        fixtures: fixtures.map((fixture) => ({
          ...fixture,
          input: { earlier: "old-experiment-sentinel" },
        })),
        verification: verification(execution),
      },
      {
        id: "latest-experiment",
        reason: "Inspect the observed runtime failure.",
        fixtures,
        verification: verification(execution),
      },
    );
    const evidence = diagnosticEvidence(record)!;
    expect(evidence.counterexamples).toHaveLength(2);
    expect(evidence.counterexamples[0].error).toContain("not a function");
    expect(evidence.counterexamples[0].error).toContain("inventedMethod");
    expect(JSON.stringify(evidence)).not.toContain("old-experiment-sentinel");
    expect(evidence.experimentId).toBe("latest-experiment");
  });

  it("bounds unusually large escaped inputs and traces while preserving two actual failed fixtures", async () => {
    const record = newAiRun(
      {
        contractId: "custom-json",
        source: "export async function handle(event,state,api){return null;}",
        examples: [
          {
            input: {
              payload: '\\"\n'.repeat(3000),
              items: [3, 1, 2],
            },
            expected: { ok: true },
          },
        ],
      },
      "unit-bounded-evidence",
      "owner",
      "allowance",
    );
    const fixtures = experimentFixtures(record, {
      seed: 19,
      kind: "generated",
    });
    const execution = await executeSource({
      source: record.run.originalSource,
      contractId: "custom-json",
      fixtures,
      runner,
    });
    expect(execution.results.every((result) => !result.passed)).toBe(true);
    record.run.experiments.push({
      id: "large-input-experiment",
      reason: "Run declared custom examples.",
      fixtures,
      verification: verification(execution),
    });
    const evidence = diagnosticEvidence(record)!;
    expect(evidence.counterexamples).toHaveLength(2);
    for (const example of evidence.counterexamples) {
      expect(example.inputExcerpt.length).toBeLessThanOrEqual(1600);
      expect(example.inputTruncated).toBe(true);
      expect(example.trace.length).toBeLessThanOrEqual(6);
      expect(example.failedChecks.length).toBeGreaterThan(0);
    }
    expect(JSON.stringify(evidence).length).toBeLessThanOrEqual(
      DIAGNOSTIC_EVIDENCE_MAX_CHARACTERS,
    );
  });

  it("never promotes withheld fixtures to diagnostic evidence", async () => {
    const record = paymentRecord();
    expect(diagnosticEvidence(record)).toBeUndefined();
    const fixtures = experimentFixtures(record, {
      seed: 11,
      kind: "generated",
    });
    const execution = await executeSource({
      source: ambiguousKeySource,
      contractId: "payments",
      fixtures,
      runner,
    });
    record.run.experiments.push({
      id: "not-a-diagnostic-corpus",
      reason: "Withheld inputs must remain inaccessible even if misclassified.",
      fixtures: fixtures.map((fixture) => ({
        ...fixture,
        provenance: "withheld",
      })),
      verification: verification(execution),
    });
    expect(diagnosticEvidence(record)).toBeUndefined();
  });
});
