import { afterEach, describe, expect, it, vi } from "vitest";
import { readFile, mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  createRegressionArtifact,
  createReportArtifact,
  evaluateWorkload,
  generateStressSuites,
  makeOrdinarySuite,
  minimizeFailure,
  policyFor,
  policySource,
  runCampaign,
} from "../src/lib/verification";
import type { ScenarioId } from "../src/lib/types";

afterEach(() => vi.restoreAllMocks());

describe("a repair must survive the inputs its first checks missed", () => {
  for (const scenario of ["payments", "cache"] as const) {
    for (const seed of [0, 42, 1842, 0xffffffff]) {
      it(`${scenario}/${seed}: stable keys pass ordinary traffic but adversarial identities expose them`, async () => {
        const ordinary = makeOrdinarySuite(scenario, seed);
        const baseline = await evaluateWorkload(
          ordinary,
          policyFor(scenario, "broken"),
        );
        const candidate = await evaluateWorkload(
          ordinary,
          policyFor(scenario, "candidate"),
        );
        const strengthened = await evaluateWorkload(
          ordinary,
          policyFor(scenario, "strengthened"),
        );
        expect(ordinary.requests).toHaveLength(24);
        expect(baseline.passed).toBe(false);
        expect(candidate.passed).toBe(true);
        expect(strengthened.passed).toBe(true);
        expect(candidate.successRate).toBe(100);
        const suites = generateStressSuites(scenario, seed);
        expect(suites).toHaveLength(32);
        expect(new Set(suites.map((suite) => suite.family)).size).toBe(4);
        const results = await Promise.all(
          suites.map((suite) =>
            evaluateWorkload(suite, policyFor(scenario, "candidate")),
          ),
        );
        const failing = results
          .map((result, index) => ({ result, suite: suites[index] }))
          .filter(({ result }) => !result.passed);
        expect(failing.length).toBeGreaterThan(0);
        expect(
          failing.every(({ suite }) => suite.family === "Customer identity"),
        ).toBe(true);
        const final = await Promise.all(
          suites.map((suite) =>
            evaluateWorkload(suite, policyFor(scenario, "strengthened")),
          ),
        );
        expect(final.every((result) => result.passed)).toBe(true);
      });
    }

    it(`${scenario}: the hidden failure reduces to two requests and the repair passes exactly those requests`, async () => {
      const suite = generateStressSuites(scenario, 1842).find(
        (item) => item.family === "Customer identity",
      )!;
      const beforeSnapshot = JSON.stringify(suite);
      const witness = await minimizeFailure(
        suite,
        policyFor(scenario, "candidate"),
        policyFor(scenario, "strengthened"),
      );
      expect(witness.originalCount).toBe(6);
      expect(witness.reducedCount).toBe(2);
      expect(witness.minimal).toBe(true);
      expect(witness.evaluations).toBeLessThanOrEqual(64);
      expect(
        witness.before.checks.find((check) => check.id === witness.invariantId)
          ?.passed,
      ).toBe(false);
      expect(witness.after.passed).toBe(true);
      expect(witness.suite.initial).toEqual(suite.initial);
      expect(witness.suite.faults).toEqual(suite.faults);
      expect(JSON.stringify(suite)).toBe(beforeSnapshot);
      for (const request of witness.suite.requests) {
        const remaining = {
          ...witness.suite,
          requests: witness.suite.requests.filter(
            (item) => item.id !== request.id,
          ),
        };
        const result = await evaluateWorkload(remaining, witness.policy);
        expect(
          result.checks.find((check) => check.id === witness.invariantId)
            ?.passed,
        ).toBe(true);
      }
    });

    it(`${scenario}: source fingerprints describe the actual policy, not its label`, async () => {
      const policy = policyFor(scenario, "broken");
      const renamed = {
        ...policy,
        id: "strengthened" as const,
        label: "This label cannot make a broken policy pass",
      };
      const suite = makeOrdinarySuite(scenario, 42);
      const result = await evaluateWorkload(suite, renamed);
      expect(result.passed).toBe(false);
      expect(result.sourceHash).toBe(
        createHash("sha256").update(policySource(policy)).digest("hex"),
      );
      expect(result.sourceHash).toBe(
        (await evaluateWorkload(suite, policy)).sourceHash,
      );
    });
  }

  it("retains all members of a concurrent group while reducing other requests", async () => {
    const suite = generateStressSuites("payments", 42).find(
      (item) =>
        item.family === "Parallel requests" &&
        item.conditions.includes("2 lost replies"),
    )!;
    const witness = await minimizeFailure(
      suite,
      policyFor("payments", "broken"),
      policyFor("payments", "strengthened"),
    );
    const retainedGroups = new Set(
      witness.suite.requests
        .map((item) => item.concurrentGroup)
        .filter(Boolean),
    );
    expect(retainedGroups.size).toBeGreaterThan(0);
    for (const group of retainedGroups) {
      expect(
        witness.suite.requests.filter((item) => item.concurrentGroup === group),
      ).toEqual(
        suite.requests.filter((item) => item.concurrentGroup === group),
      );
    }
    expect(witness.after.passed).toBe(true);
  });

  it("preserves warm entries and authoritative catalog while reducing cache requests", async () => {
    const suite = generateStressSuites("cache", 42).find(
      (item) => item.family === "Warm cache & order",
    )!;
    const snapshot = JSON.stringify(suite.initial);
    const witness = await minimizeFailure(
      suite,
      policyFor("cache", "broken"),
      policyFor("cache", "strengthened"),
    );
    expect(witness.suite.initial.warmCache).toHaveLength(
      suite.initial.warmCache.length,
    );
    expect(JSON.stringify(witness.suite.initial)).toBe(snapshot);
    expect(witness.reducedCount).toBe(1);
    expect(witness.after.passed).toBe(true);
    expect(JSON.stringify(suite.initial)).toBe(snapshot);
  });

  it("accepts a genuine cache-bypass mitigation and a safe v1 structured key", async () => {
    const suites = generateStressSuites("cache", 91);
    for (const policy of [
      policyFor("cache", "uncached"),
      { ...policyFor("cache", "strengthened"), namespace: "v1" },
    ]) {
      const results = await Promise.all(
        suites.map((suite) => evaluateWorkload(suite, policy)),
      );
      expect(results.every((result) => result.passed)).toBe(true);
    }
  });

  it("changes actual fault conditions and cache population, not only random identifiers", () => {
    const payments = generateStressSuites("payments", 42);
    expect(
      new Set(
        payments.flatMap((suite) =>
          Object.values(suite.faults).map((fault) => fault.lostAcks),
        ),
      ).size,
    ).toBeGreaterThan(2);
    expect(
      new Set(
        payments
          .filter((suite) => suite.family === "Parallel requests")
          .map(
            (suite) =>
              suite.requests.filter((item) => item.concurrentGroup).length,
          ),
      ).size,
    ).toBe(3);
    const caches = generateStressSuites("cache", 42);
    expect(
      new Set(
        caches
          .filter((suite) => suite.family === "Warm cache & order")
          .map((suite) => suite.initial.warmCache.length),
      ).size,
    ).toBe(4);
    expect(
      caches.some((suite) =>
        suite.requests.some((item) => item.currency === "INR"),
      ),
    ).toBe(true);
  });

  it("records each completed cell and exposes real cancellation instead of claiming all passed", async () => {
    const controller = new AbortController();
    const progress: string[] = [];
    const result = await runCampaign(
      "payments",
      42,
      policyFor("payments", "candidate"),
      {
        signal: controller.signal,
        onProgress(cell, count) {
          progress.push(cell.id);
          if (count === 3) controller.abort();
        },
      },
    );
    expect(result.status).toBe("cancelled");
    expect(result.completed).toBe(3);
    expect(result.total).toBe(32);
    expect(result.cells.map((cell) => cell.id)).toEqual(progress);
    expect(result.cells.every((cell) => !("evidence" in cell.result))).toBe(
      true,
    );
  });

  it("reports time-budget exhaustion with unchecked cells and bounds reduction evaluations", async () => {
    const campaign = await runCampaign(
      "cache",
      42,
      policyFor("cache", "candidate"),
      { maxMs: 0 },
    );
    expect(campaign.status).toBe("budget-exceeded");
    expect(campaign.completed).toBe(0);
    const suite = generateStressSuites("cache", 42)[0];
    const witness = await minimizeFailure(
      suite,
      policyFor("cache", "candidate"),
      policyFor("cache", "strengthened"),
      { maxEvaluations: 2 },
    );
    expect(witness.evaluations).toBe(2);
    expect(witness.minimal).toBe(false);
    expect(witness.before.passed).toBe(false);
  });

  it("rejects reducing a passing workload and respects an already-aborted operation", async () => {
    const suite = makeOrdinarySuite("payments", 42);
    await expect(
      minimizeFailure(
        suite,
        policyFor("payments", "candidate"),
        policyFor("payments", "strengthened"),
      ),
    ).rejects.toThrow("no failed invariant");
    const controller = new AbortController();
    controller.abort();
    await expect(
      minimizeFailure(
        suite,
        policyFor("payments", "candidate"),
        policyFor("payments", "strengthened"),
        { signal: controller.signal },
      ),
    ).rejects.toMatchObject({ name: "AbortError" });
  });

  it("refuses to export a stale policy fingerprint as a current regression check", async () => {
    const suite = generateStressSuites("payments", 42).find(
      (item) => item.family === "Customer identity",
    )!;
    const witness = await minimizeFailure(
      suite,
      policyFor("payments", "candidate"),
      policyFor("payments", "strengthened"),
    );
    const stale = {
      ...witness,
      before: { ...witness.before, sourceHash: "0".repeat(64) },
    };
    await expect(createRegressionArtifact(stale)).rejects.toThrow(
      "another source version",
    );
  });

  for (const scenario of ["payments", "cache"] satisfies ScenarioId[]) {
    it(`${scenario}: downloaded regression runs independently under Node with the same kernel`, async () => {
      const suite = generateStressSuites(scenario, 1842).find(
        (item) => item.family === "Customer identity",
      )!;
      const witness = await minimizeFailure(
        suite,
        policyFor(scenario, "candidate"),
        policyFor(scenario, "strengthened"),
      );
      const source = await readFile(
        new URL("../public/replay-runtime.mjs", import.meta.url),
        "utf8",
      );
      vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(source));
      const artifact = await createRegressionArtifact(witness);
      const directory = await mkdtemp(join(tmpdir(), "nightshift-regression-"));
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
      const receipt = createReportArtifact(witness);
      expect(receipt.content).toContain(witness.before.sourceHash);
      expect(receipt.content).toContain("6 requests reduced to 2");
      const malicious = {
        ...witness,
        invariantLabel: "<script>alert(1)</script>",
      };
      expect(createReportArtifact(malicious).content).not.toContain(
        "<script>alert(1)</script>",
      );
    });
  }
});
