import { createHash } from "node:crypto";
import { storedZip } from "@/lib/paradox/zip";
import { canonicalJson } from "@/lib/ai-repair/canonical";
import type { RepairFixture } from "@/lib/ai-repair/types";
import type { AiRepairVerification } from "@/lib/ai-repair/run-types";
import { portableRuntimeFiles, sourceHash, fixtureHash } from "./executor";
import { finalFixtures, publicAiRun } from "./service";
import type { StoredAiRun } from "./store";

function retainedCorpus(
  id: string,
  source: string,
  sourceText: string,
  fixtures: RepairFixture[],
  verification: AiRepairVerification | undefined,
) {
  const hash = sourceHash(sourceText),
    corpusHash = fixtureHash(fixtures),
    execution = verification?.execution;
  if (
    !verification?.complete ||
    !execution?.receipt.completed ||
    execution.receipt.exitCode !== 0 ||
    verification.sourceHash !== hash ||
    verification.installedSourceHash !== hash ||
    execution.sourceHash !== hash ||
    execution.installedSourceHash !== hash ||
    execution.receipt.sourceHash !== hash ||
    execution.receipt.installedSourceHash !== hash ||
    verification.fixtureHash !== corpusHash ||
    execution.fixtureHash !== corpusHash ||
    execution.receipt.fixtureHash !== corpusHash ||
    execution.results.length !== fixtures.length ||
    execution.results.some(
      (result, index) => result.fixtureId !== fixtures[index].id,
    )
  )
    throw new Error(
      `The retained ${id} source, corpus and completed execution do not match. No regression outcomes were inferred.`,
    );
  return {
    id,
    source,
    fixtures,
    expected: execution.results.map((result) => result.passed),
    sourceHash: hash,
    fixtureHash: corpusHash,
  };
}

function reconstructCertificationCorpus(
  record: StoredAiRun,
  verification: AiRepairVerification,
) {
  const results = verification.execution.results,
    pattern =
      record.run.contractId === "custom-json"
        ? /^withheld-(\d+)-(\d+)-(\d+)$/
        : /^generated-(\d+)-(\d+)$/,
    seeds = results.map((result) => pattern.exec(result.fixtureId)?.[1]);
  if (
    !seeds.length ||
    seeds.some((seed) => seed === undefined || seed !== seeds[0])
  )
    throw new Error(
      "The prior certification corpus has no consistent retained generator seed. No prior counterexample was reconstructed.",
    );
  const seed = Number(seeds[0]);
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff)
    throw new Error("The prior certification generator seed is invalid.");
  const fixtures = finalFixtures(record, seed);
  if (
    fixtures.length !== results.length ||
    fixtures.some(
      (fixture, index) => fixture.id !== results[index].fixtureId,
    ) ||
    fixtureHash(fixtures) !== verification.fixtureHash
  )
    throw new Error(
      "The prior certification corpus cannot be reconstructed with its committed hash and execution IDs. No prior counterexample was inferred.",
    );
  return fixtures;
}
export async function aiPassport(
  record: StoredAiRun,
): Promise<Uint8Array<ArrayBuffer>> {
  const run = publicAiRun(record),
    last = run.candidates.at(-1);
  if (
    run.status !== "verified" ||
    !last ||
    !run.finalVerification?.passed ||
    !run.finalVerification.complete ||
    sourceHash(last.source) !== run.certification?.candidateHash ||
    fixtureHash(record.private.finalFixtures) !== run.certification.fixtureHash
  )
    throw new Error(
      "A matching final verified candidate is required for a Passport.",
    );
  const runtimeVersion = run.finalVerification.execution.receipt.runtimeVersion;
  const retainedExecutions = [
    run.baseline,
    run.finalVerification,
    ...run.candidates.flatMap((candidate) => [
      candidate.verification,
      candidate.certification,
    ]),
  ];
  if (
    retainedExecutions.some(
      (execution) =>
        execution &&
        execution.execution.receipt.runtimeVersion !== runtimeVersion,
    )
  )
    throw new Error(
      "The investigation contains mixed execution runtimes. Start a fresh investigation for a reproducible Passport.",
    );
  const files = await portableRuntimeFiles(runtimeVersion);
  files.set(
    "canonical.mjs",
    "export const canonicalJson = " + canonicalJson.toString() + ";\n",
  );
  files.set("original.mjs", run.originalSource);
  files.set("candidate.mjs", last.source);
  files.set("passport.json", JSON.stringify(run, null, 2) + "\n");
  const corpora = [
    retainedCorpus(
      "original-baseline",
      "original.mjs",
      run.originalSource,
      record.private.training,
      run.baseline,
    ),
    retainedCorpus(
      "candidate-training",
      "candidate.mjs",
      last.source,
      record.private.training,
      last.verification,
    ),
    retainedCorpus(
      "candidate-final",
      "candidate.mjs",
      last.source,
      record.private.finalFixtures,
      run.finalVerification,
    ),
  ];
  for (const [index, candidate] of run.candidates.slice(0, -1).entries()) {
    const prefix = `candidate-${index + 1}`,
      name = prefix + ".mjs";
    if (sourceHash(candidate.source) !== candidate.sourceHash)
      throw new Error(
        "A prior candidate does not match its retained source hash.",
      );
    corpora.push(
      retainedCorpus(
        prefix + "-training",
        name,
        candidate.source,
        record.private.training,
        candidate.verification,
      ),
    );
    if (candidate.certification)
      corpora.push(
        retainedCorpus(
          prefix + "-final",
          name,
          candidate.source,
          reconstructCertificationCorpus(record, candidate.certification),
          candidate.certification,
        ),
      );
    files.set(name, candidate.source);
  }
  files.set(
    "fixtures.json",
    JSON.stringify({ contractId: run.contractId, corpora }, null, 2) + "\n",
  );
  files.set(
    "patch.diff",
    [
      "--- original.mjs",
      "+++ candidate.mjs",
      ...run.originalSource.split("\n").map((l) => "-" + l),
      ...last.source.split("\n").map((l) => "+" + l),
    ].join("\n") + "\n",
  );
  files.set(
    "regression.test.mjs",
    `import {test} from 'node:test';\nimport assert from 'node:assert/strict';\nimport {readFileSync,writeFileSync,mkdtempSync,rmSync} from 'node:fs';\nimport {join,dirname} from 'node:path';\nimport {fileURLToPath} from 'node:url';\nimport {spawnSync} from 'node:child_process';\nimport {createHash} from 'node:crypto';\nimport {checkExecution} from './oracle.mjs';\nimport {canonicalJson} from './canonical.mjs';\nconst cwd=dirname(fileURLToPath(import.meta.url)),manifest=JSON.parse(readFileSync(join(cwd,'fixtures.json'),'utf8'));\nfor(const line of readFileSync(join(cwd,'SHA256SUMS.txt'),'utf8').trim().split('\\n')){const m=/^([a-f0-9]{64})  ([A-Za-z0-9_.-]+)$/.exec(line);assert.ok(m,'Invalid checksum entry');assert.equal(createHash('sha256').update(readFileSync(join(cwd,m[2]))).digest('hex'),m[1],m[2]+' integrity mismatch');}\nfor(const corpus of manifest.corpora)test(corpus.id,()=>{const source=readFileSync(join(cwd,corpus.source),'utf8'),sha=createHash('sha256').update(source).digest('hex'),tmp=mkdtempSync(join(cwd,'.nightshift-'));assert.equal(sha,corpus.sourceHash,'Pinned source hash differs');assert.equal(createHash('sha256').update(canonicalJson(corpus.fixtures)).digest('hex'),corpus.fixtureHash,'Pinned fixture hash differs');try{const cfg=join(tmp,'config.json');writeFileSync(cfg,JSON.stringify({sourceFile:join(cwd,corpus.source),sourceHash:sha,contractId:manifest.contractId,fixtures:corpus.fixtures,fixtureTimeoutMs:2000,outputFile:join(tmp,'result.json')}));const p=spawnSync(process.execPath,[join(cwd,'runner.mjs'),cfg],{cwd,encoding:'utf8',timeout:60000,maxBuffer:4000000});assert.equal(p.status,0,p.stderr);const result=JSON.parse(readFileSync(join(tmp,'result.json'),'utf8'));assert.equal(result.installedSourceHash,sha);assert.equal(result.completed,true);assert.equal(result.results.length,corpus.fixtures.length);for(let i=0;i<corpus.fixtures.length;i++){const checked=checkExecution(manifest.contractId,corpus.fixtures[i],result.results[i],result.results);assert.equal(checked.passed,corpus.expected[i],corpus.fixtures[i].id);} }finally{rmSync(tmp,{recursive:true,force:true});}});\n`,
  );
  files.set(
    "README.txt",
    "NIGHTSHIFT AI Repair Passport\nRun: node --test regression.test.mjs\nRequires Node.js 26; no accounts or package installation.\nThe included SES compartment restricts the submitted module. This executes controlled service models, not real merchant transactions.\nProvider response IDs and Sandbox receipts identify observed runs. Checksums are file integrity checks, not a signed provider attestation.\nPrior candidate regressions preserve their actual observed pass/fail outcomes. Prior certification inputs are regenerated only when the retained seed, committed hash and ordered execution IDs all match exactly.\nCustom JSON proof covers only the supplied examples and declared relationships.\n" +
      `Runtime: ${run.finalVerification.execution.receipt.runtimeVersion}\nScope: ${run.scope}\nCoverage: ${run.verificationScope ?? "archived; inspect retained fixtures"}\nFinite fixtures and seeds are retained in fixtures.json. Passing these checks does not guarantee correctness on untested inputs, schedules or production environments.\n` +
      (run.finalVerification.execution.receipt.runtimeVersion.endsWith("/1.0.0")
        ? "Archived v1: predates concurrent payment execution and stricter payment response ownership checks. Run a fresh investigation for current verification.\n"
        : ""),
  );
  files.set(
    "SHA256SUMS.txt",
    [...files]
      .map(
        ([name, value]) =>
          createHash("sha256").update(value).digest("hex") + "  " + name,
      )
      .join("\n") + "\n",
  );
  return storedZip(files);
}
