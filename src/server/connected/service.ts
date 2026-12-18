import { randomUUID } from "node:crypto";
import {
  CONNECTED_STEPS,
  type ConnectedInvestigation,
  type ConnectedStep,
  type InvestigationResearch,
} from "@/lib/connected/types";
import type { ScenarioId } from "@/lib/types";
import { RUNTIME_VERSION } from "../../../public/replay-runtime.mjs";
import { evaluateWorkload, sha256 } from "@/lib/verification/evaluate";
import {
  runtimeFor,
  supportsRuntime,
} from "@/lib/verification/runtime-registry";
import {
  discoveryPolicyFor,
  generateDiscoverySuites,
  runDiscoveryCore,
} from "@/lib/verification/discovery";
import {
  makeOrdinarySuite,
  generateStressSuites,
} from "@/lib/verification/suites";
import { policyFor } from "@/lib/verification/policies";
import {
  minimizeFailureCore,
  runCampaignCore,
} from "@/lib/verification/campaign-core";
import type {
  CampaignResult,
  ExplorationResult,
  ReplayResult,
} from "@/lib/verification/types";
import { ConnectedError } from "./errors";
import { reserveAccess, finishAccess, finishRunAccess } from "../access";
import type { InvestigationStore, StoredInvestigation } from "./store";

const MAX_DAILY_RUNS = 8;
const MAX_IDLE_MS = 10 * 60_000;
const CONNECTED_EXPLORATION_BRANCHES = 24;
const terminal = (record: ConnectedInvestigation) =>
  ["completed", "failed", "cancelled"].includes(record.status);
const dayStart = (date: Date) =>
  new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()),
  ).toISOString();
const stepLabels: Record<ConnectedStep, string> = {
  reproduce: "Reproduce the failure",
  research: "Investigate with cited sources",
  challenge: "Challenge the initial repair",
  reduce: "Isolate the failure witness",
  verify: "Verify the strengthened repair",
  complete: "Save the recovery receipt",
};

// Wall-clock duration and the optional interactive trace are not business
// outcomes. Compare every deterministic verdict/metric when reopening proof.
const businessOutcome = (result: CampaignResult["cells"][number]["result"]) =>
  JSON.stringify({
    scenario: result.scenario,
    seed: result.seed,
    suiteId: result.suiteId,
    policyId: result.policyId,
    sourceHash: result.sourceHash,
    passed: result.passed,
    checks: result.checks,
    caseCount: result.caseCount,
    requestCount: result.requestCount,
    successRate: result.successRate,
    p95Ms: result.p95Ms,
    duplicateCharges: result.duplicateCharges,
    incorrectPrices: result.incorrectPrices,
    completedOrders: result.completedOrders,
    totalCharges: result.totalCharges,
    clock: result.clock,
  });

// A selected suite can recreate its trace. Keeping snapshots out of the durable
// row leaves room for the complete inputs, receipts, and bounded campaigns.
const withoutTrace = ({
  trace: _trace,
  ...result
}: ReplayResult): ReplayResult => result;

export interface InvestigationDependencies {
  store: InvestigationStore;
  research(scenario: ScenarioId): Promise<InvestigationResearch>;
  trigger(record: ConnectedInvestigation): Promise<void>;
  now?: () => Date;
  id?: () => string;
  orchestration?: "n8n-cloud" | "server-canary";
}

async function assertCampaign(
  campaign: CampaignResult | undefined,
  scenario: ScenarioId,
  seed: number,
  policyId: "candidate" | "strengthened",
  allPass: boolean,
  runtimeVersion = RUNTIME_VERSION,
) {
  const runtime = runtimeFor(runtimeVersion);
  const sourceHash = await sha256(
    runtime.policySource(policyFor(scenario, policyId)),
  );
  const expected = generateStressSuites(scenario, seed);
  if (
    !campaign ||
    campaign.scenario !== scenario ||
    campaign.seed !== seed ||
    campaign.policyId !== policyId ||
    campaign.sourceHash !== sourceHash ||
    campaign.status !== "complete" ||
    campaign.completed !== 32 ||
    campaign.total !== 32 ||
    campaign.cells.length !== 32 ||
    new Set(campaign.cells.map((cell) => cell.id)).size !== 32
  )
    throw new ConnectedError(
      409,
      "PROOF_INCOMPLETE",
      "The completed campaign is missing or belongs to another source version.",
    );
  for (let index = 0; index < expected.length; index++) {
    const cell = campaign.cells[index];
    const actual = await evaluateWorkload(
      expected[index],
      policyFor(scenario, policyId),
      runtimeVersion,
    );
    if (
      cell.id !== expected[index].id ||
      JSON.stringify(cell.suite) !== JSON.stringify(expected[index]) ||
      cell.result.sourceHash !== sourceHash ||
      cell.result.policyId !== policyId ||
      cell.result.seed !== seed ||
      cell.result.scenario !== scenario ||
      businessOutcome(cell.result) !== businessOutcome(actual) ||
      (allPass && !cell.result.passed)
    )
      throw new ConnectedError(
        409,
        "PROOF_INCOMPLETE",
        "A recorded condition does not agree with the checked campaign.",
      );
  }
  if (!allPass && !campaign.cells.some((cell) => !cell.result.passed))
    throw new ConnectedError(
      409,
      "PROOF_INCOMPLETE",
      "No retained failure was established for the initial repair.",
    );
}

async function assertExploration(
  exploration: ExplorationResult | undefined,
  record: ConnectedInvestigation,
  policyId: "candidate" | "strengthened",
) {
  const policy = discoveryPolicyFor(record.scenario, policyId);
  const runtime = runtimeFor(record.runtimeVersion);
  const sourceHash = await sha256(runtime.policySource(policy));
  const expected = generateDiscoverySuites(record.scenario, record.seed, {
    branchCount: CONNECTED_EXPLORATION_BRANCHES,
  });
  if (
    !exploration ||
    exploration.runtimeVersion !== record.runtimeVersion ||
    exploration.scenario !== record.scenario ||
    exploration.seed !== record.seed ||
    exploration.policyId !== policyId ||
    exploration.sourceHash !== sourceHash ||
    exploration.status !== "complete" ||
    exploration.completed !== expected.length ||
    exploration.total !== expected.length ||
    exploration.branches.length !== expected.length
  )
    throw new ConnectedError(
      409,
      "EXPLORATION_INCOMPLETE",
      "The generated exploration did not finish with its recorded runtime and branch budget. No expanded recovery was accepted.",
    );
  for (let index = 0; index < expected.length; index++) {
    const branch = exploration.branches[index];
    const actual = await evaluateWorkload(
      expected[index],
      policy,
      runtime.version,
    );
    if (
      branch.id !== expected[index].id ||
      JSON.stringify(branch.suite) !== JSON.stringify(expected[index]) ||
      businessOutcome(branch.result) !== businessOutcome(actual)
    )
      throw new ConnectedError(
        409,
        "PROOF_INCOMPLETE",
        "A saved execution branch does not match its generated inputs and business outcomes.",
      );
    if (policyId === "strengthened" && !actual.passed)
      throw new ConnectedError(
        409,
        "RECOVERY_REJECTED",
        "A generated execution branch still violates a business invariant under the strengthened repair.",
      );
  }
}

export async function assertConnectedProof(
  record: ConnectedInvestigation,
): Promise<void> {
  const { scenario, seed } = record;
  const runtime = runtimeFor(record.runtimeVersion);
  const witness = record.witness;
  const candidateHash = await sha256(
    runtime.policySource(policyFor(scenario, "candidate")),
  );
  const repairedHash = await sha256(
    runtime.policySource(policyFor(scenario, "strengthened")),
  );
  if (
    !record.incident ||
    record.incident.passed ||
    record.incident.scenario !== scenario ||
    record.incident.seed !== seed ||
    !record.candidate?.passed ||
    record.candidate.sourceHash !== candidateHash ||
    !record.verification?.passed ||
    record.verification.sourceHash !== repairedHash ||
    !witness ||
    witness.runtimeVersion !== record.runtimeVersion ||
    witness.scenario !== scenario ||
    witness.seed !== seed ||
    witness.policy.id !== "candidate" ||
    witness.repairPolicy.id !== "strengthened" ||
    runtime.policySource(witness.policy) !==
      runtime.policySource(policyFor(scenario, "candidate")) ||
    runtime.policySource(witness.repairPolicy) !==
      runtime.policySource(policyFor(scenario, "strengthened")) ||
    witness.before.sourceHash !== candidateHash ||
    witness.after.sourceHash !== repairedHash ||
    witness.reducedCount !== witness.suite.requests.length ||
    witness.reducedCount < 1 ||
    witness.reducedCount > witness.originalCount ||
    !record.research?.sources.length
  )
    throw new ConnectedError(
      409,
      "PROOF_INCOMPLETE",
      "The recovery record is incomplete or belongs to another source version.",
    );
  const [before, after, ordinary, incident, candidate] = await Promise.all([
    evaluateWorkload(
      witness.suite,
      policyFor(scenario, "candidate"),
      runtime.version,
    ),
    evaluateWorkload(
      witness.suite,
      policyFor(scenario, "strengthened"),
      runtime.version,
    ),
    evaluateWorkload(
      makeOrdinarySuite(scenario, seed),
      policyFor(scenario, "strengthened"),
      runtime.version,
    ),
    evaluateWorkload(
      makeOrdinarySuite(scenario, seed),
      policyFor(scenario, "broken"),
      runtime.version,
    ),
    evaluateWorkload(
      makeOrdinarySuite(scenario, seed),
      policyFor(scenario, "candidate"),
      runtime.version,
    ),
  ]);
  if (
    before.checks.find((check) => check.id === witness.invariantId)?.passed !==
      false ||
    !after.passed ||
    !ordinary.passed ||
    before.sourceHash !== witness.before.sourceHash ||
    after.sourceHash !== witness.after.sourceHash ||
    businessOutcome(before) !== businessOutcome(witness.before) ||
    businessOutcome(after) !== businessOutcome(witness.after) ||
    businessOutcome(ordinary) !== businessOutcome(record.verification) ||
    businessOutcome(incident) !== businessOutcome(record.incident) ||
    businessOutcome(candidate) !== businessOutcome(record.candidate)
  )
    throw new ConnectedError(
      409,
      "PROOF_INCOMPLETE",
      "The retained requests do not establish the recorded recovery.",
    );
  await assertCampaign(
    record.candidateCampaign,
    scenario,
    seed,
    "candidate",
    false,
    runtime.version,
  );
  await assertCampaign(
    record.strengthenedCampaign,
    scenario,
    seed,
    "strengthened",
    true,
    runtime.version,
  );
  if (
    record.explorationVersion === 1 ||
    record.candidateExploration ||
    record.strengthenedExploration
  ) {
    await assertExploration(record.candidateExploration, record, "candidate");
    await assertExploration(
      record.strengthenedExploration,
      record,
      "strengthened",
    );
  }
}

export function createInvestigationService(
  dependencies: InvestigationDependencies,
) {
  const { store } = dependencies;
  const now = dependencies.now ?? (() => new Date());
  const makeId = dependencies.id ?? randomUUID;
  const orchestration = dependencies.orchestration ?? "n8n-cloud";

  const event = (
    record: ConnectedInvestigation,
    stage: ConnectedInvestigation["stage"],
    status: ConnectedInvestigation["events"][number]["status"],
    detail: string,
  ): ConnectedInvestigation => {
    const at = now().toISOString();
    return {
      ...record,
      updatedAt: at,
      events: [
        ...record.events,
        {
          id: makeId(),
          at,
          stage,
          status,
          label:
            stage === "queued" ? "Queued for investigation" : stepLabels[stage],
          detail,
        },
      ].slice(-64),
    };
  };

  const load = async (id: string): Promise<StoredInvestigation> => {
    const stored = await store.get(id);
    if (!stored)
      throw new ConnectedError(
        404,
        "INVESTIGATION_NOT_FOUND",
        "This investigation could not be found.",
      );
    return stored;
  };

  const fail = async (
    stored: StoredInvestigation,
    message: string,
  ): Promise<void> => {
    const failed = event(
      { ...stored.record, status: "failed", error: message },
      stored.record.stage,
      "failed",
      message,
    );
    await store.replace(stored, failed);
    if (stored.record.ownerId)
      await finishRunAccess(stored.record.id, "failed");
  };

  async function get(id: string): Promise<ConnectedInvestigation> {
    let stored = await load(id);
    if (
      !terminal(stored.record) &&
      now().getTime() - Date.parse(stored.record.updatedAt) > MAX_IDLE_MS
    ) {
      await fail(
        stored,
        "The workflow did not finish within its bounded execution window. Start a new investigation to retry.",
      );
      stored = await load(id);
    }
    return validateSavedProof(stored.record);
  }

  async function validateSavedProof(
    record: ConnectedInvestigation,
  ): Promise<ConnectedInvestigation> {
    if (record.status === "completed") {
      const validation = {
        runtimeVersion: record.runtimeVersion,
        current: record.runtimeVersion === RUNTIME_VERSION,
      };
      if (!supportsRuntime(record.runtimeVersion))
        return {
          ...record,
          proofValidation: {
            ...validation,
            status: "unsupported",
            detail:
              "The saved proof is preserved. Its recorded runtime is unavailable in this build, so it has not been revalidated.",
          },
        };
      try {
        await assertConnectedProof(record);
      } catch {
        return {
          ...record,
          status: "failed",
          error:
            "The saved recovery does not agree with its recorded runtime and conditions. Start a new investigation to verify it again.",
          proofValidation: {
            ...validation,
            status: "invalid",
            detail:
              "Re-execution did not match the saved business outcomes. The original saved record has been preserved.",
          },
        };
      }
      return {
        ...record,
        proofValidation: {
          ...validation,
          status: "verified",
          detail: validation.current
            ? "Re-executed the retained witness and all recorded baseline conditions with their recorded runtime."
            : "Re-executed the archived proof with its original runtime. This establishes the recorded conditions, rather than validation against a newer runtime.",
        },
      };
    }
    return record;
  }

  async function create(scenario: ScenarioId, seed: number, ownerId?: string) {
    if (
      (scenario !== "payments" && scenario !== "cache") ||
      !Number.isSafeInteger(seed) ||
      seed < 0 ||
      seed > 0xffffffff
    )
      throw new ConnectedError(
        400,
        "INVALID_INPUT",
        "Choose a supported incident and an unsigned 32-bit seed.",
      );
    const today = await store.list(dayStart(now()));
    const reusable = today.find(
      (item) =>
        item.record.ownerId === ownerId &&
        item.record.scenario === scenario &&
        item.record.seed === seed &&
        item.record.runtimeVersion === RUNTIME_VERSION &&
        item.record.explorationVersion === 1 &&
        item.record.orchestration === orchestration &&
        !["failed", "cancelled"].includes(item.record.status) &&
        now().getTime() - Date.parse(item.record.updatedAt) <=
          (item.record.status === "completed" ? 86_400_000 : MAX_IDLE_MS),
    );
    if (reusable) {
      const record = await get(reusable.record.id);
      if (!["failed", "cancelled"].includes(record.status))
        return { id: record.id, reused: true, investigation: record };
    }
    if (today.length >= MAX_DAILY_RUNS)
      throw new ConnectedError(
        429,
        "DAILY_LIMIT",
        "Today's connected investigation limit has been reached. Existing receipts remain available.",
      );
    const runId = makeId();
    const reservation = ownerId
      ? await reserveAccess({
          userId: ownerId,
          resource: "connected",
          key: `${scenario}:${seed}:${RUNTIME_VERSION}`,
          runId,
        })
      : undefined;
    if (reservation?.reused) {
      if (reservation.runId) {
        const investigation = await get(reservation.runId);
        return { id: investigation.id, reused: true, investigation };
      }
      throw new ConnectedError(
        409,
        "RESERVATION_PENDING",
        "This investigation is already reserved. Open its existing progress.",
      );
    }
    const at = now().toISOString();
    const record = event(
      {
        version: 1,
        id: runId,
        scenario,
        seed,
        stage: "queued",
        status: "queued",
        createdAt: at,
        updatedAt: at,
        events: [],
        runtimeVersion: RUNTIME_VERSION,
        explorationVersion: 1,
        orchestration,
        ...(ownerId ? { ownerId, accessReservationId: reservation!.id } : {}),
      },
      "queued",
      "started",
      "The server saved this request before starting its workflow.",
    );
    let stored: StoredInvestigation;
    try {
      stored = await store.insert(record);
    } catch (error) {
      if (reservation) await finishAccess(reservation.id, "failed");
      throw error;
    }
    // Reserve capacity durably before any workflow or billable research request.
    const reserved = await store.list(dayStart(now()));
    const ordered = [...reserved].sort(
      (a, b) =>
        a.record.createdAt.localeCompare(b.record.createdAt) ||
        a.record.id.localeCompare(b.record.id),
    );
    if (
      ordered.findIndex((item) => item.record.id === record.id) >=
        MAX_DAILY_RUNS ||
      reserved.length > MAX_DAILY_RUNS
    ) {
      await fail(
        stored,
        "Today's connected investigation limit has been reached.",
      );
      throw new ConnectedError(
        429,
        "DAILY_LIMIT",
        "Today's connected investigation limit has been reached. Existing receipts remain available.",
      );
    }
    try {
      await dependencies.trigger(record);
    } catch {
      const latest = await load(record.id);
      if (latest.revision === stored.revision)
        await fail(
          latest,
          "The workflow could not be started. No recovery was accepted.",
        );
      throw new ConnectedError(
        502,
        "WORKFLOW_UNAVAILABLE",
        "The connected workflow could not be started. Please try again later.",
      );
    }
    return {
      id: record.id,
      reused: false,
      investigation: await get(record.id),
    };
  }

  async function runStep(
    step: ConnectedStep,
    record: ConnectedInvestigation,
  ): Promise<Partial<ConnectedInvestigation>> {
    const { scenario, seed } = record;
    const runtimeVersion = record.runtimeVersion;
    const suite = makeOrdinarySuite(scenario, seed);
    if (step === "reproduce") {
      const incident = await evaluateWorkload(
        suite,
        policyFor(scenario, "broken"),
        runtimeVersion,
      );
      if (incident.passed)
        throw new ConnectedError(
          409,
          "FAILURE_NOT_REPRODUCED",
          "The selected requests did not reproduce an incident.",
        );
      return { incident: withoutTrace(incident) };
    }
    if (step === "research") {
      const today = await store.list(dayStart(now()));
      const cached = today.find(
        (item) =>
          item.record.id !== record.id &&
          item.record.scenario === scenario &&
          item.record.runtimeVersion === RUNTIME_VERSION &&
          item.record.research?.sources.length &&
          item.record.research.retrievedAt >= dayStart(now()),
      );
      const research = cached?.record.research
        ? { ...cached.record.research, cachedFrom: cached.record.id }
        : await dependencies.research(scenario);
      return { research };
    }
    if (step === "challenge") {
      const candidate = await evaluateWorkload(
        suite,
        policyFor(scenario, "candidate"),
        runtimeVersion,
      );
      if (!candidate.passed)
        throw new ConnectedError(
          409,
          "INITIAL_REPAIR_REJECTED",
          "The initial repair did not pass ordinary checks.",
        );
      const candidateCampaign = await runCampaignCore(
        scenario,
        seed,
        policyFor(scenario, "candidate"),
        { runtimeVersion },
      );
      await assertCampaign(
        candidateCampaign,
        scenario,
        seed,
        "candidate",
        false,
        runtimeVersion,
      );
      const candidateExploration =
        record.explorationVersion === 1
          ? await runDiscoveryCore(
              scenario,
              seed,
              discoveryPolicyFor(scenario, "candidate"),
              { branchCount: CONNECTED_EXPLORATION_BRANCHES, maxMs: 3000 },
            )
          : undefined;
      return {
        candidate: withoutTrace(candidate),
        candidateCampaign,
        ...(candidateExploration ? { candidateExploration } : {}),
      };
    }
    if (step === "reduce") {
      const failure = record.candidateCampaign?.cells.find(
        (cell) => !cell.result.passed,
      );
      if (!failure)
        throw new ConnectedError(
          409,
          "NO_FAILURE_WITNESS",
          "There is no failed condition to reduce.",
        );
      const witness = await minimizeFailureCore(
        failure.suite,
        policyFor(scenario, "candidate"),
        policyFor(scenario, "strengthened"),
        { maxEvaluations: 64, runtimeVersion },
      );
      if (
        !witness.after.passed ||
        witness.before.checks.find((check) => check.id === witness.invariantId)
          ?.passed !== false
      )
        throw new ConnectedError(
          409,
          "WITNESS_REJECTED",
          "The reduced requests did not retain the same failed check.",
        );
      return {
        witness: {
          ...witness,
          before: withoutTrace(witness.before),
          after: withoutTrace(witness.after),
        },
      };
    }
    if (step === "verify") {
      if (!record.witness)
        throw new ConnectedError(
          409,
          "NO_FAILURE_WITNESS",
          "Retain the failure before verifying a stronger repair.",
        );
      const verification = await evaluateWorkload(
        suite,
        policyFor(scenario, "strengthened"),
        runtimeVersion,
      );
      const retained = await evaluateWorkload(
        record.witness.suite,
        policyFor(scenario, "strengthened"),
        runtimeVersion,
      );
      const strengthenedCampaign = await runCampaignCore(
        scenario,
        seed,
        policyFor(scenario, "strengthened"),
        { runtimeVersion },
      );
      await assertCampaign(
        strengthenedCampaign,
        scenario,
        seed,
        "strengthened",
        true,
        runtimeVersion,
      );
      if (!verification.passed || !retained.passed)
        throw new ConnectedError(
          409,
          "RECOVERY_REJECTED",
          "The strengthened repair did not pass the retained workload.",
        );
      const strengthenedExploration =
        record.explorationVersion === 1
          ? await runDiscoveryCore(
              scenario,
              seed,
              discoveryPolicyFor(scenario, "strengthened"),
              { branchCount: CONNECTED_EXPLORATION_BRANCHES, maxMs: 3000 },
            )
          : undefined;
      return {
        verification: withoutTrace(verification),
        strengthenedCampaign,
        ...(strengthenedExploration ? { strengthenedExploration } : {}),
      };
    }
    await assertConnectedProof(record);
    return {};
  }

  async function advance(
    id: string,
    step: ConnectedStep,
  ): Promise<ConnectedInvestigation> {
    const previous = await load(id);
    if (
      previous.record.events.some(
        (item) => item.stage === step && item.status === "completed",
      )
    )
      return get(id);
    if (terminal(previous.record))
      throw new ConnectedError(
        409,
        "INVESTIGATION_TERMINAL",
        "This investigation has already stopped.",
      );
    const index = CONNECTED_STEPS.indexOf(step);
    if (
      index < 0 ||
      (index > 0 &&
        !previous.record.events.some(
          (item) =>
            item.stage === CONNECTED_STEPS[index - 1] &&
            item.status === "completed",
        ))
    )
      throw new ConnectedError(
        409,
        "STAGE_OUT_OF_ORDER",
        "Complete the preceding workflow step before continuing.",
      );
    if (previous.record.stage === step && previous.record.status === "running")
      throw new ConnectedError(
        409,
        "STAGE_IN_PROGRESS",
        "This workflow step is already running.",
      );
    const started = event(
      { ...previous.record, status: "running", stage: step },
      step,
      "started",
      "The workflow began this step.",
    );
    const claimed = await store.replace(previous, started);
    if (!claimed)
      throw new ConnectedError(
        409,
        "STAGE_CHANGED",
        "This investigation changed before the workflow step started.",
      );
    try {
      const patch = await runStep(step, claimed.record);
      const latest = await load(id);
      if (latest.revision !== claimed.revision)
        throw new ConnectedError(
          409,
          "STAGE_CHANGED",
          "This investigation changed while the workflow step was running.",
        );
      const completed = event(
        {
          ...claimed.record,
          ...patch,
          status: step === "complete" ? "completed" : "running",
        },
        step,
        "completed",
        step === "complete"
          ? "The retained failure and all 32 generated conditions passed the strengthened repair."
          : step === "research"
            ? "Cited external context was saved separately from executed reference evidence."
            : "The server saved the observed result of this step.",
      );
      const saved = await store.replace(claimed, completed);
      if (!saved)
        throw new ConnectedError(
          409,
          "STAGE_CHANGED",
          "This investigation changed before the result could be saved.",
        );
      if (saved.record.ownerId && step === "complete")
        await finishRunAccess(id, "completed");
      return saved.record;
    } catch (error) {
      const latest = await load(id);
      if (latest.revision === claimed.revision)
        await fail(
          latest,
          error instanceof ConnectedError
            ? error.message
            : "This workflow step could not finish. No recovery was accepted.",
        );
      throw error;
    }
  }

  async function cancel(id: string): Promise<ConnectedInvestigation> {
    const current = await load(id);
    if (terminal(current.record)) return get(id);
    const cancelled = event(
      { ...current.record, status: "cancelled" },
      current.record.stage,
      "cancelled",
      "The owner stopped the investigation. Later workflow results will not be accepted.",
    );
    await store.replace(current, cancelled);
    if (current.record.ownerId) await finishRunAccess(id, "cancelled");
    return get(id);
  }

  return {
    create,
    get,
    advance,
    cancel,
    list: async (ownerId?: string) =>
      Promise.all(
        (await store.list(dayStart(new Date(now().getTime() - 6 * 86_400_000))))
          .filter((item) => item.record.orchestration === "n8n-cloud")
          .filter((item) => item.record.ownerId === ownerId)
          .slice(0, 8)
          .map((item) => validateSavedProof(item.record)),
      ),
  };
}
