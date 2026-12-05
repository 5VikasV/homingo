/// <reference lib="webworker" />
import { runParadoxCore } from "../lib/paradox/engine";
self.onmessage = async ({ data }: MessageEvent) => {
  try {
    const result = await runParadoxCore(data.scenario, data.seed, {
      maxMs: data.maxMs,
      onProgress: (progress) =>
        self.postMessage({ type: "progress", progress }),
    });
    self.postMessage({ type: "result", result });
  } catch (error) {
    self.postMessage({
      type: "error",
      message:
        error instanceof Error
          ? error.message
          : "PARADOX could not complete this investigation.",
    });
  }
};
