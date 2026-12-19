import { afterAll, expect, it } from "vitest";
import { mkdtemp, writeFile, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import {
  STARTER_TARGETS,
  generateFixtures,
} from "../src/lib/ai-repair/contracts";
import {
  executeSource,
  fixtureHash,
  sourceHash,
} from "../src/server/ai-repair/executor";
import { newAiRun, verification } from "../src/server/ai-repair/service";
import { aiPassport } from "../src/server/ai-repair/passport";
import { createLocalSourceRunner } from "./helpers/ai-source-runner";
const { runner, cleanup } = createLocalSourceRunner();
afterAll(cleanup);
function persistedKeyOrder<T>(value: T): T {
  function reorder(node: unknown): unknown {
    if (Array.isArray(node)) return node.map(reorder);
    if (node && typeof node === "object")
      return Object.fromEntries(
        Object.entries(node)
          .sort(([a], [b]) => b.localeCompare(a))
          .map(([key, child]) => [key, reorder(child)]),
      );
    return node;
  }
  return reorder(JSON.parse(JSON.stringify(value))) as T;
}
it("exports and independently executes actual source after frozen fixture keys change during persistence", async () => {
  const original = STARTER_TARGETS.find((target) => target.id === "payments")!;
  const candidate = `export async function handle(event,state,api){const key=JSON.stringify([event.tenant,event.orderId]);for(let i=0;i<3;i++){try{return await api.capture(key);}catch(error){if(i===2)throw error;}}}`;
  const record = newAiRun(
    { contractId: "payments", source: original.source },
    "unit-local-passport",
    "unit-owner",
    "unit-reservation",
  );
  record.run.baseline = verification(
    await executeSource({
      source: original.source,
      contractId: "payments",
      fixtures: record.private.training,
      runner,
    }),
  );
  const trained = verification(
    await executeSource({
      source: candidate,
      contractId: "payments",
      fixtures: record.private.training,
      runner,
    }),
  );
  record.private.finalFixtures = generateFixtures(
    "payments",
    12131415,
    undefined,
    { count: 2, provenance: "withheld" },
  );
  const frozenFixtureHash = fixtureHash(record.private.finalFixtures);
  const beforePersistence = JSON.stringify(record.private.finalFixtures);
  record.private.finalFixtures = persistedKeyOrder(
    record.private.finalFixtures,
  );
  expect(JSON.stringify(record.private.finalFixtures)).not.toBe(
    beforePersistence,
  );
  expect(fixtureHash(record.private.finalFixtures)).toBe(frozenFixtureHash);
  const final = verification(
    await executeSource({
      source: candidate,
      contractId: "payments",
      fixtures: record.private.finalFixtures,
      runner,
    }),
  );
  expect(record.run.baseline.passed).toBe(false);
  expect(trained.passed).toBe(true);
  expect(final.passed).toBe(true);
  record.run.status = "verified";
  record.run.finalVerification = final;
  record.run.certification = {
    candidateHash: sourceHash(candidate),
    fixtureHash: frozenFixtureHash,
    committedAt: new Date().toISOString(),
  };
  record.run.candidates = [
    {
      id: "unit-candidate",
      source: candidate,
      sourceHash: sourceHash(candidate),
      rationale: "Local test source, not a model-provider claim",
      evidenceIds: [],
      createdAt: new Date().toISOString(),
      verification: trained,
      certification: final,
    },
  ];
  const mixed = structuredClone(record);
  mixed.run.baseline!.execution.receipt.runtimeVersion =
    "nightshift-source-execution/1.0.0";
  await expect(aiPassport(mixed)).rejects.toThrow("mixed execution runtimes");
  const archive = await aiPassport(persistedKeyOrder(record)),
    view = new DataView(archive.buffer, archive.byteOffset, archive.byteLength),
    decoder = new TextDecoder(),
    files = new Map<string, Uint8Array>();
  let offset = 0;
  while (view.getUint32(offset, true) === 0x04034b50) {
    const size = view.getUint32(offset + 18, true),
      nameSize = view.getUint16(offset + 26, true),
      extraSize = view.getUint16(offset + 28, true),
      name = decoder.decode(archive.slice(offset + 30, offset + 30 + nameSize)),
      start = offset + 30 + nameSize + extraSize;
    files.set(name, archive.slice(start, start + size));
    offset = start + size;
  }
  expect(files.has("ses.cjs")).toBe(true);
  expect(files.has("acorn.mjs")).toBe(true);
  expect(files.has("LICENSE-SES.txt")).toBe(true);
  expect(files.has("canonical.mjs")).toBe(true);
  const directory = await mkdtemp(join(tmpdir(), "nightshift-ai-passport-"));
  try {
    for (const [name, content] of files)
      await writeFile(join(directory, name), content);
    const executed = spawnSync(
      process.execPath,
      [
        "--test",
        "--test-isolation=none",
        "--test-reporter=tap",
        "--test-reporter-destination=regression.tap",
        "regression.test.mjs",
      ],
      {
        cwd: directory,
        encoding: "utf8",
        timeout: 30000,
        maxBuffer: 4_000_000,
      },
    );
    expect(executed.status, executed.stdout + executed.stderr).toBe(0);
    const tap = await readFile(join(directory, "regression.tap"), "utf8");
    expect(tap).toContain("# pass 3");
    expect(tap).toContain("# fail 0");
    const originalManifest = await readFile(
      join(directory, "fixtures.json"),
      "utf8",
    );
    const fixtures = JSON.parse(originalManifest);
    fixtures.corpora[2].fixtures[0].input.events[0].amount += 123;
    await writeFile(join(directory, "fixtures.json"), JSON.stringify(fixtures));
    const changed = spawnSync(
      process.execPath,
      ["--test", "--test-isolation=none", "regression.test.mjs"],
      {
        cwd: directory,
        encoding: "utf8",
        timeout: 30000,
        maxBuffer: 4_000_000,
      },
    );
    expect(changed.status).not.toBe(0);
    await writeFile(join(directory, "fixtures.json"), originalManifest);
    await writeFile(
      join(directory, "candidate.mjs"),
      candidate + "\n// modified after certification\n",
    );
    const changedSource = spawnSync(
      process.execPath,
      ["--test", "--test-isolation=none", "regression.test.mjs"],
      {
        cwd: directory,
        encoding: "utf8",
        timeout: 30000,
        maxBuffer: 4_000_000,
      },
    );
    expect(changedSource.status).not.toBe(0);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}, 30000);
