import assert from "node:assert/strict";
import { appendFile, mkdir, writeFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import { RUNTIME_VERSION } from "../public/replay-runtime.mjs";
import {
  discoveryPolicyFor,
  runDiscoveryCore,
} from "../src/lib/verification/discovery";
import type { ExplorationResult } from "../src/lib/verification/types";
import type { ScenarioId } from "../src/lib/types";

// Offline PR evidence: deliberately no environment loading, account calls,
// arbitrary service URLs, or inference. Every branch retains its exact inputs.
const outputIndex = process.argv.indexOf("--output");
const output = resolve(
  outputIndex >= 0
    ? process.argv[outputIndex + 1] || "artifacts/adversarial"
    : "artifacts/adversarial",
);
const seeds = [1842, 20261205];
const branchCount = 24;
const campaigns: ExplorationResult[] = [];

for (const scenario of ["payments", "cache"] satisfies ScenarioId[]) {
  for (const seed of seeds) {
    for (const policyId of ["candidate", "strengthened"] as const) {
      const campaign = await runDiscoveryCore(
        scenario,
        seed,
        discoveryPolicyFor(scenario, policyId),
        { branchCount },
      );
      campaigns.push(campaign);
      assert.equal(
        campaign.status,
        "complete",
        `${scenario}/${seed}/${policyId}: incomplete exploration`,
      );
      assert.equal(campaign.completed, branchCount);
      if (policyId === "strengthened")
        assert.ok(
          campaign.branches.every((branch) => branch.result.passed),
          `${scenario}/${seed}: a stronger repair violates a business invariant`,
        );
      else
        assert.ok(
          campaign.branches.some((branch) => !branch.result.passed),
          `${scenario}/${seed}: expected challenge no longer finds a failure`,
        );
    }
  }
}

await mkdir(output, { recursive: true });
await writeFile(
  join(output, "adversarial-evidence.json"),
  JSON.stringify(
    {
      schemaVersion: 1,
      runtimeVersion: RUNTIME_VERSION,
      commit: process.env.GITHUB_SHA || null,
      scope:
        "Seeded NIGHTSHIFT reference checkout; logical application timing; no production requests or runtime recording.",
      seeds,
      branchCount,
      campaigns,
    },
    null,
    2,
  ) + "\n",
);
const rows = campaigns
  .map(
    (campaign) =>
      `| ${campaign.scenario} | ${campaign.seed} | ${campaign.policyId} | ${campaign.branches.filter((branch) => branch.result.passed).length}/${campaign.total} |`,
  )
  .join("\n");
const summary = `## NIGHTSHIFT adversarial verification\n\nRuntime: \`${RUNTIME_VERSION}\`\n\n| System | Root seed | Policy | Invariants passed |\n| --- | --- | --- | --- |\n${rows}\n\nThe uploaded JSON retains each generated suite, execution configuration, policy fingerprint, and observed business outcome. These finite reference-model checks do not establish correctness of an arbitrary production deployment.\n`;
await writeFile(join(output, "summary.md"), summary);
if (process.env.GITHUB_STEP_SUMMARY)
  await appendFile(process.env.GITHUB_STEP_SUMMARY, summary);
process.stdout.write(
  `Verified ${campaigns.length * branchCount} execution branches. Evidence: ${join(output, "adversarial-evidence.json")}\n`,
);
