import { sha256 } from "../verification/evaluate";
import { policySource } from "../verification/policies";
import { checkCommerce, COMMERCE_VERSION } from "./commerce";
import { RUNTIME_VERSION } from "../../../public/replay-runtime.mjs";
import { executeParadox } from "./verification";
import { compareMetamorphic } from "./metamorphic";
import { ORACLE_VERSION, verifyCheckoutObservations } from "./oracle";
import type { ParadoxExecutionDetail } from "./types";
import type { ParadoxReport, ParadoxPolicy } from "./types";
import type { SandboxVerification } from "./isolation-types";

export interface PassportKernelSources {
  checkout: string;
  commerce: string;
  oracle: string;
}

function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stable).join(",")}]`;
  if (value && typeof value === "object")
    return `{${Object.entries(value as Record<string, unknown>)
      .filter(([key]) => key !== "durationMs")
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, item]) => `${JSON.stringify(key)}:${stable(item)}`)
      .join(",")}}`;
  return JSON.stringify(value) ?? "null";
}

function declaredSource(policy: ParadoxPolicy): string {
  return `${policySource(policy.checkout)}\nexport const servicePolicy = ${JSON.stringify(policy.services, null, 2)};\n`;
}

function sourceDiff(before: string, after: string): string {
  const previous = before.trimEnd().split("\n"),
    next = after.trimEnd().split("\n");
  return `--- policies/initial.mjs\n+++ policies/stronger.mjs\n@@ -1,${previous.length} +1,${next.length} @@\n${previous.map((line) => `-${line}`).join("\n")}\n${next.map((line) => `+${line}`).join("\n")}\n`;
}

export async function buildPassportFiles(
  report: ParadoxReport,
  kernels: PassportKernelSources,
  verification?: SandboxVerification,
  options: { includeTraces?: boolean } = {},
): Promise<{
  files: Map<string, string>;
  sourceHashes: Record<string, string>;
}> {
  if (
    report.status !== "complete" ||
    report.runtimeVersion !== RUNTIME_VERSION ||
    report.modelVersion !== COMMERCE_VERSION ||
    report.oracleVersion !== ORACLE_VERSION
  )
    throw new Error(
      "A complete investigation with its matching checkout and commerce runtimes is required for this passport.",
    );
  if (
    !report.executions.length ||
    report.executions.length > 1024 ||
    new Set(report.executions.map((entry) => entry.id)).size !==
      report.executions.length
  )
    throw new Error(
      "The investigation execution list is not valid for export.",
    );
  if (
    !kernels.checkout.includes(RUNTIME_VERSION) ||
    !kernels.commerce.includes(COMMERCE_VERSION) ||
    !kernels.oracle.includes(ORACLE_VERSION)
  )
    throw new Error(
      "The downloaded runtimes do not match the investigation. Reload before exporting.",
    );
  if (
    verification &&
    (verification.provider !== "Vercel Sandbox" ||
      verification.scope !== "isolated-reference-execution" ||
      verification.scenario !== report.scenario ||
      verification.seed !== report.seed ||
      verification.configurationHash !== report.configHash ||
      verification.modelVersion !== report.modelVersion ||
      verification.oracleVersion !== report.oracleVersion ||
      verification.runtimeVersion !== report.runtimeVersion)
  )
    throw new Error(
      "The Sandbox receipt belongs to another investigation configuration.",
    );
  if (
    verification?.status === "passed" &&
    (!verification.complete ||
      verification.exitCode !== 0 ||
      verification.testsFailed !== 0 ||
      verification.testsPassed !== passportTestCount(report))
  )
    throw new Error(
      "The Sandbox receipt does not establish a complete passing execution corpus.",
    );
  const sourceHashes: Record<string, string> = {
    "replay-runtime.mjs": await sha256(kernels.checkout),
    "paradox-commerce.mjs": await sha256(kernels.commerce),
    "paradox-oracle.mjs": await sha256(kernels.oracle),
  };
  const files = new Map<string, string>([
    ["replay-runtime.mjs", kernels.checkout],
    ["paradox-commerce.mjs", kernels.commerce],
    ["paradox-oracle.mjs", kernels.oracle],
  ]);
  const policies = new Map(
    report.policies.map((policy) => [policy.id, policy]),
  );
  if (
    !["original", "initial", "stronger"].every((id) =>
      policies.has(id as ParadoxPolicy["id"]),
    )
  )
    throw new Error("The compared policy sources are incomplete.");
  for (const policy of report.policies)
    files.set(`policies/${policy.id}.mjs`, declaredSource(policy));
  files.set(
    "patch.diff",
    sourceDiff(
      declaredSource(policies.get("initial")!),
      declaredSource(policies.get("stronger")!),
    ),
  );
  const fixtures = [];
  const details = new Map<string, ParadoxExecutionDetail>();
  const traceIds = new Set(
    [
      report.baselineExecutionId,
      report.breakingPoint?.executionId,
      report.witness?.beforeExecutionId,
      report.witness?.afterExecutionId,
      ...report.counterfactuals.map((experiment) => experiment.executionId),
      ...report.metamorphic.flatMap((relation) => [
        relation.sourceExecutionId,
        relation.followupExecutionId,
      ]),
      ...report.arena
        .filter((entry) => entry.policyId === "stronger")
        .flatMap((entry) => entry.withheldExecutionIds.slice(0, 1)),
    ].filter((id): id is string => Boolean(id)),
  );
  for (const execution of report.executions) {
    if (!/^[A-Za-z0-9._-]{1,220}$/.test(execution.id))
      throw new Error("An execution identifier is not safe to export.");
    const policy = policies.get(execution.policyId);
    if (!policy)
      throw new Error("An execution references an unavailable repair policy.");
    const detail = await executeParadox(
      execution.suite,
      policy,
      execution.conditions,
    );
    const { checkout, commerce } = detail;
    const businessViolations = checkCommerce(commerce);
    const observedViolations = verifyCheckoutObservations(
      execution.suite,
      checkout,
    );
    if (
      execution.runtimeVersion !== report.runtimeVersion ||
      detail.id !== execution.id ||
      detail.sourceHash !== execution.sourceHash ||
      stable(detail.violations) !== stable(execution.violations) ||
      checkout.sourceHash !== execution.checkoutHash ||
      checkout.passed !== execution.checkout.passed ||
      stable(checkout.checks) !== stable(execution.checkout.checks) ||
      commerce.passed !== execution.commerce.passed ||
      stable(businessViolations) !== stable(execution.commerce.violations)
    )
      throw new Error(
        "A saved execution differs from its replayed business outcomes. Repeat the investigation before exporting.",
      );
    const passed =
      observedViolations.length === 0 &&
      commerce.complete &&
      businessViolations.length === 0;
    if (passed !== execution.passed)
      throw new Error(
        "A saved repair verdict differs from its independent business checks.",
      );
    fixtures.push({
      id: execution.id,
      policyId: execution.policyId,
      suite: execution.suite,
      policy,
      sourceHash: execution.sourceHash,
      checkoutHash: execution.checkoutHash,
      expected: {
        passed,
        checkoutChecks: checkout.checks,
        observationViolationIds: observedViolations
          .map((violation) => violation.id)
          .sort(),
        commerceViolationIds: businessViolations
          .map((violation) => violation.id)
          .sort(),
      },
    });
    details.set(execution.id, detail);
    if (options.includeTraces !== false && traceIds.has(execution.id))
      files.set(
        `traces/${execution.id}.json`,
        JSON.stringify(
          {
            executionId: execution.id,
            conditions: execution.conditions,
            policyId: execution.policyId,
            checkout,
            commerce,
          },
          null,
          2,
        ),
      );
  }
  for (const relation of report.metamorphic) {
    const source = details.get(relation.sourceExecutionId),
      followup = details.get(relation.followupExecutionId);
    if (
      !source ||
      !followup ||
      compareMetamorphic(source, followup).passed !== relation.passed
    )
      throw new Error(
        "A metamorphic relationship differs from its replayed financial effects.",
      );
  }
  files.set("fixtures.json", JSON.stringify(fixtures, null, 2));
  sourceHashes["fixtures.json"] = await sha256(files.get("fixtures.json")!);
  files.set("regression.test.mjs", regressionSource(report, sourceHashes));
  sourceHashes["regression.test.mjs"] = await sha256(
    files.get("regression.test.mjs")!,
  );
  if (
    verification &&
    Object.entries(sourceHashes).some(
      ([name, hash]) => verification.sourceHashes[name] !== hash,
    )
  )
    throw new Error(
      "The Sandbox receipt belongs to another execution corpus or source revision.",
    );
  files.set(
    "passport.json",
    JSON.stringify(
      {
        passportVersion: 1,
        generatedAt: new Date().toISOString(),
        scope:
          "Bounded checkout reference execution and simulated downstream services; logical time; finite tested conditions.",
        traceExecutionIds: options.includeTraces === false ? [] : [...traceIds],
        sourceHashes,
        report,
        ...(verification ? { isolatedVerification: verification } : {}),
      },
      null,
      2,
    ),
  );
  files.set(
    "README.md",
    `# NIGHTSHIFT Repair Passport\n\nRun with Node.js 26 or a compatible Node.js release:\n\n\`\`\`sh\nnode --test --test-isolation=none regression.test.mjs\n\`\`\`\n\nNo packages, provider accounts or credentials are required. The tests execute the included checkout kernel and commerce model against the retained inputs. They check the initial failure and challenge the stronger repair through the recorded execution corpus. All downstream services are simulated; HTTP statuses in traces are model responses. This is not an arbitrary application runtime recording or proof of every production condition.\n\n- \`passport.json\`: investigation, controlled changes, counterfactuals, withholding results and scope.\n- \`fixtures.json\`: complete replay inputs and explicit executable policies.\n- \`traces/\`: freshly reexecuted requests, responses, state changes and business histories for the baseline, breaking point, retained witness, controls, metamorphic pairs and a withheld stronger-repair case. All other inputs remain runnable in fixtures.json.\n- \`patch.diff\`: initial and stronger declared policy source differences.\n- \`SHA256SUMS.txt\`: integrity checks for included files, not a signed attestation.\n\n${verification ? `The attached ${verification.provider} receipt reports ${verification.status}, ${verification.testsPassed} tests passed and ${verification.testsFailed} failed. It identifies its model, configuration and runtime sources.\n` : "No isolated provider execution is claimed by this browser-generated passport.\n"}`,
  );
  const sums = await Promise.all(
    [...files]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(async ([name, content]) => `${await sha256(content)}  ${name}`),
  );
  files.set("SHA256SUMS.txt", sums.join("\n") + "\n");
  return { files, sourceHashes };
}

export function passportTestCount(report: ParadoxReport): number {
  return (
    2 +
    report.executions.length +
    report.metamorphic.length +
    (report.witness ? 1 : 0)
  );
}

function regressionSource(
  report: ParadoxReport,
  sourceHashes: Record<string, string>,
): string {
  const initial = report.policies.find((policy) => policy.id === "initial")!;
  return `// NIGHTSHIFT independently runnable reference regression corpus.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {evaluateKernel,policySource,RUNTIME_VERSION} from './replay-runtime.mjs';
import {executeCommerce,checkCommerce,COMMERCE_VERSION} from './paradox-commerce.mjs';
import {verifyCheckoutObservations,projectMetamorphicEffects,ORACLE_VERSION} from './paradox-oracle.mjs';
const fixtures=JSON.parse(readFileSync(new URL('./fixtures.json',import.meta.url),'utf8'));
const expectedSources=${JSON.stringify(sourceHashes)};
const digest=value=>createHash('sha256').update(value).digest('hex');
const outcomes=new Map();
function execute(fixture){
 if(outcomes.has(fixture.id))return outcomes.get(fixture.id);
 const checkout=evaluateKernel(fixture.suite,fixture.policy.checkout);
 const commerce=executeCommerce(fixture.suite,checkout,fixture.policy.services);
 const violations=checkCommerce(commerce);
 const observed=verifyCheckoutObservations(fixture.suite,checkout);
 const result={checkout,commerce,violations,observed,passed:observed.length===0&&commerce.complete&&violations.length===0};
 outcomes.set(fixture.id,result);return result;
}
const combinedHash=policy=>digest(JSON.stringify({checkout:policySource(policy.checkout),services:{atomicInventory:policy.services.atomicInventory,deduplicateFulfillment:policy.services.deduplicateFulfillment,idempotentAccounting:policy.services.idempotentAccounting,refundOnce:policy.services.refundOnce}}));
test('included runtimes and fixtures match their exact source revisions',()=>{
 assert.equal(RUNTIME_VERSION,${JSON.stringify(report.runtimeVersion)});
 assert.equal(COMMERCE_VERSION,${JSON.stringify(report.modelVersion)});
 assert.equal(ORACLE_VERSION,${JSON.stringify(report.oracleVersion)});
 for(const [name,hash]of Object.entries(expectedSources))assert.equal(digest(readFileSync(new URL('./'+name,import.meta.url))),hash,name);
});
for(const fixture of fixtures)test(fixture.policyId+' / '+fixture.id,()=>{
 const result=execute(fixture);
 assert.equal(digest(policySource(fixture.policy.checkout)),fixture.checkoutHash,'checkout policy fingerprint');
 assert.equal(combinedHash(fixture.policy),fixture.sourceHash,'combined service policy fingerprint');
 assert.deepEqual(result.checkout.checks,fixture.expected.checkoutChecks,'checkout invariant outcomes');
 assert.deepEqual(result.violations.map(item=>item.id).sort(),fixture.expected.commerceViolationIds,'independent downstream/history checks');
 assert.deepEqual(result.observed.map(item=>item.id).sort(),fixture.expected.observationViolationIds,'independent checkout observation checks');
 assert.equal(result.passed,fixture.expected.passed,'recorded verdict');
 if(fixture.policyId==='stronger')assert.equal(result.passed,true,'the stronger repair must satisfy business invariants on this retained test');
});
for(const relation of ${JSON.stringify(report.metamorphic)})test('metamorphic / '+relation.policyId+' / '+relation.relationId,()=>{
 const first=fixtures.find(item=>item.id===relation.sourceExecutionId),second=fixtures.find(item=>item.id===relation.followupExecutionId);
 assert.ok(first&&second,'both actual follow-up inputs must be retained');
 const before=execute(first),after=execute(second);
 const valid=projectMetamorphicEffects(before.commerce)===projectMetamorphicEffects(after.commerce)&&before.violations.length===0&&after.violations.length===0&&before.observed.length===0&&after.observed.length===0;
 assert.equal(valid,relation.passed,'observed metamorphic relationship');
 if(relation.policyId==='stronger')assert.equal(valid,true,'stronger repair must preserve the tested relationship');
});
test('withheld fixtures are retained separately from repair training',()=>{
 for(const entry of ${JSON.stringify(report.arena)}){
  const training=new Set(entry.trainingExecutionIds),withheld=new Set(entry.withheldExecutionIds);
  assert.ok(withheld.size>0,'withheld tests must exist');
  assert.ok([...withheld].every(id=>!training.has(id)),'training and withheld execution identities must be disjoint');
  assert.ok([...training,...withheld].every(id=>fixtures.some(fixture=>fixture.id===id)),'all compared fixtures must be executable');
  const trainingSeeds=new Set([...training].map(id=>fixtures.find(fixture=>fixture.id===id).suite.seed));
  assert.ok([...withheld].every(id=>!trainingSeeds.has(fixtures.find(fixture=>fixture.id===id).suite.seed)),'withheld input seeds must be separate from public training seeds');
 }
});
${
  report.witness
    ? `test('retained minimal counterexample still rejects the initial repair',()=>{
 const checkout=evaluateKernel(${JSON.stringify(report.witness.suite)},${JSON.stringify(initial.checkout)});
 const commerce=executeCommerce(${JSON.stringify(report.witness.suite)},checkout,${JSON.stringify(initial.services)});
 const ids=[...verifyCheckoutObservations(${JSON.stringify(report.witness.suite)},checkout).map(check=>check.id),...checkCommerce(commerce).map(check=>check.id)];
 assert.ok(ids.includes(${JSON.stringify(report.witness.targetInvariant)}),'retained invariant must still fail');
});
`
    : ""
}`;
}
