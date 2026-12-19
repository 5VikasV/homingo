import { createHash, randomBytes, randomUUID } from "node:crypto";
import { z } from "zod";
import {
  generateFixtures,
  targetContract,
  trainingFixtures,
} from "@/lib/ai-repair/contracts";
import type {
  JsonValue,
  RepairFixture,
  SourceExecution,
  SourceRunner,
} from "@/lib/ai-repair/types";
import type {
  AiRepairInput,
  AiRepairRun,
  AiRepairVerification,
} from "@/lib/ai-repair/run-types";
import { AI_LIMITS, AiRepairError } from "./config";
import {
  AiRunStore,
  descriptor,
  type AiAction,
  type StoredAiRun,
} from "./store";
import { callRepairModel, type AgentAction } from "./model";
import {
  createSourceSession,
  executeSource,
  fixtureHash,
  sourceHash,
  SOURCE_RUNTIME_VERSION,
  validateSource,
} from "./executor";
export const digest = (value: string) =>
  createHash("sha256").update(value).digest("hex");
export function verification(execution: SourceExecution): AiRepairVerification {
  const checks = execution.results.flatMap((r) =>
      r.checks.map((c) => ({ ...c, id: `${r.fixtureId}:${c.id}` })),
    ),
    passed = checks.filter((c) => c.passed).length;
  return {
    passed: execution.passed,
    testsPassed: passed,
    testsFailed: checks.length - passed,
    testsTotal: checks.length,
    complete: execution.receipt.completed,
    checks,
    sourceHash: execution.sourceHash,
    installedSourceHash: execution.installedSourceHash,
    fixtureHash: execution.fixtureHash,
    sandboxId: execution.receipt.sandboxId,
    provider: execution.executionProvider,
    durationMs: execution.durationMs,
    execution,
  };
}
function event(
  record: StoredAiRun,
  kind: string,
  title: string,
  detail: string,
) {
  record.run.events.push({
    id: randomUUID(),
    at: new Date().toISOString(),
    kind,
    title,
    detail: detail.slice(0, 2200),
  });
}
function reverseArrayOrder(value: JsonValue): JsonValue {
  if (Array.isArray(value)) return value.map(reverseArrayOrder).reverse();
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value).map(([key, child]) => [
        key,
        reverseArrayOrder(child),
      ]),
    );
  return value;
}
/** Public examples plus bounded checks for relationships explicitly declared by the user. */
export function initialFixtures(
  input: Pick<AiRepairInput, "contractId" | "examples" | "relations">,
): RepairFixture[] {
  let fixtures = trainingFixtures(input.contractId, input.examples);
  if (input.contractId !== "custom-json") return fixtures;
  const retry = input.relations?.includes("retry-idempotency") ?? false;
  if (retry)
    fixtures = fixtures.map((fixture) => ({
      ...fixture,
      relation: { kind: "retry-idempotency", sourceFixtureId: fixture.id },
    }));
  if (input.relations?.includes("order-independent")) {
    const variants: RepairFixture[] = [];
    for (const fixture of fixtures) {
      if (fixtures.length + variants.length >= 24) break;
      const changed = reverseArrayOrder(fixture.input);
      if (JSON.stringify(changed) === JSON.stringify(fixture.input)) continue;
      variants.push({
        ...structuredClone(fixture),
        id: `${fixture.id}-order`,
        input: changed,
        relation: {
          kind: retry ? "retry-idempotency" : "order-independent",
          sourceFixtureId: fixture.id,
        },
      });
    }
    fixtures = [...fixtures, ...variants];
  }
  return fixtures;
}
export function newAiRun(
  input: AiRepairInput,
  id: string,
  ownerId: string,
  reservationId: string,
): StoredAiRun {
  const now = new Date().toISOString();
  const examples = input.examples?.length
    ? input.examples
    : targetContract(input.contractId).examples;
  return {
    ownerId,
    reservationId,
    revision: 0,
    private: {
      nextAction: "prepare",
      training: initialFixtures({ ...input, examples }),
      finalFixtures: [],
      conversation: [],
      fixtureGeneratorVersion: 2,
      ...(input.contractId === "custom-json" && input.validationExamples?.length
        ? { validationExamples: structuredClone(input.validationExamples) }
        : {}),
    },
    run: {
      version: 1,
      id,
      contractId: input.contractId,
      status: "queued",
      currentStage: "prepare",
      createdAt: now,
      updatedAt: now,
      description: input.description ?? "",
      originalSource: input.source,
      examples,
      relations: input.relations ?? [],
      verificationScope:
        input.contractId !== "custom-json"
          ? "generated-business-fixtures"
          : input.validationExamples?.length
            ? "held-out-examples"
            : "declared-examples",
      events: [],
      candidates: [],
      modelAttempts: [],
      experiments: [],
      scope:
        input.contractId === "custom-json"
          ? input.validationExamples?.length
            ? "Checked against user-supplied diagnostic and held-out validation examples and declared relationships. Validation examples are withheld from model context before certification. This finite check does not establish correctness for unspecified inputs or production environments."
            : "Checked only against declared examples and their transformations. No independent input coverage; unspecified business behavior is outside this proof."
          : "Generated JavaScript executed against controlled business services and independently checked records. This is not an arbitrary production repair.",
      providerEvidence: "none",
      usage: {
        spentMicros: 0,
        remainingMicros: AI_LIMITS.perRunMicros,
        attempts: 0,
      },
    },
  };
}
export function publicAiRun(record: StoredAiRun): AiRepairRun {
  const run = structuredClone(record.run);
  if (run.status === "verified" || run.status === "rejected") {
    if (run.certification)
      run.certification.fixtures = structuredClone(
        record.private.finalFixtures,
      );
  }
  return run;
}
function shuffled(
  value: JsonValue,
  random: () => number,
  arrays: boolean,
): JsonValue {
  if (Array.isArray(value)) {
    const result = value.map((v) => shuffled(v, random, arrays));
    if (arrays)
      for (let i = result.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        [result[i], result[j]] = [result[j], result[i]];
      }
    return result;
  }
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.keys(value)
        .sort(() => random() - 0.5)
        .map((k) => [k, shuffled(value[k], random, arrays)]),
    );
  }
  return value;
}
export function finalFixtures(
  record: StoredAiRun,
  seed = randomBytes(4).readUInt32LE(),
): RepairFixture[] {
  if (record.run.contractId !== "custom-json")
    return generateFixtures(record.run.contractId, seed, undefined, {
      count: 16,
      provenance: "withheld",
      version: record.private.fixtureGeneratorVersion ?? 1,
    });
  const examples = record.private.validationExamples?.length
    ? record.private.validationExamples
    : record.run.examples;
  let s = seed >>> 0;
  const random = () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
  // Retain every declared example while staying inside the executor's 24-fixture budget.
  const repeatsPerExample = Math.max(
    1,
    Math.min(4, Math.floor(24 / examples.length)),
  );
  return examples.flatMap((example, i) =>
    Array.from({ length: repeatsPerExample }, (_, j) => ({
      id: `withheld-${seed}-${i}-${j}`,
      seed,
      provenance: "withheld" as const,
      input: shuffled(
        example.input,
        random,
        record.run.relations.includes("order-independent"),
      ),
      expected: structuredClone(example.expected!),
      ...(record.run.relations.includes("retry-idempotency")
        ? {
            relation: {
              kind: "retry-idempotency" as const,
              sourceFixtureId: `training-${i + 1}`,
            },
          }
        : {}),
    })),
  );
}
export function experimentFixtures(
  record: StoredAiRun,
  args: { seed: number; kind: "generated" | "retry" | "reverse" },
): RepairFixture[] {
  let fixtures = generateFixtures(
    record.run.contractId,
    args.seed,
    record.run.examples,
    {
      count: 3,
      provenance: "generated",
      version: record.private.fixtureGeneratorVersion ?? 1,
    },
  );
  if (record.run.contractId === "custom-json" && args.kind === "retry") {
    if (!record.run.relations.includes("retry-idempotency"))
      throw new AiRepairError(
        400,
        "Retry idempotency was not declared for this custom target. Choose an experiment supported by its declared relationships.",
        "RELATION_NOT_DECLARED",
      );
    fixtures = fixtures.map((fixture, index) => ({
      ...fixture,
      relation: {
        kind: "retry-idempotency",
        sourceFixtureId: `training-${(index % record.run.examples.length) + 1}`,
      },
    }));
  }
  if (record.run.contractId === "custom-json" && args.kind === "reverse")
    fixtures = finalFixtures(
      {
        ...record,
        private: { ...record.private, validationExamples: undefined },
      },
      args.seed,
    )
      .slice(0, 3)
      .map((fixture) => ({ ...fixture, provenance: "generated" }));
  return fixtures;
}
const patchSchema = z
  .object({
    source: z.string().max(AI_LIMITS.sourceBytes),
    rationale: z.string().max(1600),
    evidenceIds: z.array(z.string()).min(1).max(12),
  })
  .strict();
const experimentSchema = z
  .object({
    seed: z.number().int().min(0).max(0xffffffff),
    kind: z.enum(["generated", "retry", "reverse"]),
    reason: z.string().max(600),
  })
  .strict();

/** Citation IDs come from retained observations, never from a model response or pending action. */
export function observedEvidenceIds(record: StoredAiRun): Set<string> {
  const ids = new Set(
    record.run.events
      .filter((event) =>
        ["baseline", "experiment", "inspect", "verification"].includes(
          event.kind,
        ),
      )
      .map((event) => event.id),
  );
  const addExecution = (value: AiRepairVerification | undefined): boolean => {
    if (!value?.execution?.receipt?.completed || !value.complete) return false;
    for (const check of value.checks) ids.add(check.id);
    for (const fixture of value.execution.results) ids.add(fixture.fixtureId);
    return true;
  };
  addExecution(record.run.baseline);
  for (const candidate of record.run.candidates) {
    addExecution(candidate.verification);
    addExecution(candidate.certification);
  }
  for (const experiment of record.run.experiments)
    if (addExecution(experiment.verification)) ids.add(experiment.id);
  return ids;
}
export interface AiServiceDependencies {
  store: AiRunStore;
  model?: typeof callRepairModel;
  execute?: typeof executeSource;
  session?: typeof createSourceSession;
  finish?: (
    id: string,
    status: "completed" | "failed" | "cancelled",
  ) => Promise<void>;
}
export class AiRepairService {
  private model;
  private execute;
  private session;
  constructor(private d: AiServiceDependencies) {
    this.model = d.model ?? callRepairModel;
    this.execute = d.execute ?? executeSource;
    this.session = d.session ?? createSourceSession;
  }
  private async runSource(
    record: StoredAiRun,
    source: string,
    fixtures: RepairFixture[],
  ) {
    if (
      record.run.baseline &&
      record.run.baseline.execution.receipt.runtimeVersion !==
        SOURCE_RUNTIME_VERSION
    )
      throw new AiRepairError(
        409,
        "The execution runtime changed. Start a fresh investigation so all evidence uses the same checks.",
        "RUNTIME_CHANGED",
      );
    const session = await this.session({
      runId: record.run.id,
      ...(record.private.sandboxId
        ? { sandboxId: record.private.sandboxId }
        : {}),
    });
    try {
      if (!record.private.sandboxId) {
        record.private.sandboxId = session.sandboxId;
        if (
          !(await this.d.store.rememberSandbox(
            record.run.id,
            session.sandboxId,
          ))
        ) {
          throw new AiRepairError(
            409,
            "The investigation stopped before its execution session was registered.",
            "RUN_STOPPED",
          );
        }
      }
      const current = await this.d.store.read(record.run.id);
      if (["cancelled", "failed"].includes(current.run.status)) {
        throw new AiRepairError(
          409,
          "The investigation has stopped.",
          "RUN_STOPPED",
        );
      }
      const execution = await this.execute({
        source,
        contractId: record.run.contractId,
        fixtures,
        runner: session.runner,
      });
      if (execution.executionProvider === "Vercel Sandbox")
        record.run.providerEvidence = "observed";
      return verification(execution);
    } catch (error) {
      await session.stop().catch(() => undefined);
      throw error;
    }
  }
  async stop(record: StoredAiRun) {
    if (record.private.sandboxId) {
      try {
        const session = await this.session({
          sandboxId: record.private.sandboxId,
          runId: record.run.id,
        });
        await session.stop();
      } catch {
        /* hard VM expiry remains bounded */
      }
    }
  }
  async advance(id: string, action: AiAction, revision: number) {
    let claimed;
    try {
      claimed = await this.d.store.claim(id, action, revision);
    } catch (e) {
      if (
        e instanceof AiRepairError &&
        ["RUN_EXPIRED", "ACTION_EXPIRED"].includes(e.code)
      ) {
        const expired = await this.d.store.terminate(id, "failed", e.message);
        await this.stop(expired);
        await this.d.finish?.(expired.reservationId, "failed");
      }
      throw e;
    }
    if ("cached" in claimed) {
      if (claimed.cached.action === "done") {
        const old = await this.d.store.read(id);
        await Promise.allSettled([
          this.stop(old),
          this.d.finish?.(
            old.reservationId,
            old.run.status === "cancelled"
              ? "cancelled"
              : old.run.status === "failed"
                ? "failed"
                : "completed",
          ),
        ]);
      }
      return claimed.cached;
    }
    const { record, lease } = claimed;
    try {
      record.run.status = "running";
      record.run.currentStage = action;
      switch (action) {
        case "prepare": {
          validateSource(record.run.originalSource);
          event(
            record,
            "start",
            "Authenticated investigation admitted",
            "Source and contract retained. Account allowance and execution capacity were reserved before any provider work.",
          );
          record.private.nextAction = "baseline";
          break;
        }
        case "baseline": {
          record.run.baseline = await this.runSource(
            record,
            record.run.originalSource,
            record.private.training,
          );
          event(
            record,
            "baseline",
            "Original source executed",
            `${record.run.baseline.testsFailed} violated business checks. Installed source SHA-256 ${record.run.baseline.installedSourceHash}.`,
          );
          if (record.run.baseline.passed) {
            record.run.error =
              "The submitted source passed the supplied baseline. No observed failure was available to repair.";
            record.run.status = "rejected";
            record.private.nextAction = "finalize";
          } else record.private.nextAction = "model";
          break;
        }
        case "model": {
          record.run.modelAttempts = await this.d.store.attempts(id);
          if (record.run.modelAttempts.length >= AI_LIMITS.attempts) {
            record.run.status = "rejected";
            record.run.error =
              "No verified repair was produced within the model attempt allowance.";
            record.private.nextAction = "finalize";
            break;
          }
          const { action: tool, attempt } = await this.model(
            record,
            this.d.store,
          );
          record.run.modelAttempts.push(attempt);
          record.run.usage = {
            attempts: record.run.modelAttempts.length,
            spentMicros: record.run.modelAttempts.reduce(
              (n, a) => n + a.chargedMicros,
              0,
            ),
            remainingMicros: Math.max(
              0,
              AI_LIMITS.perRunMicros -
                record.run.modelAttempts.reduce(
                  (n, a) => n + a.chargedMicros,
                  0,
                ),
            ),
          };
          record.private.pendingTool = tool;
          event(
            record,
            "model",
            "Model action received",
            `${attempt.provider} ${attempt.model}; response ${attempt.responseId}; action ${tool.name}.`,
          );
          record.private.nextAction =
            tool.name === "inspect"
              ? "inspect"
              : tool.name === "run_experiment"
                ? "experiment"
                : "patch";
          break;
        }
        case "inspect": {
          const tool = record.private.pendingTool;
          if (
            tool?.name !== "inspect" ||
            !["source", "evidence", "ledger"].includes(
              String(tool.arguments.kind),
            )
          )
            throw new AiRepairError(400, "The inspection action is invalid.");
          const latest =
            record.run.candidates.at(-1)?.verification ?? record.run.baseline;
          const observation =
            tool.arguments.kind === "source"
              ? {
                  source: (
                    record.run.candidates.at(-1)?.source ??
                    record.run.originalSource
                  ).slice(
                    Math.max(
                      0,
                      Math.min(24576, Number(tool.arguments.offset) || 0),
                    ),
                    Math.max(
                      0,
                      Math.min(24576, Number(tool.arguments.offset) || 0),
                    ) + 6000,
                  ),
                  offset: Math.max(
                    0,
                    Math.min(24576, Number(tool.arguments.offset) || 0),
                  ),
                  totalCharacters: (
                    record.run.candidates.at(-1)?.source ??
                    record.run.originalSource
                  ).length,
                  truncated:
                    Math.max(
                      0,
                      Math.min(24576, Number(tool.arguments.offset) || 0),
                    ) +
                      6000 <
                    (
                      record.run.candidates.at(-1)?.source ??
                      record.run.originalSource
                    ).length,
                }
              : tool.arguments.kind === "ledger"
                ? {
                    records: latest?.execution.results
                      .slice(0, 2)
                      .map((r) => r.observations),
                  }
                : {
                    checks: latest
                      ? [
                          ...latest.checks.filter((check) => !check.passed),
                          ...latest.checks.filter((check) => check.passed),
                        ].slice(0, 8)
                      : [],
                    events: record.run.events
                      .filter(
                        (e) =>
                          e.kind === "baseline" || e.kind === "verification",
                      )
                      .slice(-3),
                  };
          record.private.conversation.push({
            action: "inspect",
            kind: tool.arguments.kind,
            observation,
          });
          event(
            record,
            "inspect",
            "Evidence inspected",
            `The model requested ${tool.arguments.kind} from executed observations.`,
          );
          record.private.nextAction = "model";
          break;
        }
        case "experiment": {
          const args = experimentSchema.parse(
            record.private.pendingTool?.arguments,
          );
          let fixtures: RepairFixture[];
          try {
            fixtures = experimentFixtures(record, args);
          } catch (error) {
            if (
              !(error instanceof AiRepairError) ||
              error.code !== "RELATION_NOT_DECLARED"
            )
              throw error;
            record.private.conversation.push({
              action: "run_experiment",
              executed: false,
              error: error.message,
            });
            event(
              record,
              "experiment",
              "Experiment unavailable",
              error.message + " No execution was performed.",
            );
            record.private.nextAction = "model";
            break;
          }
          const source =
            record.run.candidates.at(-1)?.source ?? record.run.originalSource;
          const result = await this.runSource(record, source, fixtures);
          const exp = {
            id: randomUUID(),
            reason: args.reason,
            fixtures,
            verification: result,
          };
          record.run.experiments.push(exp);
          record.private.conversation.push({
            action: "run_experiment",
            seed: args.seed,
            checks: [
              ...result.checks.filter((check) => !check.passed),
              ...result.checks.filter((check) => check.passed),
            ].slice(0, 8),
          });
          event(
            record,
            "experiment",
            "Requested experiment executed",
            `${args.reason} Observed ${result.testsFailed} failed checks across ${fixtures.length} retained fixtures.`,
          );
          record.private.nextAction = "model";
          break;
        }
        case "patch": {
          if (record.run.candidates.length >= AI_LIMITS.revisions) {
            record.run.status = "rejected";
            record.run.error = "The patch revision allowance was reached.";
            record.private.nextAction = "finalize";
            break;
          }
          const patch = patchSchema.parse(
            record.private.pendingTool?.arguments,
          );
          validateSource(patch.source);
          const observed = observedEvidenceIds(record);
          if (patch.evidenceIds.some((id) => !observed.has(id)))
            throw new AiRepairError(
              400,
              "The proposed patch cites evidence that was not observed.",
              "UNOBSERVED_EVIDENCE",
            );
          const candidate = {
            id: randomUUID(),
            ...patch,
            sourceHash: sourceHash(patch.source),
            createdAt: new Date().toISOString(),
            verification: await this.runSource(
              record,
              patch.source,
              record.private.training,
            ),
          };
          record.run.candidates.push(candidate);
          event(
            record,
            "verification",
            "Generated source tested",
            `Candidate ${candidate.sourceHash}: ${candidate.verification.testsPassed} checks passed, ${candidate.verification.testsFailed} failed.`,
          );
          record.private.conversation.push({
            action: "candidate",
            sourceHash: candidate.sourceHash,
            checks: candidate.verification.checks
              .filter((c) => !c.passed)
              .slice(0, 5),
          });
          if (candidate.verification.passed)
            record.private.nextAction = "freeze";
          else if (record.run.candidates.length < AI_LIMITS.revisions)
            record.private.nextAction = "model";
          else {
            record.run.status = "rejected";
            record.run.error =
              "Generated candidates did not pass independent diagnostic checks.";
            record.private.nextAction = "finalize";
          }
          break;
        }
        case "freeze": {
          const candidate = record.run.candidates.at(-1);
          if (!candidate?.verification?.passed)
            throw new AiRepairError(
              409,
              "A diagnostic-passing candidate is required.",
            );
          record.private.candidateFrozenHash = candidate.sourceHash;
          record.private.finalFixtures = finalFixtures(record);
          record.run.certification = {
            candidateHash: candidate.sourceHash,
            fixtureHash: fixtureHash(record.private.finalFixtures),
            committedAt: new Date().toISOString(),
          };
          event(
            record,
            "certification",
            "Final corpus committed",
            `Frozen candidate ${candidate.sourceHash}; independent final corpus SHA-256 ${record.run.certification.fixtureHash}. Final inputs were not supplied to the model.`,
          );
          record.private.nextAction = "certify";
          break;
        }
        case "certify": {
          const candidate = record.run.candidates.at(-1);
          if (
            !candidate ||
            candidate.sourceHash !== record.private.candidateFrozenHash ||
            sourceHash(candidate.source) !==
              record.private.candidateFrozenHash ||
            fixtureHash(record.private.finalFixtures) !==
              record.run.certification?.fixtureHash
          )
            throw new AiRepairError(
              409,
              "The frozen source or final corpus changed.",
              "CERTIFICATION_CHANGED",
            );
          candidate.certification = await this.runSource(
            record,
            candidate.source,
            record.private.finalFixtures,
          );
          event(
            record,
            "verification",
            candidate.certification.passed
              ? "Final independent checks passed"
              : "Final independent checks rejected the patch",
            `${candidate.certification.testsPassed} passed, ${candidate.certification.testsFailed} failed against the frozen source and committed corpus.`,
          );
          if (candidate.certification.passed) {
            record.run.finalVerification = candidate.certification;
            record.private.nextAction = "finalize";
          } else if (
            record.run.contractId !== "custom-json" &&
            record.run.candidates.length < AI_LIMITS.revisions
          ) {
            record.private.conversation.push({
              action: "bounded-counterexample",
              checks: candidate.certification.checks
                .filter((c) => !c.passed)
                .slice(0, 2),
            });
            record.private.nextAction = "model";
          } else {
            record.run.status = "rejected";
            record.run.error = "The final held-out checks rejected the repair.";
            record.private.nextAction = "finalize";
          }
          break;
        }
        case "finalize": {
          const final = record.run.finalVerification,
            candidate = record.run.candidates.at(-1),
            frozen = record.run.certification;
          const actualModel = record.run.modelAttempts.some(
            (a) =>
              a.status === "completed" &&
              a.provider === "OpenAI" &&
              Boolean(a.responseId),
          );
          const certified = Boolean(
            final?.passed &&
            final.complete &&
            final.testsTotal > 0 &&
            final.testsFailed === 0 &&
            final.provider === "Vercel Sandbox" &&
            final.sandboxId === record.private.sandboxId &&
            candidate &&
            frozen &&
            sourceHash(candidate.source) === candidate.sourceHash &&
            final.sourceHash === candidate.sourceHash &&
            final.installedSourceHash === candidate.sourceHash &&
            frozen.candidateHash === candidate.sourceHash &&
            final.fixtureHash === frozen.fixtureHash &&
            fixtureHash(record.private.finalFixtures) === frozen.fixtureHash &&
            actualModel,
          );
          record.run.status = certified ? "verified" : "rejected";
          record.run.currentStage = "complete";
          record.private.nextAction = "done";
          event(
            record,
            "complete",
            record.run.status === "verified"
              ? "AI repair independently verified"
              : "Investigation completed without a verified repair",
            record.run.status === "verified"
              ? "Actual generated source passed the retained diagnostic and independently committed final corpus. Evidence applies to these tested conditions."
              : (record.run.error ??
                  "No passing final certificate was established."),
          );
          break;
        }
        case "done":
          return descriptor(record);
      }
      const next = await this.d.store.complete(record, lease, action);
      if (next.action === "done")
        await Promise.allSettled([
          this.stop(record),
          this.d.finish?.(record.reservationId, "completed"),
        ]);
      return next;
    } catch (error) {
      const message =
        error instanceof AiRepairError
          ? error.message
          : error instanceof z.ZodError
            ? "A model action did not match the bounded tool contract."
            : "The current execution could not finish. No repair was promoted.";
      const failed = await this.d.store.terminate(id, "failed", message);
      failed.run.modelAttempts = await this.d.store.attempts(id);
      await this.stop(failed);
      await this.d.finish?.(failed.reservationId, "failed");
      throw new AiRepairError(
        error instanceof AiRepairError ? error.status : 502,
        message,
        error instanceof AiRepairError ? error.code : "AI_EXECUTION_FAILED",
      );
    }
  }
}
