import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readFile, mkdtemp, writeFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { afterEach, describe, expect, it, vi } from "vitest";
import { RUNTIME_VERSION } from "../public/replay-runtime.mjs";
import { evaluateWorkload } from "../src/lib/verification/evaluate";
import { generateStressSuites } from "../src/lib/verification/suites";
import { policyFor } from "../src/lib/verification/policies";
import {
  minimizeFailureCore,
  runCampaignCore,
} from "../src/lib/verification/campaign-core";
import { createRegressionArtifact } from "../src/lib/verification/artifacts";
import {
  runtimeFor,
  supportsRuntime,
} from "../src/lib/verification/runtime-registry";

const archivedVersion = "nightshift-replay/2.0.0";
afterEach(() => vi.restoreAllMocks());

describe("Versioned proof replay", () => {
  it("keeps the original v2 kernel bytes immutable", async () => {
    const source = await readFile(
      new URL("../public/replay-runtime-v2.mjs", import.meta.url),
    );
    expect(createHash("sha256").update(source).digest("hex")).toBe(
      "d6c2af818f41b3119e95ddd671d32acc86cf920b4fe2255017b5f8215464abe6",
    );
    expect(runtimeFor(archivedVersion).assetPath).toBe(
      "/replay-runtime-v2.mjs",
    );
    expect(supportsRuntime(RUNTIME_VERSION)).toBe(true);
    expect(supportsRuntime("nightshift-replay/unknown")).toBe(false);
  });

  it("exports an archived failure with its original executable runtime", async () => {
    const suite = generateStressSuites("payments", 1842).find(
      (item) => item.family === "Customer identity",
    )!;
    const witness = await minimizeFailureCore(
      suite,
      policyFor("payments", "candidate"),
      policyFor("payments", "strengthened"),
      { runtimeVersion: archivedVersion },
    );
    expect(witness.runtimeVersion).toBe(archivedVersion);
    expect(witness.before.trace).toBeUndefined();
    const campaign = await runCampaignCore(
      "payments",
      1842,
      policyFor("payments", "strengthened"),
      { runtimeVersion: archivedVersion },
    );
    expect(campaign.cells.every((cell) => cell.result.passed)).toBe(true);
    const source = await readFile(
      new URL("../public/replay-runtime-v2.mjs", import.meta.url),
      "utf8",
    );
    const fetcher = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response(source));
    const artifact = await createRegressionArtifact(witness);
    expect(fetcher).toHaveBeenCalledWith("/replay-runtime-v2.mjs", {
      cache: "no-store",
    });
    const directory = await mkdtemp(join(tmpdir(), "nightshift-archive-"));
    try {
      const path = join(directory, artifact.filename);
      await writeFile(path, artifact.content);
      const output = execFileSync(
        process.execPath,
        ["--test", "--test-reporter=tap", path],
        { encoding: "utf8" },
      );
      expect(output).toContain("# pass 3");
      expect(output).toContain("# fail 0");
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it("does not silently run a newer execution configuration in an archived kernel", async () => {
    const suite = generateStressSuites("payments", 1842)[0];
    suite.execution = {
      version: 1,
      schedulerSeed: 12,
      arrivals: [],
      network: [],
      webhooks: [],
      maxEvents: 100,
    };
    await expect(
      evaluateWorkload(
        suite,
        policyFor("payments", "candidate"),
        archivedVersion,
      ),
    ).rejects.toThrow("requires a newer runtime");
    await expect(
      evaluateWorkload(suite, policyFor("payments", "candidate"), "unknown"),
    ).rejects.toMatchObject({ name: "UnsupportedRuntimeError" });
  });
});
