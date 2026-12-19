import { createHash, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { Sandbox } from "@vercel/sandbox";
import { validateSource } from "@/lib/ai-repair/source";
import { checkExecution } from "@/lib/ai-repair/oracle";
import { isContractId } from "@/lib/ai-repair/contracts";
import { canonicalJson } from "@/lib/ai-repair/canonical";
import type {
  ContractId,
  ExecuteSourceInput,
  RawFixtureExecution,
  RepairFixture,
  SourceExecution,
  SourceRunner,
  TrustedRunnerResult,
} from "@/lib/ai-repair/types";

export const SOURCE_RUNTIME_VERSION = "nightshift-source-execution/2.0.0";
export const LEGACY_SOURCE_RUNTIME_VERSION =
  "nightshift-source-execution/1.0.0";
export const supportedSourceRuntime = (version: string) =>
  [SOURCE_RUNTIME_VERSION, LEGACY_SOURCE_RUNTIME_VERSION].includes(version);
const digest = (value: string | Buffer) =>
  createHash("sha256").update(value).digest("hex");
export const sourceHash = (source: string) => digest(source);
export const fixtureHash = (fixtures: RepairFixture[]) =>
  digest(canonicalJson(fixtures));
export { validateSource };
export async function portableRuntimeFiles(
  version = SOURCE_RUNTIME_VERSION,
): Promise<Map<string, string>> {
  if (!supportedSourceRuntime(version))
    throw new Error("Unsupported source execution runtime.");
  const legacy = version === LEGACY_SOURCE_RUNTIME_VERSION;
  // Keep every resource read statically bounded. A computed path in a loop
  // makes production tracing include unrelated workspace/private files.
  const [runner, oracle, ses, acorn, sesLicense, acornLicense] =
    await Promise.all([
      legacy
        ? readFile(
            resolve(process.cwd(), "public/ai-repair-runner-v1.mjs"),
            "utf8",
          )
        : readFile(
            resolve(process.cwd(), "public/ai-repair-runner-v2.mjs"),
            "utf8",
          ),
      legacy
        ? readFile(
            resolve(process.cwd(), "public/ai-repair-oracle-v1.mjs"),
            "utf8",
          )
        : readFile(
            resolve(process.cwd(), "public/ai-repair-oracle-v2.mjs"),
            "utf8",
          ),
      readFile(resolve(process.cwd(), "node_modules/ses/dist/ses.cjs"), "utf8"),
      readFile(
        resolve(process.cwd(), "node_modules/acorn/dist/acorn.mjs"),
        "utf8",
      ),
      readFile(resolve(process.cwd(), "node_modules/ses/LICENSE"), "utf8"),
      readFile(resolve(process.cwd(), "node_modules/acorn/LICENSE"), "utf8"),
    ]);
  return new Map([
    ["runner.mjs", runner],
    ["oracle.mjs", oracle],
    ["ses.cjs", ses],
    ["acorn.mjs", acorn],
    ["LICENSE-SES.txt", sesLicense],
    ["LICENSE-ACORN.txt", acornLicense],
  ]);
}
export function validateFixtures(
  contractId: ContractId,
  fixtures: RepairFixture[],
) {
  if (!isContractId(contractId)) throw new Error("Unknown repair contract.");
  if (!Array.isArray(fixtures) || fixtures.length < 1 || fixtures.length > 24)
    throw new Error("Execute 1–24 fixtures per bounded operation.");
  const text = (value: unknown): value is string =>
    typeof value === "string" && value.length > 0 && value.length <= 160;
  const positive = (value: unknown): value is number =>
    Number.isSafeInteger(value) &&
    Number(value) > 0 &&
    Number(value) <= 1_000_000_000;
  const object = (value: unknown): value is Record<string, unknown> =>
    !!value && typeof value === "object" && !Array.isArray(value);
  const ids = new Set<string>();
  for (const fixture of fixtures) {
    if (!fixture || !text(fixture.id) || ids.has(fixture.id))
      throw new Error("Fixture identifiers must be unique and bounded.");
    ids.add(fixture.id);
    if (!Object.hasOwn(fixture, "input"))
      throw new Error("Every fixture needs a JSON input.");
    const bytes = Buffer.byteLength(JSON.stringify(fixture));
    if (bytes > 32768) throw new Error("A fixture exceeds its 32 KiB bound.");
    if (contractId === "custom-json") {
      if (!Object.hasOwn(fixture, "expected") && !fixture.relation)
        throw new Error(
          "Custom fixtures require a declared expected JSON result or relationship.",
        );
      continue;
    }
    const input = fixture.input;
    if (
      !object(input) ||
      !Array.isArray(input.events) ||
      !input.events.length ||
      input.events.length > 40 ||
      !input.events.every(object)
    )
      throw new Error("Built-in fixtures require 1–40 JSON object events.");
    const events = input.events as Record<string, unknown>[],
      initial = object(input.initial) ? input.initial : {};
    if (!events.every((event) => text(event.id)))
      throw new Error("Every event needs a bounded identifier.");
    if (contractId === "payments" || contractId === "accounting") {
      const identity = new Map<string, string>();
      for (const event of events) {
        const field = contractId === "payments" ? "orderId" : "invoiceId";
        if (
          !text(event.tenant) ||
          !text(event[field]) ||
          !text(event.currency) ||
          !positive(event.amount)
        )
          throw new Error(
            "Financial events need tenant, operation identity, currency and positive integer amount.",
          );
        if (event.loseAck !== undefined && typeof event.loseAck !== "boolean")
          throw new Error("Acknowledgement loss must be boolean.");
        const key = JSON.stringify([event.tenant, event[field]]),
          value = JSON.stringify([event.currency, event.amount]);
        if (identity.has(key) && identity.get(key) !== value)
          throw new Error(
            "Repeated financial identities must retain their authoritative amount and currency.",
          );
        identity.set(key, value);
      }
    } else if (contractId === "cache") {
      const catalog = initial.catalog;
      if (
        !Array.isArray(catalog) ||
        !catalog.length ||
        catalog.length > 120 ||
        !catalog.every(object)
      )
        throw new Error("Cache fixtures need an authoritative catalog.");
      const keys = new Set<string>();
      for (const row of catalog as Record<string, unknown>[]) {
        if (
          !text(row.tenant) ||
          !text(row.currency) ||
          !text(row.productId) ||
          !Number.isSafeInteger(row.version) ||
          Number(row.version) < 0 ||
          !positive(row.amount)
        )
          throw new Error(
            "Catalog rows need scoped identity, version and positive integer price.",
          );
        const key = JSON.stringify([
          row.tenant,
          row.currency,
          row.productId,
          row.version,
        ]);
        if (keys.has(key))
          throw new Error("Catalog identities must be unique.");
        keys.add(key);
      }
      if (
        !events.every((event) =>
          keys.has(
            JSON.stringify([
              event.tenant,
              event.currency,
              event.productId,
              event.version,
            ]),
          ),
        )
      )
        throw new Error(
          "Every cache request must have an authoritative scoped catalog row.",
        );
    } else if (contractId === "webhooks") {
      if (
        !events.every(
          (event) =>
            text(event.orderId) &&
            Number.isSafeInteger(event.sequence) &&
            Number(event.sequence) >= 0 &&
            Number(event.sequence) <= 1_000_000 &&
            text(event.status),
        )
      )
        throw new Error(
          "Webhook events need order identity, non-negative sequence and status.",
        );
    } else if (contractId === "inventory") {
      if (
        !Number.isSafeInteger(initial.stock) ||
        Number(initial.stock) < 0 ||
        Number(initial.stock) > 1_000_000_000 ||
        !events.every((event) => positive(event.quantity))
      )
        throw new Error(
          "Inventory fixtures need non-negative initial stock and positive integer quantities.",
        );
      if (new Set(events.map((event) => event.id)).size !== events.length)
        throw new Error(
          "Inventory request identifiers must be unique within the reservation fixture.",
        );
    } else if (contractId === "refunds") {
      if (
        !positive(initial.captured) ||
        !events.every((event) => text(event.refundId) && positive(event.amount))
      )
        throw new Error(
          "Refund fixtures need captured funds, refund identities and positive integer amounts.",
        );
      const amounts = new Map<string, unknown>();
      for (const event of events) {
        const id = String(event.refundId);
        if (amounts.has(id) && amounts.get(id) !== event.amount)
          throw new Error(
            "A repeated logical refund must keep its authoritative amount.",
          );
        amounts.set(id, event.amount);
      }
    }
  }
}
function rawResults(
  value: unknown,
  fixtures: RepairFixture[],
): RawFixtureExecution[] {
  if (!Array.isArray(value) || value.length !== fixtures.length)
    throw new Error(
      "The isolated runner did not complete its exact fixture corpus.",
    );
  return value.map((entry, index) => {
    const result = entry as RawFixtureExecution;
    if (
      !result ||
      result.fixtureId !== fixtures[index].id ||
      !Array.isArray(result.outputs) ||
      !Array.isArray(result.trace) ||
      result.trace.length > 160 ||
      !result.observations ||
      typeof result.observations !== "object" ||
      !Number.isFinite(result.durationMs)
    )
      throw new Error("The isolated execution returned malformed evidence.");
    return result;
  });
}
export interface SourceSession {
  sandboxId: string;
  runner: SourceRunner;
  stop(): Promise<void>;
}
function sandboxIdentity() {
  const {
    VERCEL_TOKEN: token,
    VERCEL_TEAM_ID: teamId,
    VERCEL_PROJECT_ID: projectId,
  } = process.env;
  return token && teamId && projectId ? { token, teamId, projectId } : {};
}
/** One VM per investigation; attach by its server-retained ID across workflow callbacks. */
export async function createSourceSession(
  options: { sandboxId?: string; runId?: string; signal?: AbortSignal } = {},
): Promise<SourceSession> {
  if (
    options.sandboxId &&
    !/^nightshift-ai-[a-zA-Z0-9_-]{1,100}$/.test(options.sandboxId)
  )
    throw new Error("Invalid isolated execution identity.");
  const sandbox = options.sandboxId
    ? await Sandbox.get({ name: options.sandboxId, ...sandboxIdentity() })
    : await Sandbox.create({
        ...sandboxIdentity(),
        name: `nightshift-ai-${options.runId?.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 70) || randomUUID()}`,
        image: "vercel/sandbox/node:26",
        persistent: false,
        resources: { vcpus: 1 },
        networkPolicy: "deny-all",
        timeout: 480_000,
        signal: options.signal,
      });
  try {
    const runtime = await portableRuntimeFiles();
    await sandbox.writeFiles(
      [...runtime]
        .filter(([name]) => name !== "oracle.mjs")
        .map(([path, content]) => ({ path, content: Buffer.from(content) })),
      { signal: options.signal },
    );
  } catch (error) {
    // Installation failure makes either a new or attached execution unusable.
    // Stop directly: the caller may not have received or persisted its identity.
    await sandbox.stop().catch(() => undefined);
    throw error;
  }
  const runner: SourceRunner = async (input) => {
    const suffix = randomUUID().replaceAll("-", ""),
      sourceFile = `candidate-${suffix}.mjs`,
      configFile = `execution-${suffix}.json`,
      outputFile = `result-${suffix}.json`;
    const signal = input.signal
      ? AbortSignal.any([input.signal, AbortSignal.timeout(input.timeoutMs)])
      : AbortSignal.timeout(input.timeoutMs);
    await sandbox.writeFiles(
      [
        { path: sourceFile, content: Buffer.from(input.source) },
        {
          path: configFile,
          content: Buffer.from(
            JSON.stringify({
              sourceFile,
              sourceHash: input.sourceHash,
              contractId: input.contractId,
              fixtures: input.fixtures,
              fixtureTimeoutMs: input.fixtureTimeoutMs,
              outputFile,
            }),
          ),
        },
      ],
      { signal },
    );
    const installed = await sandbox.readFileToBuffer({ path: sourceFile });
    if (!installed || digest(installed) !== input.sourceHash)
      throw new Error(
        "Installed candidate bytes do not match their source hash.",
      );
    const command = await sandbox.runCommand(
      "node",
      ["runner.mjs", configFile],
      { signal, timeoutMs: input.timeoutMs },
    );
    const resultFile = await sandbox.readFileToBuffer({ path: outputFile });
    const output = resultFile?.toString("utf8") ?? "";
    if (command.exitCode !== 0 || output.length > 2_000_000)
      throw new Error(
        "Isolated source execution did not return a complete bounded result.",
      );
    let payload: {
      installedSourceHash: string;
      results: RawFixtureExecution[];
      completed: boolean;
    };
    try {
      payload = JSON.parse(output);
    } catch {
      throw new Error(
        "The isolated runner returned malformed execution evidence.",
      );
    }
    return {
      ...payload,
      exitCode: command.exitCode,
      provider: "Vercel Sandbox",
      sandboxId: sandbox.name,
    };
  };
  return {
    sandboxId: sandbox.name,
    runner,
    stop: async () => {
      await sandbox.stop().catch(() => undefined);
    },
  };
}
export const createSandboxRunner = createSourceSession;
export async function executeSource(
  input: ExecuteSourceInput,
): Promise<SourceExecution> {
  validateSource(input.source);
  validateFixtures(input.contractId, input.fixtures);
  if (input.signal?.aborted)
    throw new DOMException("Source execution cancelled.", "AbortError");
  const startedAt = new Date().toISOString(),
    began = performance.now(),
    hash = sourceHash(input.source),
    corpusHash = fixtureHash(input.fixtures),
    runtime = await portableRuntimeFiles();
  const runnerHash = digest(
      JSON.stringify(
        [...runtime].map(([name, content]) => [name, digest(content)]),
      ),
    ),
    timeoutMs = Math.max(1000, Math.min(input.timeoutMs ?? 45_000, 60_000)),
    fixtureTimeoutMs = Math.max(
      100,
      Math.min(input.fixtureTimeoutMs ?? 1500, 2500),
    );
  let ownSession: SourceSession | undefined;
  let raw: TrustedRunnerResult;
  try {
    if (!input.runner)
      ownSession = await createSourceSession({ signal: input.signal });
    raw = await (input.runner ?? ownSession!.runner)({
      source: input.source,
      sourceHash: hash,
      contractId: input.contractId,
      fixtures: input.fixtures,
      timeoutMs,
      fixtureTimeoutMs,
      signal: input.signal,
    });
  } finally {
    if (ownSession) await ownSession.stop();
  }
  if (input.signal?.aborted)
    throw new DOMException("Source execution cancelled.", "AbortError");
  if (raw.installedSourceHash !== hash || raw.exitCode !== 0 || !raw.completed)
    throw new Error(
      "Isolated evidence does not establish complete execution of this candidate source.",
    );
  const records = rawResults(raw.results, input.fixtures),
    results = records.map((result, index) =>
      checkExecution(input.contractId, input.fixtures[index], result, records),
    );
  return {
    sourceHash: hash,
    installedSourceHash: raw.installedSourceHash,
    fixtureHash: corpusHash,
    executionProvider: raw.provider,
    results,
    passed: results.every((result) => result.passed),
    durationMs: Math.round(performance.now() - began),
    receipt: {
      provider: raw.provider,
      sandboxId: raw.sandboxId,
      sourceHash: hash,
      installedSourceHash: raw.installedSourceHash,
      fixtureHash: corpusHash,
      runnerHash,
      runtimeVersion: SOURCE_RUNTIME_VERSION,
      exitCode: raw.exitCode,
      completed: raw.completed,
      startedAt,
      completedAt: new Date().toISOString(),
    },
  };
}
