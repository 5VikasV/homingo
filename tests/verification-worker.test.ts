import { afterEach, describe, expect, it, vi } from "vitest";
import {
  evaluateWorkload,
  generateStressSuites,
  policyFor,
  runCampaign,
} from "../src/lib/verification";
import { summarizeResult } from "../src/lib/verification/campaign-core";

class SilentWorker {
  static latest: SilentWorker;
  onmessage: ((event: MessageEvent) => void) | null = null;
  onerror: ((event: ErrorEvent) => void) | null = null;
  terminated = false;
  constructor() {
    SilentWorker.latest = this;
  }
  postMessage() {
    /* Simulates a worker script that has not completed startup. */
  }
  terminate() {
    this.terminated = true;
  }
}

afterEach(() => vi.unstubAllGlobals());
function browserWorker() {
  vi.stubGlobal("window", {});
  vi.stubGlobal("Worker", SilentWorker);
}

describe("bounded worker startup and cancellation", () => {
  it("terminates a stalled worker and preserves an incomplete map", async () => {
    browserWorker();
    const result = await runCampaign(
      "payments",
      42,
      policyFor("payments", "candidate"),
      { maxMs: 1 },
    );
    expect(result.status).toBe("budget-exceeded");
    expect(result.completed).toBe(0);
    expect(result.total).toBe(32);
    expect(result.sourceHash).toMatch(/^[a-f0-9]{64}$/);
    expect(SilentWorker.latest.terminated).toBe(true);
  });

  it("cancels before startup without waiting for a worker acknowledgement", async () => {
    browserWorker();
    const controller = new AbortController();
    const pending = runCampaign("cache", 42, policyFor("cache", "candidate"), {
      signal: controller.signal,
    });
    controller.abort();
    const result = await pending;
    expect(result.status).toBe("cancelled");
    expect(result.completed).toBe(0);
    expect(SilentWorker.latest.terminated).toBe(true);
  });

  it("retains completed cells on cancellation and ignores late worker messages", async () => {
    const suite = generateStressSuites("payments", 42)[0];
    const result = await evaluateWorkload(
      suite,
      policyFor("payments", "candidate"),
    );
    const cell = {
      id: suite.id,
      row: 0,
      column: 0,
      family: suite.family,
      label: suite.label,
      suite,
      result: summarizeResult(result),
    };
    browserWorker();
    const progress = vi.fn();
    const controller = new AbortController();
    const pending = runCampaign(
      "payments",
      42,
      policyFor("payments", "candidate"),
      { signal: controller.signal, onProgress: progress },
    );
    const worker = SilentWorker.latest;
    worker.onmessage?.({
      data: { type: "progress", cell, completed: 1, total: 32 },
    } as MessageEvent);
    controller.abort();
    worker.onmessage?.({
      data: { type: "progress", cell, completed: 2, total: 32 },
    } as MessageEvent);
    const campaign = await pending;
    expect(campaign.status).toBe("cancelled");
    expect(campaign.completed).toBe(1);
    expect(campaign.cells).toEqual([cell]);
    expect(progress).toHaveBeenCalledTimes(1);
    expect(worker.terminated).toBe(true);
  });
});
