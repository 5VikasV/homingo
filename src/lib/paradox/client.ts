import type { ScenarioId } from "../types";
import { runParadoxCore } from "./engine";
import type { ParadoxOptions, ParadoxProgress, ParadoxReport } from "./types";

export function runParadox(
  scenario: ScenarioId,
  seed: number,
  options: ParadoxOptions = {},
): Promise<ParadoxReport> {
  if (
    typeof window === "undefined" ||
    typeof Worker === "undefined" ||
    options.signal?.aborted
  )
    return runParadoxCore(scenario, seed, options);
  return new Promise((resolve, reject) => {
    const worker = new Worker(
      new URL("../../workers/paradox.worker.ts", import.meta.url),
      { type: "module" },
    );
    let settled = false;
    const cleanup = () => {
      settled = true;
      clearTimeout(deadline);
      options.signal?.removeEventListener("abort", cancel);
      worker.terminate();
    };
    const cancel = () => {
      cleanup();
      reject(
        new DOMException("PARADOX investigation cancelled.", "AbortError"),
      );
    };
    const deadline = setTimeout(
      () => {
        cleanup();
        reject(
          new Error(
            "PARADOX reached its bounded execution time. Reduce the workload and run again.",
          ),
        );
      },
      Math.max(1000, Math.min(options.maxMs ?? 12000, 15000)) + 1000,
    );
    worker.onmessage = ({
      data,
    }: MessageEvent<
      | { type: "progress"; progress: ParadoxProgress }
      | { type: "result"; result: ParadoxReport }
      | { type: "error"; message: string }
    >) => {
      if (settled) return;
      if (data.type === "progress") {
        try {
          options.onProgress?.(data.progress);
        } catch (error) {
          cleanup();
          reject(error);
        }
      } else if (data.type === "result") {
        cleanup();
        resolve(data.result);
      } else {
        cleanup();
        reject(new Error(data.message));
      }
    };
    worker.onerror = (error) => {
      if (settled) return;
      cleanup();
      reject(
        new Error(
          error.message || "PARADOX could not complete this investigation.",
        ),
      );
    };
    options.signal?.addEventListener("abort", cancel, { once: true });
    worker.postMessage({ scenario, seed, maxMs: options.maxMs });
    if (options.signal?.aborted) cancel();
  });
}
