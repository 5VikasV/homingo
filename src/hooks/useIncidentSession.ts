"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { IncidentRun, ScenarioId } from "@/lib/types";
import type {
  CampaignResult,
  FailureWitness,
  ReplayResult,
  StressCell,
} from "@/lib/verification/types";
import {
  evaluateWorkload,
  makeOrdinarySuite,
  minimizeFailure,
  policyFor,
  policySource,
  RUNTIME_VERSION,
  runtimeFor,
  runCampaign,
} from "@/lib/verification";

export type SessionPhase =
  | "ready"
  | "incident"
  | "candidate"
  | "challenging"
  | "reducing"
  | "counterexample"
  | "strengthening"
  | "verified"
  | "cancelled"
  | "error";
export interface SessionEvent {
  id: string;
  at: string;
  title: string;
  detail: string;
}
export interface IncidentSession {
  version: 2;
  runtimeVersion?: string;
  id: string;
  scenario: ScenarioId;
  seed: number;
  createdAt: string;
  updatedAt: string;
  phase: SessionPhase;
  healthy?: ReplayResult;
  incident?: ReplayResult;
  candidate?: ReplayResult;
  verification?: ReplayResult;
  candidateCampaign?: CampaignResult;
  strengthenedCampaign?: CampaignResult;
  witnesses: FailureWitness[];
  events: SessionEvent[];
  error?: string;
  restoredFrom?: string;
  sourceSnapshots?: Record<string, string>;
}

const CURRENT = "nightshift:v2:current";
const HISTORY = "nightshift:v2:history";
const transient = new Set<SessionPhase>([
  "challenging",
  "reducing",
  "strengthening",
]);
const phases = new Set<SessionPhase>([
  "ready",
  "incident",
  "candidate",
  "challenging",
  "reducing",
  "counterexample",
  "strengthening",
  "verified",
  "cancelled",
  "error",
]);
const now = () => new Date().toISOString();
// Event snapshots are reconstructed from the exact suite when inspected.
// Keeping them out of browser storage leaves room for the incident notebook.
const persistable = (value: unknown) =>
  JSON.stringify(value, (key, item) => (key === "trace" ? undefined : item));
/** Sessions saved before explicit engine versioning used the v2 kernel. */
export const incidentRuntime = (session: IncidentSession) =>
  session.runtimeVersion ??
  session.witnesses[0]?.runtimeVersion ??
  "nightshift-replay/2.0.0";
const event = (title: string, detail: string): SessionEvent => ({
  id: crypto.randomUUID(),
  at: now(),
  title,
  detail,
});
function valid(value: unknown): value is IncidentSession {
  const s = value as Partial<IncidentSession> | null;
  return Boolean(
    s &&
    s.version === 2 &&
    typeof s.id === "string" &&
    (s.scenario === "payments" || s.scenario === "cache") &&
    Number.isSafeInteger(s.seed) &&
    (s.seed as number) >= 0 &&
    (s.seed as number) <= 0xffffffff &&
    phases.has(s.phase as SessionPhase) &&
    Array.isArray(s.events) &&
    s.events.every(
      (item) =>
        item &&
        typeof item.id === "string" &&
        typeof item.at === "string" &&
        typeof item.title === "string" &&
        typeof item.detail === "string",
    ) &&
    Array.isArray(s.witnesses) &&
    s.witnesses.every(
      (item) =>
        item &&
        typeof item.id === "string" &&
        item.suite &&
        Array.isArray(item.suite.requests) &&
        item.before &&
        Array.isArray(item.before.checks) &&
        item.after &&
        Array.isArray(item.after.checks),
    ),
  );
}
function safeRestore(value: IncidentSession): IncidentSession {
  if (transient.has(value.phase))
    return { ...value, phase: "cancelled", error: undefined };
  if (value.phase === "verified") {
    const result = value.verification;
    const campaign = value.strengthenedCampaign;
    const unique = new Set(
      campaign?.cells?.map((cell) => `${cell.row}:${cell.column}`),
    );
    const proven =
      result?.passed &&
      result.scenario === value.scenario &&
      result.seed === value.seed &&
      result.checks.length > 0 &&
      result.checks.every((check) => check.passed) &&
      /^[a-f0-9]{64}$/.test(result.sourceHash) &&
      campaign?.status === "complete" &&
      campaign.completed === 32 &&
      campaign.total === 32 &&
      campaign.cells.length === 32 &&
      unique.size === 32 &&
      campaign.scenario === value.scenario &&
      campaign.seed === value.seed &&
      campaign.sourceHash === result.sourceHash &&
      campaign.cells.every(
        (cell) =>
          cell.row >= 0 &&
          cell.row < 4 &&
          cell.column >= 0 &&
          cell.column < 8 &&
          cell.result?.passed &&
          cell.result.sourceHash === result.sourceHash &&
          cell.result.checks.length > 0 &&
          cell.result.checks.every((check) => check.passed),
      ) &&
      value.witnesses.length > 0 &&
      value.witnesses.every(
        (witness) =>
          !witness.before.passed &&
          witness.after.passed &&
          witness.after.sourceHash === result.sourceHash,
      );
    if (!proven) return { ...value, phase: "cancelled", error: undefined };
  }
  if (value.phase === "counterexample" && !value.witnesses.length)
    return { ...value, phase: "cancelled", error: undefined };
  return value;
}

export function useIncidentSession(
  initialScenario: ScenarioId = "payments",
  startIncident = false,
) {
  const [session, setSession] = useState<IncidentSession | null>(null);
  const [history, setHistory] = useState<IncidentSession[]>([]);
  const [legacyHistory, setLegacyHistory] = useState<IncidentRun[]>([]);
  const [busy, setBusy] = useState(false);
  const [storageError, setStorageError] = useState(false);
  const [selectedCell, setSelectedCell] = useState<StressCell | null>(null);
  const operation = useRef(0);
  const abort = useRef<AbortController | null>(null);
  const initialized = useRef(false);
  const mounted = useRef(false);
  const current = useRef<IncidentSession | null>(null);
  current.current = session;

  const begin = useCallback(() => {
    abort.current?.abort();
    const controller = new AbortController();
    abort.current = controller;
    const id = ++operation.current;
    setBusy(true);
    return { id, controller };
  }, []);
  const replace = useCallback((id: number, next: IncidentSession) => {
    if (id !== operation.current || !mounted.current) return false;
    current.current = next;
    setSession(next);
    return true;
  }, []);
  const finish = useCallback((id: number) => {
    if (id === operation.current && mounted.current) setBusy(false);
  }, []);
  const fail = useCallback((id: number, error: unknown) => {
    if (id !== operation.current || !mounted.current) return;
    const message =
      error instanceof Error
        ? error.message
        : "The check could not finish. Start again to repeat the same conditions.";
    setSession((previous) =>
      previous
        ? { ...previous, phase: "error", error: message, updatedAt: now() }
        : previous,
    );
    setBusy(false);
  }, []);

  const create = useCallback(
    async (
      scenario: ScenarioId,
      seed = 1842,
      inject = false,
      restoredFrom?: string,
    ) => {
      const { id } = begin();
      setSelectedCell(null);
      try {
        const healthy = await evaluateWorkload(
          makeOrdinarySuite(scenario, seed, true),
          policyFor(scenario, "strengthened"),
        );
        const incident = inject
          ? await evaluateWorkload(
              makeOrdinarySuite(scenario, seed),
              policyFor(scenario, "broken"),
            )
          : undefined;
        const next: IncidentSession = {
          version: 2,
          runtimeVersion: RUNTIME_VERSION,
          id: crypto.randomUUID(),
          scenario,
          seed,
          createdAt: now(),
          updatedAt: now(),
          phase: inject ? "incident" : "ready",
          healthy,
          incident,
          witnesses: [],
          sourceSnapshots: Object.fromEntries(
            (
              [
                "broken",
                "control",
                "candidate",
                "strengthened",
                "uncached",
              ] as const
            ).map((policyId) => [
              policyId,
              policySource(policyFor(scenario, policyId)),
            ]),
          ),
          restoredFrom,
          events: [
            event(
              "Healthy reference established",
              `${healthy.caseCount} requests were checked before the failure.`,
            ),
            ...(incident
              ? [
                  event(
                    "Failure reproduced",
                    `${incident.checks.filter((check) => !check.passed).length} business checks failed while the service continued responding.`,
                  ),
                ]
              : []),
          ],
        };
        replace(id, next);
      } catch (error) {
        fail(id, error);
      } finally {
        finish(id);
      }
    },
    [begin, fail, finish, replace],
  );

  useEffect(() => {
    if (initialized.current) return;
    initialized.current = true;
    if (startIncident) {
      const url = new URL(window.location.href);
      url.searchParams.delete("start");
      url.searchParams.set("view", "checkout");
      window.history.replaceState(
        window.history.state,
        "",
        `${url.pathname}${url.search}${url.hash}`,
      );
    }
    let saved: IncidentSession | null = null;
    try {
      const parsed = JSON.parse(localStorage.getItem(HISTORY) || "[]");
      if (Array.isArray(parsed))
        setHistory(parsed.filter(valid).map(safeRestore).slice(0, 8));
      const existing = JSON.parse(sessionStorage.getItem(CURRENT) || "null");
      if (valid(existing)) saved = safeRestore(existing);
      const prior = JSON.parse(
        localStorage.getItem("nightshift-history") || "[]",
      );
      if (Array.isArray(prior))
        setLegacyHistory(
          prior
            .filter(
              (item) =>
                item?.id &&
                (item.scenario === "payments" || item.scenario === "cache") &&
                Number.isSafeInteger(item.seed),
            )
            .slice(0, 8),
        );
    } catch {
      /* A damaged browser record never prevents a fresh incident. */
    }
    if (!startIncident && saved) {
      current.current = saved;
      setSession(saved);
    } else void create(initialScenario, 1842, startIncident);
  }, [create, initialScenario, startIncident]);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      queueMicrotask(() => {
        if (!mounted.current) {
          abort.current?.abort();
          operation.current++;
        }
      });
    };
  }, []);

  useEffect(() => {
    if (!session) return;
    try {
      sessionStorage.setItem(CURRENT, persistable(session));
      if (
        [
          "incident",
          "candidate",
          "counterexample",
          "verified",
          "cancelled",
        ].includes(session.phase)
      ) {
        setHistory((previous) => {
          const next = [
            session,
            ...previous.filter((item) => item.id !== session.id),
          ].slice(0, 8);
          try {
            localStorage.setItem(HISTORY, persistable(next));
          } catch {
            setStorageError(true);
          }
          return next;
        });
      }
    } catch {
      setStorageError(true);
    }
  }, [session]);

  const inject = useCallback(async () => {
    const base = current.current;
    if (!base) return;
    const { id } = begin();
    try {
      const result = await evaluateWorkload(
        makeOrdinarySuite(base.scenario, base.seed),
        policyFor(base.scenario, "broken"),
        incidentRuntime(base),
      );
      replace(id, {
        ...base,
        phase: "incident",
        incident: result,
        candidate: undefined,
        verification: undefined,
        candidateCampaign: undefined,
        strengthenedCampaign: undefined,
        witnesses: [],
        error: undefined,
        updatedAt: now(),
        events: [
          ...base.events,
          event(
            "Failure reproduced",
            `${result.checks.filter((check) => !check.passed).length} customer-level checks failed. The reference fault remains active.`,
          ),
        ],
      });
    } catch (error) {
      fail(id, error);
    } finally {
      finish(id);
    }
  }, [begin, fail, finish, replace]);

  const findRepair = useCallback(async () => {
    const base = current.current;
    if (!base) return;
    const { id } = begin();
    try {
      const suite = makeOrdinarySuite(base.scenario, base.seed);
      let candidate: ReplayResult | undefined;
      for (const policyId of ["broken", "control", "candidate"] as const) {
        const result = await evaluateWorkload(
          suite,
          policyFor(base.scenario, policyId),
          incidentRuntime(base),
        );
        if (result.passed) {
          candidate = result;
          break;
        }
      }
      if (!candidate)
        throw new Error(
          "No candidate passed the initial requests. The failed outcome is retained for inspection.",
        );
      replace(id, {
        ...base,
        phase: "candidate",
        candidate,
        sourceSnapshots: {
          ...base.sourceSnapshots,
          [candidate.policyId]: runtimeFor(incidentRuntime(base)).policySource(
            policyFor(base.scenario, candidate.policyId),
          ),
        },
        updatedAt: now(),
        events: [
          ...base.events,
          event(
            "A repair passed the initial checks",
            `${candidate.checks.length} checks passed across ${candidate.caseCount} requests. Challenging conditions have not been checked yet.`,
          ),
        ],
      });
    } catch (error) {
      fail(id, error);
    } finally {
      finish(id);
    }
  }, [begin, fail, finish, replace]);

  const explainCell = useCallback(
    async (cell: StressCell) => {
      setSelectedCell(cell);
      const base = current.current;
      if (!base || cell.result.passed || cell.suite.scenario !== base.scenario)
        return;
      const { id, controller } = begin();
      replace(id, { ...base, phase: "reducing", updatedAt: now() });
      try {
        const investigatedPolicy = policyFor(
          base.scenario,
          cell.result.policyId,
        );
        const versionCheck = await evaluateWorkload(
          cell.suite,
          investigatedPolicy,
          incidentRuntime(base),
        );
        if (versionCheck.sourceHash !== cell.result.sourceHash)
          throw new Error(
            "This saved condition belongs to an earlier source version. Start a fresh incident to challenge the current repair.",
          );
        const witness = await minimizeFailure(
          cell.suite,
          investigatedPolicy,
          policyFor(base.scenario, "strengthened"),
          {
            signal: controller.signal,
            maxEvaluations: 64,
            runtimeVersion: incidentRuntime(base),
          },
        );
        replace(id, {
          ...base,
          phase:
            base.phase === "verified" && witness.after.passed
              ? "verified"
              : "counterexample",
          witnesses: [
            witness,
            ...base.witnesses.filter(
              (item) => item.suite.id !== witness.suite.id,
            ),
          ].slice(0, 3),
          updatedAt: now(),
          events: [
            ...base.events,
            event(
              "The surviving failure was isolated",
              `${witness.originalCount} requests reduced to ${witness.reducedCount}. ${witness.invariantLabel} still fails.`,
            ),
          ],
        });
      } catch (error) {
        if (!controller.signal.aborted) fail(id, error);
      } finally {
        finish(id);
      }
    },
    [begin, fail, finish, replace],
  );

  const challenge = useCallback(async () => {
    const base = current.current;
    if (!base?.candidate) return;
    const { id, controller } = begin();
    setSelectedCell(null);
    const partial: CampaignResult = {
      id: crypto.randomUUID(),
      scenario: base.scenario,
      seed: base.seed,
      policyId: "candidate",
      sourceHash: base.candidate.sourceHash,
      cells: [],
      completed: 0,
      total: 32,
      status: "cancelled",
      durationMs: 0,
    };
    replace(id, {
      ...base,
      phase: "challenging",
      candidateCampaign: partial,
      strengthenedCampaign: undefined,
      verification: undefined,
      updatedAt: now(),
    });
    try {
      const candidatePolicy = policyFor(base.scenario, "candidate");
      const versionCheck = await evaluateWorkload(
        makeOrdinarySuite(base.scenario, base.seed),
        candidatePolicy,
        incidentRuntime(base),
      );
      if (versionCheck.sourceHash !== base.candidate.sourceHash)
        throw new Error(
          "The repair source changed since this incident was saved. Start a fresh incident to test the current version.",
        );
      const campaign = await runCampaign(
        base.scenario,
        base.seed,
        candidatePolicy,
        {
          runtimeVersion: incidentRuntime(base),
          signal: controller.signal,
          maxMs: 5000,
          onProgress: (cell, completed, total) => {
            partial.cells.push(cell);
            partial.completed = completed;
            partial.total = total;
            replace(id, {
              ...base,
              phase: "challenging",
              candidateCampaign: { ...partial, cells: [...partial.cells] },
              updatedAt: now(),
            });
          },
        },
      );
      if (id !== operation.current) return;
      const failed = campaign.cells.find((cell) => !cell.result.passed);
      const withCampaign: IncidentSession = {
        ...base,
        candidateCampaign: campaign,
        updatedAt: now(),
        phase: campaign.status === "complete" ? "counterexample" : "cancelled",
        events: [
          ...base.events,
          event(
            "Repair stress-tested",
            `${campaign.completed}/${campaign.total} conditions executed; ${campaign.cells.filter((cell) => !cell.result.passed).length} conditions failed.`,
          ),
        ],
      };
      if (campaign.status !== "complete") {
        replace(id, withCampaign);
        return;
      }
      if (!failed) {
        replace(id, { ...withCampaign, phase: "candidate" });
        return;
      }
      setSelectedCell(failed);
      replace(id, { ...withCampaign, phase: "reducing" });
      const witness = await minimizeFailure(
        failed.suite,
        policyFor(base.scenario, "candidate"),
        policyFor(base.scenario, "strengthened"),
        {
          signal: controller.signal,
          maxEvaluations: 64,
          runtimeVersion: incidentRuntime(base),
        },
      );
      replace(id, {
        ...withCampaign,
        phase: "counterexample",
        witnesses: [witness, ...base.witnesses].slice(0, 3),
        events: [
          ...withCampaign.events,
          event(
            "The surviving failure was isolated",
            `${witness.originalCount} requests reduced to ${witness.reducedCount}. ${witness.invariantLabel} still fails.`,
          ),
        ],
        updatedAt: now(),
      });
    } catch (error) {
      if (!controller.signal.aborted) fail(id, error);
    } finally {
      finish(id);
    }
  }, [begin, fail, finish, replace]);

  const strengthen = useCallback(async () => {
    const base = current.current;
    if (!base || !base.witnesses.length) return;
    const { id, controller } = begin();
    const policy = policyFor(base.scenario, "strengthened");
    try {
      const sourceSnapshots = {
        ...base.sourceSnapshots,
        strengthened: runtimeFor(incidentRuntime(base)).policySource(policy),
      };
      const partial: CampaignResult = {
        id: crypto.randomUUID(),
        scenario: base.scenario,
        seed: base.seed,
        policyId: "strengthened",
        sourceHash: base.witnesses[0].after.sourceHash,
        cells: [],
        completed: 0,
        total: 32,
        status: "cancelled",
        durationMs: 0,
      };
      replace(id, {
        ...base,
        sourceSnapshots,
        phase: "strengthening",
        strengthenedCampaign: partial,
        updatedAt: now(),
      });
      for (const witness of base.witnesses) {
        const result = await evaluateWorkload(
          witness.suite,
          policy,
          incidentRuntime(base),
        );
        if (!result.passed)
          throw new Error(
            "The stronger policy did not pass a saved failure. Recovery cannot be verified.",
          );
      }
      const verification = await evaluateWorkload(
        makeOrdinarySuite(base.scenario, base.seed),
        policy,
        incidentRuntime(base),
      );
      partial.sourceHash = verification.sourceHash;
      const campaign = await runCampaign(base.scenario, base.seed, policy, {
        runtimeVersion: incidentRuntime(base),
        signal: controller.signal,
        maxMs: 5000,
        onProgress: (cell, completed, total) => {
          partial.cells.push(cell);
          partial.completed = completed;
          partial.total = total;
          replace(id, {
            ...base,
            sourceSnapshots,
            phase: "strengthening",
            verification,
            strengthenedCampaign: { ...partial, cells: [...partial.cells] },
            updatedAt: now(),
          });
        },
      });
      const complete =
        campaign.status === "complete" &&
        campaign.completed === campaign.total &&
        campaign.cells.every((cell) => cell.result.passed) &&
        verification.passed;
      replace(id, {
        ...base,
        sourceSnapshots,
        phase: complete
          ? "verified"
          : campaign.status !== "complete"
            ? "cancelled"
            : "counterexample",
        verification,
        strengthenedCampaign: campaign,
        updatedAt: now(),
        events: [
          ...base.events,
          event(
            complete
              ? "Recovery independently verified"
              : "Verification is incomplete",
            `${campaign.cells.filter((cell) => cell.result.passed).length}/${campaign.total} conditions passed. ${base.witnesses.length} saved failure checks were replayed with the fault still enabled.`,
          ),
        ],
      });
    } catch (error) {
      if (!controller.signal.aborted) fail(id, error);
    } finally {
      finish(id);
    }
  }, [begin, fail, finish, replace]);

  const cancel = useCallback(() => {
    abort.current?.abort();
    operation.current++;
    setBusy(false);
    setSession((previous) =>
      previous
        ? {
            ...previous,
            phase: "cancelled",
            updatedAt: now(),
            events: [
              ...previous.events,
              event(
                "Run paused",
                "Completed checks were retained. Unchecked conditions are not treated as passing.",
              ),
            ],
          }
        : previous,
    );
  }, []);
  const restore = useCallback((value: IncidentSession) => {
    abort.current?.abort();
    operation.current++;
    setBusy(false);
    setSelectedCell(null);
    const next = safeRestore(value);
    current.current = next;
    setSession(next);
  }, []);

  return {
    session,
    history,
    legacyHistory,
    busy,
    storageError,
    selectedCell,
    setSelectedCell,
    create,
    inject,
    findRepair,
    challenge,
    strengthen,
    explainCell,
    cancel,
    restore,
  };
}
