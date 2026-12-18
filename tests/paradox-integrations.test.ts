import { describe, it, expect, vi, afterEach, beforeAll } from "vitest";
import { mkdtemp, mkdir, readFile, writeFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { runParadoxCore } from "../src/lib/paradox/engine";
import {
  buildPassportFiles,
  passportTestCount,
  type PassportKernelSources,
} from "../src/lib/paradox/passport-build";
import { storedZip, crc32 } from "../src/lib/paradox/zip";
import {
  IsolationQuota,
  initialQuotaState,
  type IsolationQuotaState,
  type IsolationQuotaStore,
  type QuotaSnapshot,
} from "../src/server/paradox/quota";
import {
  isolationConfig,
  isolationReadiness,
  type IsolationConfig,
} from "../src/server/paradox/config";
import {
  runTrustedSandbox,
  type SandboxVM,
  type SandboxFactory,
} from "../src/server/paradox/sandbox-runner";
import { N8nIsolationQuotaStore, QUOTA_KEY } from "../src/server/paradox/store";
import { performIsolatedVerification } from "../src/server/paradox/service";
import { GET, POST } from "../src/app/api/paradox/sandbox/route";
import type { SandboxVerification } from "../src/lib/paradox/isolation-types";
import type { ParadoxReport } from "../src/lib/paradox/types";

vi.mock("../src/server/access", async (original) => ({
  ...(await original<typeof import("../src/server/access")>()),
  requireUser: async () => ({ id: "isolated-reviewer", name: "Reviewer" }),
}));

const initialDate = new Date("2026-12-05T12:00:00.000Z");
const key = (value: string) => value.repeat(64);
const config: IsolationConfig = {
  enabled: true,
  n8nOrigin: "https://nightshift-tests.app.n8n.cloud",
  apiKey: "test-server-key",
  tableId: "test-isolation-table",
  appOrigin: "https://nightshift.example",
  internalSecret: "test-internal-authorization-secret-32",
  oidc: false,
  token: "test-vercel-server-token",
  teamId: "team_test",
  projectId: "prj_test",
};
const receipt = (seed = 1842): SandboxVerification => ({
  provider: "Vercel Sandbox",
  status: "passed",
  scenario: "payments",
  seed,
  modelVersion: "nightshift-commerce/1.0.0",
  oracleVersion: "nightshift-observation-oracle/1.0.0",
  runtimeVersion: "nightshift-replay/3.0.0",
  configurationHash: key("a"),
  sourceHashes: {},
  completedAt: initialDate.toISOString(),
  sandboxId: "test-sandbox",
  exitCode: 0,
  complete: true,
  testsPassed: 93,
  testsFailed: 0,
  stdout: "Recorded test output",
  scope: "isolated-reference-execution",
});

class MemoryQuota implements IsolationQuotaStore {
  private revision = 0;
  state = initialQuotaState(initialDate);
  async read(): Promise<QuotaSnapshot> {
    return {
      state: structuredClone(this.state),
      revision: String(this.revision),
    };
  }
  async replace(previous: QuotaSnapshot, state: IsolationQuotaState) {
    if (previous.revision !== String(this.revision)) return false;
    this.state = structuredClone(state);
    this.revision++;
    return true;
  }
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("durable isolated execution allowance", () => {
  it("permits one concurrent reservation, two launches per UTC day and cost-free matching replay", async () => {
    const store = new MemoryQuota();
    const quota = new IsolationQuota(store, () => initialDate);
    const simultaneous = await Promise.allSettled([
      quota.reserve(key("a")),
      quota.reserve(key("b")),
    ]);
    expect(
      simultaneous.filter((item) => item.status === "fulfilled"),
    ).toHaveLength(1);
    expect(
      simultaneous.filter((item) => item.status === "rejected"),
    ).toHaveLength(1);
    const first = simultaneous.find((item) => item.status === "fulfilled")!;
    if (first.status !== "fulfilled" || first.value.reused)
      throw new Error("Expected a fresh reservation.");
    await quota.finish(first.value, { verification: receipt() });
    expect((await quota.reserve(first.value.key)).reused).toBe(true);
    expect(store.state.used).toBe(1);
    const second = await quota.reserve(key("c"));
    if (second.reused) throw new Error("Expected a second reservation.");
    await quota.finish(second, { verification: receipt(1843) });
    await expect(quota.reserve(key("d"))).rejects.toMatchObject({
      status: 429,
      code: "ISOLATION_DAILY_LIMIT",
    });
    expect(await quota.summary()).toEqual({ remaining: 0, active: false });
  });

  it("counts expired work and prevents a stale completion overwriting a replacement lease", async () => {
    let now = initialDate;
    const store = new MemoryQuota(),
      quota = new IsolationQuota(store, () => now);
    const first = await quota.reserve(key("a"));
    now = new Date(initialDate.getTime() + 181_000);
    const replacement = await quota.reserve(key("b"));
    if (first.reused || replacement.reused)
      throw new Error("Expected fresh reservations.");
    await expect(
      quota.finish(first, { verification: receipt() }),
    ).rejects.toMatchObject({ code: "ISOLATION_LEASE_CHANGED" });
    expect(store.state.used).toBe(2);
    await quota.finish(replacement, {
      error: "Provider execution unavailable.",
    });
    await expect(quota.reserve(key("b"))).rejects.toMatchObject({
      code: "ISOLATION_PREVIOUSLY_FAILED",
    });
    now = new Date("2026-12-06T00:00:00.001Z");
    expect((await quota.reserve(key("b"))).reused).toBe(false);
    expect(store.state.used).toBe(1);
  });

  it("uses a singleton payload compare-and-swap across independent store instances", async () => {
    let payload = JSON.stringify(initialQuotaState(initialDate));
    const fetcher = vi.fn(
      async (_url: string | URL | Request, init?: RequestInit) => {
        if (init?.method === "PATCH") {
          const change = JSON.parse(String(init.body));
          const expected = change.filter.filters.find(
            (condition: { columnName: string }) =>
              condition.columnName === "payload",
          ).value;
          if (payload === expected) payload = change.data.payload;
          return Response.json({ data: [] });
        }
        return Response.json({ data: [{ key: QUOTA_KEY, payload }] });
      },
    );
    const first = new IsolationQuota(
      new N8nIsolationQuotaStore(config, fetcher),
      () => initialDate,
    );
    const second = new IsolationQuota(
      new N8nIsolationQuotaStore(config, fetcher),
      () => initialDate,
    );
    const attempts = await Promise.allSettled([
      first.reserve(key("a")),
      second.reserve(key("b")),
    ]);
    expect(attempts.filter((item) => item.status === "fulfilled")).toHaveLength(
      1,
    );
    expect(JSON.parse(payload).used).toBe(1);
  });

  it("fails closed for duplicate singleton rows rather than resetting the allowance", async () => {
    const store = new N8nIsolationQuotaStore(config, async () =>
      Response.json({
        data: [
          { key: QUOTA_KEY, payload: "{}" },
          { key: QUOTA_KEY, payload: "{}" },
        ],
      }),
    );
    await expect(store.read()).rejects.toMatchObject({
      code: "ISOLATION_STORAGE_NOT_BOOTSTRAPPED",
    });
  });
});

describe("isolated API boundaries", () => {
  function configure() {
    for (const [name, value] of Object.entries({
      APP_URL: config.appOrigin,
      N8N_BASE_URL: config.n8nOrigin,
      N8N_API_KEY: config.apiKey,
      N8N_PARADOX_TABLE_ID: config.tableId,
      VERCEL_TOKEN: config.token!,
      VERCEL_TEAM_ID: config.teamId!,
      VERCEL_PROJECT_ID: config.projectId!,
      NIGHTSHIFT_PARADOX_SANDBOX_ENABLED: "true",
    }))
      vi.stubEnv(name, value);
  }
  it("reports configuration without claiming a provider execution", async () => {
    vi.stubEnv("N8N_PARADOX_TABLE_ID", "");
    const response = await GET();
    const data = await response.json();
    expect(data.ready).toBe(false);
    expect(data).not.toHaveProperty("verification");
    expect(JSON.stringify(data)).not.toContain(config.apiKey);
  });
  it("rejects foreign origins and arbitrary uploaded code before launching a provider", async () => {
    configure();
    const foreign = await POST(
      new Request("https://nightshift.example/api/paradox/sandbox", {
        method: "POST",
        headers: {
          origin: "https://elsewhere.example",
          "content-type": "application/json",
        },
        body: JSON.stringify({ scenario: "payments", seed: 1842 }),
      }),
    );
    expect(foreign.status).toBe(403);
    const uploaded = await POST(
      new Request("https://nightshift.example/api/paradox/sandbox", {
        method: "POST",
        headers: {
          origin: config.appOrigin,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          scenario: "payments",
          seed: 1842,
          source: "process.env",
        }),
      }),
    );
    expect(uploaded.status).toBe(400);
    const oversized = await POST(
      new Request("https://nightshift.example/api/paradox/sandbox", {
        method: "POST",
        headers: {
          origin: config.appOrigin,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          scenario: "payments",
          seed: 1842,
          source: "x".repeat(3000),
        }),
      }),
    );
    expect(oversized.status).toBe(413);
  });
  it("requires all explicit credential fields or a genuine OIDC token", () => {
    expect(isolationReadiness({ ...config, projectId: undefined }).ready).toBe(
      false,
    );
    expect(
      isolationReadiness({
        ...config,
        token: undefined,
        teamId: undefined,
        projectId: undefined,
        oidc: true,
      }).ready,
    ).toBe(true);
    expect(isolationConfig({ VERCEL: "1" }).oidc).toBe(false);
  });
});

describe("Repair Passport and provider execution", () => {
  let kernels: PassportKernelSources,
    report: ParadoxReport,
    bundle: Awaited<ReturnType<typeof buildPassportFiles>>;
  beforeAll(async () => {
    kernels = {
      checkout: await readFile("public/replay-runtime.mjs", "utf8"),
      commerce: await readFile("public/paradox-commerce.mjs", "utf8"),
      oracle: await readFile("public/paradox-oracle.mjs", "utf8"),
    };
    report = await runParadoxCore("payments", 1842, { maxMs: 15_000 });
    bundle = await buildPassportFiles(report, kernels);
  });

  it("exports actual traces, policy differences, withheld fixtures and independently executable tests", async () => {
    expect(bundle.files.has("patch.diff")).toBe(true);
    expect(
      [...bundle.files.keys()].some((name) => name.startsWith("traces/")),
    ).toBe(true);
    const manifest = JSON.parse(bundle.files.get("passport.json")!);
    expect(
      manifest.report.arena.find(
        (entry: { policyId: string }) => entry.policyId === "stronger",
      ).withheldTotal,
    ).toBeGreaterThan(0);
    const dir = await mkdtemp(join(tmpdir(), "nightshift-passport-"));
    try {
      for (const [name, content] of bundle.files) {
        await mkdir(join(dir, name, ".."), { recursive: true });
        await writeFile(join(dir, name), content);
      }
      const result = spawnSync(
        process.execPath,
        [
          "--test",
          "--test-isolation=none",
          "--test-reporter=tap",
          join(dir, "regression.test.mjs"),
        ],
        { encoding: "utf8", timeout: 20_000 },
      );
      expect(result.status, result.stdout + result.stderr).toBe(0);
      expect(result.stdout).toContain(`# pass ${passportTestCount(report)}`);
      expect(result.stdout).toContain("# fail 0");
      const fixture = JSON.parse(bundle.files.get("fixtures.json")!);
      fixture[0].suite.requests[0].amount += 1;
      await writeFile(join(dir, "fixtures.json"), JSON.stringify(fixture));
      const tampered = spawnSync(
        process.execPath,
        [
          "--test",
          "--test-isolation=none",
          "--test-reporter=tap",
          join(dir, "regression.test.mjs"),
        ],
        { encoding: "utf8", timeout: 20_000 },
      );
      expect(tampered.status).not.toBe(0);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("refuses altered verdicts and an unrelated isolated receipt", async () => {
    const changed = structuredClone(report);
    changed.executions[0].passed = !changed.executions[0].passed;
    await expect(buildPassportFiles(changed, kernels)).rejects.toThrow(
      /differs/,
    );
    await expect(
      buildPassportFiles(report, kernels, receipt(999)),
    ).rejects.toThrow(/another investigation/);
  });

  it("writes valid stored ZIP metadata, standard CRCs and rejects unsafe paths", () => {
    expect(crc32(new TextEncoder().encode("123456789"))).toBe(0xcbf43926);
    const bytes = storedZip(bundle.files),
      view = new DataView(bytes.buffer);
    expect(view.getUint32(0, true)).toBe(0x04034b50);
    expect(view.getUint32(bytes.length - 22, true)).toBe(0x06054b50);
    expect(view.getUint16(bytes.length - 12, true)).toBe(bundle.files.size);
    expect(() => storedZip(new Map([["../escape.mjs", "text"]]))).toThrow(
      /unsafe/,
    );
  });

  function vm(stdout: string, throwCommand = false) {
    return {
      name: "test-isolated-machine",
      writeFiles: vi.fn(
        async (_files: Parameters<SandboxVM["writeFiles"]>[0]) => undefined,
      ),
      runCommand: vi.fn(async () => {
        if (throwCommand) throw new Error("sensitive-provider-token");
        return {
          exitCode: 0,
          stdout: async () => stdout,
          stderr: async () => "",
        };
      }),
      stop: vi.fn(async () => undefined),
    } satisfies SandboxVM;
  }
  it("records success only after the complete actual test corpus and always stops the VM", async () => {
    const expected = passportTestCount(report),
      machine = vm(`# tests ${expected}\n# pass ${expected}\n# fail 0\n`);
    const factory = vi.fn(
      async (_options: Parameters<SandboxFactory>[0]) => machine,
    );
    const result = await runTrustedSandbox(
      report,
      bundle.files,
      bundle.sourceHashes,
      config,
      factory,
    );
    expect(result.status).toBe("passed");
    expect(result.testsPassed).toBe(expected);
    expect(factory.mock.calls[0][0]).toMatchObject({
      persistent: false,
      networkPolicy: "deny-all",
      resources: { vcpus: 1 },
      timeout: 60_000,
    });
    expect(factory.mock.calls[0][0]).not.toHaveProperty("env");
    expect(machine.writeFiles.mock.calls[0][0]).toHaveLength(5);
    expect(machine.stop).toHaveBeenCalledOnce();
  });
  it("does not accept a green exit code with missing test outcomes or leak provider errors", async () => {
    const incomplete = vm("# tests 1\n# pass 1\n# fail 0\n");
    const result = await runTrustedSandbox(
      report,
      bundle.files,
      bundle.sourceHashes,
      config,
      async () => incomplete,
    );
    expect(result.status).toBe("failed");
    expect(result.complete).toBe(false);
    expect(result.testsFailed).toBe(0);
    expect(incomplete.stop).toHaveBeenCalledOnce();
    const failed = vm("", true);
    await expect(
      runTrustedSandbox(
        report,
        bundle.files,
        bundle.sourceHashes,
        config,
        async () => failed,
      ),
    ).rejects.toMatchObject({ code: "SANDBOX_EXECUTION_UNAVAILABLE" });
    expect(failed.stop).toHaveBeenCalledOnce();
  });

  it("rejects a truncated retained passing receipt without launching a replacement provider run", async () => {
    const store = new MemoryQuota();
    const execute = vi.fn(async () => ({
      ...receipt(report.seed),
      modelVersion: report.modelVersion,
      oracleVersion: report.oracleVersion,
      runtimeVersion: report.runtimeVersion,
      configurationHash: report.configHash,
      sourceHashes: bundle.sourceHashes,
      testsPassed: passportTestCount(report),
    }));
    const dependencies = {
      quota: new IsolationQuota(store, () => initialDate),
      report: async () => report,
      kernels: async () => kernels,
      execute,
    };
    expect(
      (
        await performIsolatedVerification(
          "payments",
          report.seed,
          config,
          dependencies,
        )
      ).reused,
    ).toBe(false);
    store.state.results[0].verification!.testsPassed = 1;
    await expect(
      performIsolatedVerification(
        "payments",
        report.seed,
        config,
        dependencies,
      ),
    ).rejects.toMatchObject({ code: "ISOLATION_RECEIPT_MISMATCH" });
    expect(execute).toHaveBeenCalledOnce();
  });
});
