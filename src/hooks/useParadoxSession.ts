"use client";

import { useEffect, useRef, useState } from "react";
import type { ScenarioId } from "@/lib/types";
import type {
  ParadoxExecution,
  ParadoxProgress,
  ParadoxReport,
} from "@/lib/paradox/types";

interface SavedConfiguration {
  version: 1;
  scenario: ScenarioId;
  seed: number;
  configHash: string;
}
const validSeed = (value: number) =>
  Number.isInteger(value) && value >= 0 && value <= 0xffffffff;

export default function useParadoxSession(
  scenario: ScenarioId,
  suppliedSeed: number,
  active: boolean,
) {
  const scope = `${scenario}:${suppliedSeed}`;
  const [readyScope, setReadyScope] = useState<string | null>(null);
  const [seed, setSeed] = useState(String(suppliedSeed));
  const [report, setReport] = useState<ParadoxReport | null>(null);
  const [progress, setProgress] = useState<ParadoxProgress | null>(null);
  const [preview, setPreview] = useState<ParadoxExecution[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const abort = useRef<AbortController | null>(null);
  const epoch = useRef(0);
  const ready = readyScope === scope;
  const seedValue = Number(seed);
  const inputValid = /^\d+$/.test(seed) && validSeed(seedValue);

  useEffect(() => {
    if (!active || readyScope === scope) return;
    const operation = ++epoch.current;
    const controller = new AbortController();
    abort.current = controller;
    setSeed(String(suppliedSeed));
    setReport(null);
    setPreview([]);
    setProgress(null);
    setError("");
    setNotice("");
    async function restore() {
      try {
        const saved = JSON.parse(
          localStorage.getItem(`nightshift:paradox:v1:${scenario}`) ?? "null",
        ) as SavedConfiguration | null;
        if (!saved) return;
        if (
          saved.version !== 1 ||
          saved.scenario !== scenario ||
          !validSeed(saved.seed) ||
          typeof saved.configHash !== "string"
        )
          throw new Error(
            "The saved configuration could not be confirmed. Start a new investigation.",
          );
        setBusy(true);
        const { runParadox } = await import("@/lib/paradox");
        const checked = await runParadox(scenario, saved.seed, {
          signal: controller.signal,
          onProgress: (next) => {
            if (operation === epoch.current) setProgress(next);
          },
        });
        if (operation !== epoch.current) return;
        if (checked.configHash !== saved.configHash)
          throw new Error(
            "The saved configuration belongs to another model revision. Its reference remains saved; run a new investigation to use this revision.",
          );
        setReport(checked);
        setSeed(String(checked.seed));
        setNotice(
          "Saved seed replayed. Every displayed verdict was independently executed again.",
        );
      } catch (failure) {
        if (operation === epoch.current && !controller.signal.aborted)
          setNotice(
            failure instanceof Error
              ? failure.message
              : "The saved investigation could not be restored.",
          );
      } finally {
        if (operation === epoch.current) {
          setBusy(false);
          setProgress(null);
          setReadyScope(scope);
        }
      }
    }
    void restore();
    return () => {
      controller.abort();
      epoch.current += 1;
    };
  }, [scenario, suppliedSeed, active, scope, readyScope]);

  useEffect(() => {
    if (!active) {
      abort.current?.abort();
      epoch.current += 1;
      setBusy(false);
    }
  }, [active]);

  async function run() {
    if (!ready || !inputValid || busy || !active) return;
    abort.current?.abort();
    const controller = new AbortController();
    abort.current = controller;
    const operation = ++epoch.current;
    setBusy(true);
    setError("");
    setNotice("");
    setReport(null);
    setProgress(null);
    setPreview([]);
    try {
      const { runParadox } = await import("@/lib/paradox");
      const completed = await runParadox(scenario, seedValue, {
        signal: controller.signal,
        onProgress(next) {
          if (operation !== epoch.current) return;
          setProgress(next);
          if (next.execution)
            setPreview((previous) => [...previous, next.execution!].slice(-24));
        },
      });
      if (operation !== epoch.current) return;
      setReport(completed);
      setProgress(null);
      if (completed.status === "complete") {
        try {
          localStorage.setItem(
            `nightshift:paradox:v1:${scenario}`,
            JSON.stringify({
              version: 1,
              scenario,
              seed: completed.seed,
              configHash: completed.configHash,
            } satisfies SavedConfiguration),
          );
        } catch {
          setNotice(
            "Browser storage is unavailable. Download the Repair Passport to retain this investigation.",
          );
        }
      }
    } catch (failure) {
      if (operation === epoch.current && !controller.signal.aborted)
        setError(
          failure instanceof Error
            ? failure.message
            : "The investigation could not complete. Only executed paths are displayed.",
        );
    } finally {
      if (operation === epoch.current) setBusy(false);
    }
  }

  function cancel() {
    abort.current?.abort();
    epoch.current += 1;
    setBusy(false);
    setProgress(null);
    setNotice(
      "Investigation paused. The visible paths completed execution; unexecuted conditions remain unchecked.",
    );
  }

  return {
    seed,
    setSeed,
    report,
    progress,
    preview,
    busy,
    ready,
    inputValid,
    error,
    notice,
    run,
    cancel,
  };
}
