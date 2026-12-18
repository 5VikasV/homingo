import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { TARGET_CONTRACTS } from "../src/lib/ai-repair/contracts";
import {
  executeSource,
  fixtureHash,
  sourceHash,
} from "../src/server/ai-repair/executor";
import {
  finalFixtures,
  newAiRun,
  verification,
} from "../src/server/ai-repair/service";
import { aiPassport } from "../src/server/ai-repair/passport";
import type { StoredAiRun } from "../src/server/ai-repair/store";
import { createLocalSourceRunner } from "./helpers/ai-source-runner";

const { runner, cleanup } = createLocalSourceRunner();
afterAll(cleanup);
const firstSource = `export async function handle(event,state,api){for(let i=0;i<3;i++){try{return await api.capture(event.tenant+':'+event.orderId);}catch(error){if(i===2)throw error;}}}`;
const strongerSource = `export async function handle(event,state,api){for(let i=0;i<3;i++){try{return await api.capture(JSON.stringify([event.tenant,event.orderId]));}catch(error){if(i===2)throw error;}}}`;
const firstSeed = 31415926;
const strongerSeed = 27182818;
let record: StoredAiRun;

beforeAll(async () => {
  record = newAiRun(
    { contractId: "payments", source: TARGET_CONTRACTS.payments.source },
    "unit-local-prior-certification",
    "owner",
    "allowance",
  );
  async function run(source: string, fixtures = record.private.training) {
    return verification(
      await executeSource({ source, contractId: "payments", fixtures, runner }),
    );
  }
  record.run.baseline = await run(record.run.originalSource);
  const firstTraining = await run(firstSource);
  const firstFinal = await run(firstSource, finalFixtures(record, firstSeed));
  const strongerTraining = await run(strongerSource);
  // The second freeze replaces the only private retained final corpus.
  record.private.finalFixtures = finalFixtures(record, strongerSeed);
  const strongerFinal = await run(strongerSource, record.private.finalFixtures);
  expect(firstTraining.passed).toBe(true);
  expect(firstFinal.passed).toBe(false);
  expect(
    firstFinal.execution.results.filter((result) => !result.passed),
  ).toHaveLength(8);
  expect(strongerTraining.passed).toBe(true);
  expect(strongerFinal.passed).toBe(true);
  record.run.candidates = [
    {
      id: "candidate-first",
      source: firstSource,
      sourceHash: sourceHash(firstSource),
      rationale: "Local test candidate; not a model-provider claim.",
      evidenceIds: [],
      createdAt: new Date().toISOString(),
      verification: firstTraining,
      certification: firstFinal,
    },
    {
      id: "candidate-stronger",
      source: strongerSource,
      sourceHash: sourceHash(strongerSource),
      rationale: "Local test revision; not a model-provider claim.",
      evidenceIds: [],
      createdAt: new Date().toISOString(),
      verification: strongerTraining,
      certification: strongerFinal,
    },
  ];
  record.run.certification = {
    candidateHash: sourceHash(strongerSource),
    fixtureHash: fixtureHash(record.private.finalFixtures),
    committedAt: new Date().toISOString(),
  };
  record.run.finalVerification = strongerFinal;
  record.run.status = "verified";
}, 30000);

function extract(archive: Uint8Array) {
  const view = new DataView(
      archive.buffer,
      archive.byteOffset,
      archive.byteLength,
    ),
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
  return files;
}

describe("prior candidate Passport evidence", () => {
  it("reconstructs only the committed prior corpus and replays its eight real counterexamples", async () => {
    const files = extract(await aiPassport(record));
    const decoder = new TextDecoder();
    const manifest = JSON.parse(decoder.decode(files.get("fixtures.json")));
    expect(decoder.decode(files.get("candidate-1.mjs"))).toBe(firstSource);
    expect(decoder.decode(files.get("candidate.mjs"))).toBe(strongerSource);
    expect(manifest.corpora.map((corpus: { id: string }) => corpus.id)).toEqual(
      [
        "original-baseline",
        "candidate-training",
        "candidate-final",
        "candidate-1-training",
        "candidate-1-final",
      ],
    );
    const oldCorpus = manifest.corpora.find(
      (corpus: { id: string }) => corpus.id === "candidate-1-final",
    );
    expect(oldCorpus.source).toBe("candidate-1.mjs");
    expect(oldCorpus.fixtures).toHaveLength(16);
    expect(
      oldCorpus.fixtures.every(
        (fixture: { seed: number }) => fixture.seed === firstSeed,
      ),
    ).toBe(true);
    expect(oldCorpus.expected).toEqual(
      record.run.candidates[0].certification!.execution.results.map(
        (result) => result.passed,
      ),
    );
    expect(
      oldCorpus.expected.filter((passed: boolean) => !passed),
    ).toHaveLength(8);
    expect(oldCorpus.fixtureHash).toBe(
      record.run.candidates[0].certification!.fixtureHash,
    );
    expect(fixtureHash(oldCorpus.fixtures)).toBe(oldCorpus.fixtureHash);
    expect(
      record.private.finalFixtures.every(
        (fixture) => fixture.seed === strongerSeed,
      ),
    ).toBe(true);
    const directory = await mkdtemp(
      join(tmpdir(), "nightshift-prior-passport-"),
    );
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
      expect(tap).toContain("candidate-1-final");
      expect(tap).toContain("# pass 5");
      expect(tap).toContain("# fail 0");
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  }, 30000);

  it("rejects a changed retained seed even when every prior fixture ID uses that seed", async () => {
    const changed = structuredClone(record);
    for (const result of changed.run.candidates[0].certification!.execution
      .results)
      result.fixtureId = result.fixtureId.replace(
        String(firstSeed),
        "31415927",
      );
    await expect(aiPassport(changed)).rejects.toThrow("committed hash");
  });

  it("rejects missing results, reordered IDs and a mismatched committed hash", async () => {
    const missing = structuredClone(record);
    missing.run.candidates[0].certification!.execution.results.pop();
    await expect(aiPassport(missing)).rejects.toThrow("committed hash");
    const reordered = structuredClone(record);
    reordered.run.candidates[0].certification!.execution.results.reverse();
    await expect(aiPassport(reordered)).rejects.toThrow("execution IDs");
    const wrongHash = structuredClone(record);
    wrongHash.run.candidates[0].certification!.fixtureHash = "0".repeat(64);
    await expect(aiPassport(wrongHash)).rejects.toThrow("committed hash");
  });

  it("rejects mixed seeds and a mismatched installed source receipt", async () => {
    const mixed = structuredClone(record);
    mixed.run.candidates[0].certification!.execution.results[0].fixtureId = `generated-${firstSeed + 1}-0`;
    await expect(aiPassport(mixed)).rejects.toThrow(
      "consistent retained generator seed",
    );
    const wrongInstalledSource = structuredClone(record);
    wrongInstalledSource.run.candidates[0].certification!.execution.receipt.installedSourceHash =
      "f".repeat(64);
    await expect(aiPassport(wrongInstalledSource)).rejects.toThrow(
      "completed execution do not match",
    );
  });
});
