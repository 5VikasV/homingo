import type { StoredAiRun } from "./store";

export const DIAGNOSTIC_EVIDENCE_MAX_CHARACTERS = 7000;
const INPUT_EXCERPT_LIMIT = 1600;

export interface DiagnosticCounterexample {
  fixtureId: string;
  seed?: number;
  inputExcerpt: string;
  inputTruncated: boolean;
  failedChecks: {
    id: string;
    label: string;
    detail: string;
    passed: false;
  }[];
  error?: string;
  trace: {
    index: number;
    kind: string;
    eventId?: string;
    detailExcerpt: string;
    detailTruncated: boolean;
  }[];
}
export interface DiagnosticExperimentEvidence {
  experimentId: string;
  sourceHash: string;
  fixtureHash: string;
  counterexamples: DiagnosticCounterexample[];
}

/** Bound both readable characters and the cost of JSON-escaping untrusted data. */
function text(value: string, limit: number) {
  let result = value.slice(0, limit);
  while (JSON.stringify(result).length > limit + 2)
    result = result.slice(0, Math.floor(result.length * 0.8));
  return result;
}

/**
 * Only the last executed, model-requested diagnostic experiment is eligible.
 * Deliberately never reads the private final corpus or certification results.
 */
export function diagnosticEvidence(
  record: StoredAiRun,
): DiagnosticExperimentEvidence | undefined {
  const experiment = record.run.experiments.at(-1);
  if (!experiment) return undefined;
  const fixtures = new Map(
    experiment.fixtures
      .filter((fixture) => fixture.provenance === "generated")
      .map((fixture) => [fixture.id, fixture]),
  );
  const counterexamples = experiment.verification.execution.results
    .filter(
      (result) =>
        (!result.passed || Boolean(result.error)) &&
        fixtures.has(result.fixtureId),
    )
    .slice(0, 2)
    .map((result): DiagnosticCounterexample => {
      const fixture = fixtures.get(result.fixtureId)!;
      const input = JSON.stringify(fixture.input);
      const inputExcerpt = text(input, INPUT_EXCERPT_LIMIT);
      return {
        fixtureId: text(fixture.id, 120),
        seed: fixture.seed,
        inputExcerpt,
        inputTruncated: inputExcerpt.length < input.length,
        failedChecks: result.checks
          .filter((check) => !check.passed)
          .slice(0, 3)
          .map((check) => ({
            id: text(check.id, 96),
            label: text(check.label, 96),
            detail: text(check.detail, 256),
            passed: false,
          })),
        ...(result.error ? { error: text(result.error, 320) } : {}),
        trace: result.trace.slice(-6).map((entry) => {
          const detail = JSON.stringify(entry.detail);
          const detailExcerpt = text(detail, 192);
          return {
            index: entry.index,
            kind: text(entry.kind, 48),
            ...(entry.eventId ? { eventId: text(entry.eventId, 80) } : {}),
            detailExcerpt,
            detailTruncated: detailExcerpt.length < detail.length,
          };
        }),
      };
    });
  if (!counterexamples.length) return undefined;
  const evidence: DiagnosticExperimentEvidence = {
    experimentId: text(experiment.id, 120),
    sourceHash: text(experiment.verification.sourceHash, 64),
    fixtureHash: text(experiment.verification.fixtureHash, 64),
    counterexamples,
  };
  // Keep two concrete failing fixtures without letting large customer payloads
  // consume the model's entire context. Preserve trace ordering and check IDs.
  while (JSON.stringify(evidence).length > DIAGNOSTIC_EVIDENCE_MAX_CHARACTERS) {
    for (const counterexample of counterexamples) {
      counterexample.inputExcerpt = counterexample.inputExcerpt.slice(
        0,
        Math.floor(counterexample.inputExcerpt.length * 0.75),
      );
      counterexample.inputTruncated = true;
      if (counterexample.error)
        counterexample.error = counterexample.error.slice(
          0,
          Math.floor(counterexample.error.length * 0.75),
        );
      for (const check of counterexample.failedChecks)
        check.detail = check.detail.slice(
          0,
          Math.floor(check.detail.length * 0.75),
        );
      for (const entry of counterexample.trace) {
        entry.detailExcerpt = entry.detailExcerpt.slice(
          0,
          Math.floor(entry.detailExcerpt.length * 0.75),
        );
        entry.detailTruncated = true;
      }
    }
  }
  return evidence;
}
