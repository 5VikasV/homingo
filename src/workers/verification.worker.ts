/// <reference lib="webworker" />
import {
  runCampaignCore,
  minimizeFailureCore,
} from "../lib/verification/campaign-core";
import { runDiscoveryCore } from "../lib/verification/discovery";

let controller: AbortController | null = null;
self.onmessage = async ({ data }: MessageEvent) => {
  if (data.type === "cancel") {
    controller?.abort();
    return;
  }
  controller = new AbortController();
  try {
    const result =
      data.type === "campaign"
        ? await runCampaignCore(data.scenario, data.seed, data.policy, {
            signal: controller.signal,
            maxMs: data.maxMs,
            runtimeVersion: data.runtimeVersion,
            onProgress: (cell, completed, total) =>
              self.postMessage({ type: "progress", cell, completed, total }),
          })
        : data.type === "discover"
          ? await runDiscoveryCore(data.scenario, data.seed, data.policy, {
              signal: controller.signal,
              maxMs: data.maxMs,
              branchCount: data.branchCount,
              onProgress: (cell, completed, total) =>
                self.postMessage({ type: "progress", cell, completed, total }),
            })
          : await minimizeFailureCore(
              data.suite,
              data.policy,
              data.repairPolicy,
              {
                signal: controller.signal,
                maxEvaluations: data.maxEvaluations,
                runtimeVersion: data.runtimeVersion,
              },
            );
    self.postMessage({ type: "result", result });
  } catch (error) {
    self.postMessage({
      type: "error",
      message:
        error instanceof Error
          ? error.message
          : "Verification could not finish.",
      name: error instanceof Error ? error.name : "Error",
    });
  }
};
