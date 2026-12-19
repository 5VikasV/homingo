"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { AiRepairRun, AiRepairReadiness } from "@/lib/ai-repair/run-types";
import type { RepairExample } from "@/lib/ai-repair/types";

export interface RepairSubmission {
  contractId: string;
  source: string;
  description?: string;
  examples?: RepairExample[];
  validationExamples?: RepairExample[];
  relations?: string[];
}
const isRunning = (run: AiRepairRun | null) =>
  run?.status === "queued" || run?.status === "running";

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(path, {
    ...options,
    cache: "no-store",
    credentials: "same-origin",
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok)
    throw new Error(
      typeof body.error === "string"
        ? body.error
        : "This request could not complete. Please try again.",
    );
  return body as T;
}

/** Server-owned history and progress; switching accounts discards visible private data. */
export function useAiRepair(active: boolean, userId: string | undefined) {
  const [readiness, setReadiness] = useState<AiRepairReadiness | null>(null);
  const [history, setHistory] = useState<AiRepairRun[]>([]);
  const [loadedFor, setLoadedFor] = useState(userId);
  const [run, setRun] = useState<AiRepairRun | null>(null);
  const [error, setError] = useState("");
  const [checking, setChecking] = useState(false);
  const [starting, setStarting] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [loadingRun, setLoadingRun] = useState(false);
  const generation = useRef(0);
  const selection = useRef(0);
  const startingRef = useRef(false);
  const pending = useRef<{ body: string; key: string } | null>(null);
  const user = useRef(userId);
  user.current = userId;

  const update = useCallback((value: AiRepairRun) => {
    setRun(value);
    setHistory((items) =>
      [value, ...items.filter((item) => item.id !== value.id)].slice(0, 30),
    );
  }, []);

  const refresh = useCallback(async () => {
    const epoch = generation.current;
    setChecking(true);
    try {
      const value = await request<AiRepairReadiness>("/api/ai-runs/status");
      if (epoch === generation.current) {
        setReadiness(value);
        setError("");
      }
    } catch (cause) {
      if (epoch === generation.current)
        setError(
          cause instanceof Error
            ? cause.message
            : "Unable to check AI repair availability.",
        );
    } finally {
      if (epoch === generation.current) setChecking(false);
    }
  }, []);

  useEffect(() => {
    generation.current += 1;
    selection.current += 1;
    startingRef.current = false;
    pending.current = null;
    setLoadedFor(userId);
    setRun(null);
    setHistory([]);
    setError("");
    setStarting(false);
    setCancelling(false);
    setLoadingRun(false);
    if (!active) return;
    const epoch = generation.current,
      ticket = selection.current;
    void refresh();
    if (userId)
      void request<{ runs: AiRepairRun[] }>("/api/ai-runs")
        .then((data) => {
          if (epoch === generation.current) {
            setHistory(data.runs);
            const unfinished = data.runs.find((item) => isRunning(item));
            if (unfinished && ticket === selection.current) setRun(unfinished);
          }
        })
        .catch((cause) => {
          if (epoch === generation.current)
            setError(
              cause instanceof Error
                ? cause.message
                : "Private history could not be loaded.",
            );
        });
    return () => {
      generation.current += 1;
      selection.current += 1;
    };
  }, [active, userId, refresh]);

  useEffect(() => {
    if (!active || !userId || !run || !isRunning(run)) return;
    const epoch = generation.current,
      ticket = selection.current,
      id = run.id;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const data = await request<{ run: AiRepairRun }>(
          `/api/ai-runs/${encodeURIComponent(id)}`,
          { signal: controller.signal },
        );
        if (
          epoch !== generation.current ||
          ticket !== selection.current ||
          controller.signal.aborted
        )
          return;
        update(data.run);
        setError("");
        if (isRunning(data.run)) timer = setTimeout(poll, 1800);
      } catch (cause) {
        if (
          controller.signal.aborted ||
          epoch !== generation.current ||
          ticket !== selection.current
        )
          return;
        setError(
          cause instanceof Error
            ? cause.message
            : "Progress could not be refreshed. No new result is inferred.",
        );
        timer = setTimeout(poll, 5000);
      }
    };
    timer = setTimeout(poll, 900);
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [active, userId, run?.id, run?.status, update]);

  const start = useCallback(
    async (input: RepairSubmission) => {
      if (!user.current || startingRef.current) return;
      const body = JSON.stringify(input);
      if (new TextEncoder().encode(body).byteLength > 65536) {
        setError("Keep the complete submission below 64 KiB.");
        return;
      }
      const epoch = generation.current;
      selection.current += 1;
      startingRef.current = true;
      setStarting(true);
      setError("");
      if (pending.current?.body !== body)
        pending.current = { body, key: crypto.randomUUID() };
      try {
        const data = await request<{ run: AiRepairRun; reused: boolean }>(
          "/api/ai-runs",
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "Idempotency-Key": pending.current.key,
            },
            body,
          },
        );
        if (epoch === generation.current) {
          update(data.run);
          pending.current = null;
        }
      } catch (cause) {
        if (epoch === generation.current)
          setError(
            cause instanceof Error
              ? cause.message
              : "The investigation could not start.",
          );
      } finally {
        if (epoch === generation.current) {
          startingRef.current = false;
          setStarting(false);
        }
      }
    },
    [update],
  );

  const select = useCallback(
    async (id: string) => {
      if (!user.current) return;
      const epoch = generation.current,
        ticket = ++selection.current;
      setLoadingRun(true);
      setError("");
      try {
        const data = await request<{ run: AiRepairRun }>(
          `/api/ai-runs/${encodeURIComponent(id)}`,
        );
        if (epoch === generation.current && ticket === selection.current)
          update(data.run);
      } catch (cause) {
        if (epoch === generation.current && ticket === selection.current)
          setError(
            cause instanceof Error
              ? cause.message
              : "This investigation could not be opened.",
          );
      } finally {
        if (epoch === generation.current && ticket === selection.current)
          setLoadingRun(false);
      }
    },
    [update],
  );

  const cancel = useCallback(async () => {
    if (!run || !isRunning(run) || cancelling) return;
    const epoch = generation.current;
    selection.current += 1;
    setCancelling(true);
    setError("");
    try {
      const data = await request<{ run: AiRepairRun }>(
        `/api/ai-runs/${encodeURIComponent(run.id)}`,
        { method: "DELETE" },
      );
      if (epoch === generation.current) update(data.run);
    } catch (cause) {
      if (epoch === generation.current) {
        setError(
          cause instanceof Error
            ? cause.message
            : "Cancellation could not be confirmed.",
        );
        void select(run.id);
      }
    } finally {
      if (epoch === generation.current) setCancelling(false);
    }
  }, [run, cancelling, update, select]);

  return {
    readiness,
    checking,
    history: loadedFor === userId ? history : [],
    run: loadedFor === userId ? run : null,
    error: loadedFor === userId ? error : "",
    starting,
    cancelling,
    loadingRun,
    refresh,
    start,
    select,
    cancel,
    busy: starting || isRunning(run),
  };
}

export interface AiAccessState {
  user: { id: string; name: string; email: string } | null;
  approved: boolean;
  configured: boolean;
  authMethod: "email-password";
  usage?: {
    limits: Record<string, number>;
    used: Record<string, number>;
    remaining: Record<string, number>;
    active: {
      id: string;
      resource: string;
      runId: string;
      expiresAt: string;
    } | null;
  } | null;
}

export function useAiAccess(active: boolean, userId: string | undefined) {
  const [access, setAccess] = useState<AiAccessState | null>(null);
  const [loading, setLoading] = useState(false),
    [redeeming, setRedeeming] = useState(false),
    [error, setError] = useState("");
  const epoch = useRef(0);
  const refresh = useCallback(async () => {
    if (!active || !userId) return;
    const current = epoch.current;
    setLoading(true);
    try {
      const data = await request<AiAccessState>("/api/access");
      if (current === epoch.current) {
        setAccess(data);
        setError("");
      }
    } catch (cause) {
      if (current === epoch.current)
        setError(
          cause instanceof Error
            ? cause.message
            : "Account access could not be checked.",
        );
    } finally {
      if (current === epoch.current) setLoading(false);
    }
  }, [active, userId]);
  useEffect(() => {
    epoch.current += 1;
    setAccess(null);
    setError("");
    setRedeeming(false);
    void refresh();
    return () => {
      epoch.current += 1;
    };
  }, [refresh]);
  const redeem = useCallback(
    async (code: string) => {
      if (!userId || redeeming) return false;
      const current = epoch.current;
      setRedeeming(true);
      setError("");
      try {
        const data = await request<{ approved: boolean }>(
          "/api/access/redeem",
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ code: code.trim() }),
          },
        );
        if (!data.approved)
          throw new Error("This invitation did not grant access.");
        if (current === epoch.current) await refresh();
        return true;
      } catch (cause) {
        if (current === epoch.current)
          setError(
            cause instanceof Error
              ? cause.message
              : "This invitation could not be redeemed.",
          );
        return false;
      } finally {
        if (current === epoch.current) setRedeeming(false);
      }
    },
    [userId, redeeming, refresh],
  );
  const owned = Boolean(userId && access?.user?.id === userId);
  return {
    access: owned ? access : null,
    approved: owned && access?.approved === true,
    loading,
    redeeming,
    error: owned || !access ? error : "",
    refresh,
    redeem,
  };
}
