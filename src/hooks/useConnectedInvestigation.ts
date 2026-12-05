"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { ScenarioId } from "@/lib/types";
import {
  CONNECTED_STEPS,
  type ConnectedInvestigation,
  type ConnectedReadiness,
  type CreateInvestigationResponse,
} from "@/lib/connected/types";

const STORAGE = "nightshift:connected:runs:v1";
const stages = new Set<string>(["queued", ...CONNECTED_STEPS]);
const statuses = new Set([
  "queued",
  "running",
  "completed",
  "failed",
  "cancelled",
]);
const terminal = new Set(["completed", "failed", "cancelled"]);
const safeId = (value: unknown): value is string =>
  typeof value === "string" && /^[A-Za-z0-9_-]{8,120}$/.test(value);

function savedRuns(): Record<string, string> {
  try {
    const stored: unknown = JSON.parse(sessionStorage.getItem(STORAGE) ?? "{}");
    if (!stored || typeof stored !== "object" || Array.isArray(stored))
      return {};
    return Object.fromEntries(
      Object.entries(stored)
        .filter(
          ([key, value]) => /^(payments|cache):\d+$/.test(key) && safeId(value),
        )
        .slice(-20),
    );
  } catch {
    return {};
  }
}
function remember(scope: string, id?: string) {
  try {
    const records = savedRuns();
    if (id) records[scope] = id;
    else delete records[scope];
    sessionStorage.setItem(STORAGE, JSON.stringify(records));
  } catch {
    // The authoritative receipt still lives in the workflow's storage.
  }
}
function validRun(
  value: unknown,
  scenario: ScenarioId,
  seed: number,
  id?: string,
): value is ConnectedInvestigation {
  if (!value || typeof value !== "object") return false;
  const run = value as Partial<ConnectedInvestigation>;
  return Boolean(
    run.version === 1 &&
    safeId(run.id) &&
    (!id || run.id === id) &&
    run.scenario === scenario &&
    run.seed === seed &&
    stages.has(run.stage ?? "") &&
    statuses.has(run.status ?? "") &&
    typeof run.createdAt === "string" &&
    typeof run.updatedAt === "string" &&
    typeof run.runtimeVersion === "string" &&
    Array.isArray(run.events) &&
    run.events.every(
      (event) =>
        event &&
        typeof event.id === "string" &&
        typeof event.at === "string" &&
        stages.has(event.stage) &&
        ["started", "completed", "failed", "cancelled"].includes(
          event.status,
        ) &&
        typeof event.label === "string" &&
        typeof event.detail === "string",
    ),
  );
}
function validReadiness(value: unknown): value is ConnectedReadiness {
  if (!value || typeof value !== "object") return false;
  const status = value as Partial<ConnectedReadiness>;
  return (
    typeof status.configured === "boolean" &&
    typeof status.enabled === "boolean" &&
    typeof status.ready === "boolean" &&
    typeof status.reason === "string" &&
    typeof status.providers?.n8n === "boolean" &&
    typeof status.providers.olostep === "boolean"
  );
}
async function json(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    throw new Error(
      "The workflow returned an unreadable response. Please check again.",
    );
  }
}
function publicError(value: unknown, fallback: string) {
  const message = (value as { error?: unknown } | null)?.error;
  return typeof message === "string" &&
    message.length > 0 &&
    message.length < 320
    ? message
    : fallback;
}

export function useConnectedInvestigation(scenario: ScenarioId, seed: number) {
  const scope = `${scenario}:${seed}`;
  const [readiness, setReadiness] = useState<ConnectedReadiness | null>(null);
  const [investigation, setInvestigation] =
    useState<ConnectedInvestigation | null>(null);
  const [checking, setChecking] = useState(true);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState("");
  const [pollError, setPollError] = useState("");
  const [reused, setReused] = useState(false);
  const [canCancel, setCanCancel] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const generation = useRef(0);
  const activePoll = useRef(0);
  const controller = useRef<AbortController | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pollFunction = useRef<((id: string) => Promise<void>) | null>(null);
  const previousScope = useRef<string | null>(null);

  useEffect(() => {
    const request = new AbortController();
    controller.current?.abort();
    controller.current = request;
    if (timer.current) clearTimeout(timer.current);
    const operation = ++generation.current;
    const current = () =>
      generation.current === operation && !request.signal.aborted;
    setReadiness(null);
    if (previousScope.current !== scope) setInvestigation(null);
    previousScope.current = scope;
    setChecking(true);
    setStarting(false);
    setError("");
    setPollError("");
    setReused(false);
    setCanCancel(false);
    setCancelling(false);
    let consecutiveFailures = 0;
    const started = Date.now();

    const poll = async (id: string, pollId: number) => {
      const currentPoll = () => current() && activePoll.current === pollId;
      try {
        const response = await fetch(
          `/api/investigations/${encodeURIComponent(id)}`,
          {
            signal: request.signal,
            cache: "no-store",
          },
        );
        const data = await json(response);
        if (!currentPoll()) return;
        if (!response.ok) {
          if (response.status === 404) remember(scope);
          throw new Error(
            publicError(data, "This investigation could not be retrieved."),
          );
        }
        const run = (data as { investigation?: unknown }).investigation;
        if (!validRun(run, scenario, seed, id))
          throw new Error(
            "The received evidence does not match this workload. Start a fresh investigation.",
          );
        consecutiveFailures = 0;
        setInvestigation(run);
        setCanCancel(
          (data as { canCancel?: unknown }).canCancel === true &&
            !terminal.has(run.status),
        );
        setPollError("");
        if (terminal.has(run.status)) return;
        if (Date.now() - started > 10 * 60_000) {
          setPollError(
            "Updates are paused while the workflow finishes. Check again to retrieve its result.",
          );
          return;
        }
        timer.current = setTimeout(() => void poll(id, pollId), 1800);
      } catch (failure) {
        if (!currentPoll()) return;
        consecutiveFailures += 1;
        if (consecutiveFailures < 3) {
          timer.current = setTimeout(() => void poll(id, pollId), 2000);
          return;
        }
        setPollError(
          failure instanceof Error
            ? failure.message
            : "The latest workflow update could not be retrieved. Check again to continue.",
        );
      }
    };
    pollFunction.current = (id) => poll(id, ++activePoll.current);
    const status = async () => {
      try {
        const response = await fetch("/api/investigations/status", {
          signal: request.signal,
          cache: "no-store",
        });
        const data = await json(response);
        if (!current()) return;
        if (!response.ok || !validReadiness(data))
          throw new Error("The connected workflow is unavailable right now.");
        setReadiness(data);
      } catch {
        if (current())
          setError(
            "The connected workflow is unavailable right now. The reference checkout below is ready to use.",
          );
      } finally {
        if (current()) setChecking(false);
      }
    };
    void status();
    const id = savedRuns()[scope];
    if (id) void pollFunction.current(id);
    return () => {
      request.abort();
      if (timer.current) clearTimeout(timer.current);
      if (generation.current === operation) generation.current += 1;
    };
  }, [scenario, seed, scope, refresh]);

  const start = useCallback(async () => {
    if (!readiness?.ready || starting || previousScope.current !== scope)
      return;
    const request = controller.current;
    if (!request || request.signal.aborted) return;
    const operation = generation.current;
    activePoll.current += 1;
    if (timer.current) clearTimeout(timer.current);
    setStarting(true);
    setError("");
    setPollError("");
    setReused(false);
    try {
      const response = await fetch("/api/investigations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ scenario, seed }),
        signal: request.signal,
      });
      const data = await json(response);
      if (generation.current !== operation || request.signal.aborted) return;
      if (!response.ok)
        throw new Error(
          publicError(
            data,
            "The investigation could not start. Please try again.",
          ),
        );
      const created = data as Partial<CreateInvestigationResponse>;
      if (
        !safeId(created.id) ||
        !validRun(created.investigation, scenario, seed, created.id)
      )
        throw new Error(
          "The received investigation does not match this workload.",
        );
      remember(scope, created.id);
      setInvestigation(created.investigation);
      setCanCancel(
        created.canCancel === true &&
          !terminal.has(created.investigation.status),
      );
      setReused(created.reused === true);
      if (!terminal.has(created.investigation.status))
        void pollFunction.current?.(created.id);
    } catch (failure) {
      if (generation.current !== operation || request.signal.aborted) return;
      setError(
        failure instanceof Error
          ? failure.message
          : "The investigation could not start. Please try again.",
      );
    } finally {
      if (generation.current === operation && !request.signal.aborted)
        setStarting(false);
    }
  }, [readiness?.ready, starting, scenario, seed, scope]);

  const cancel = useCallback(async () => {
    if (
      !investigation ||
      !canCancel ||
      cancelling ||
      previousScope.current !== scope
    )
      return;
    const request = controller.current;
    if (!request || request.signal.aborted) return;
    const operation = generation.current;
    activePoll.current += 1;
    if (timer.current) clearTimeout(timer.current);
    setCancelling(true);
    setError("");
    try {
      const response = await fetch(
        `/api/investigations/${encodeURIComponent(investigation.id)}`,
        { method: "DELETE", signal: request.signal },
      );
      const data = await json(response);
      if (generation.current !== operation || request.signal.aborted) return;
      if (!response.ok) {
        if (response.status === 403) setCanCancel(false);
        throw new Error(
          publicError(
            data,
            "The workflow could not be stopped. Its latest recorded state remains available.",
          ),
        );
      }
      const run = (data as { investigation?: unknown }).investigation;
      if (!validRun(run, scenario, seed, investigation.id))
        throw new Error(
          "The stop response could not be confirmed. Check the workflow's latest state.",
        );
      setInvestigation(run);
      setCanCancel(
        (data as { canCancel?: unknown }).canCancel === true &&
          !terminal.has(run.status),
      );
      setPollError("");
      if (!terminal.has(run.status)) void pollFunction.current?.(run.id);
    } catch (failure) {
      if (generation.current !== operation || request.signal.aborted) return;
      setError(
        failure instanceof Error
          ? failure.message
          : "The workflow could not be stopped.",
      );
      void pollFunction.current?.(investigation.id);
    } finally {
      if (generation.current === operation && !request.signal.aborted)
        setCancelling(false);
    }
  }, [investigation, canCancel, cancelling, scenario, seed, scope]);

  const reconnect = useCallback(() => setRefresh((value) => value + 1), []);
  const dismiss = useCallback(() => {
    remember(scope);
    setRefresh((value) => value + 1);
  }, [scope]);
  return {
    readiness,
    investigation:
      investigation?.scenario === scenario && investigation.seed === seed
        ? investigation
        : null,
    checking,
    starting,
    error,
    pollError,
    reused,
    canCancel,
    cancelling,
    cancel,
    start,
    reconnect,
    dismiss,
  };
}
