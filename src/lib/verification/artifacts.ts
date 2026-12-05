import { evaluateWorkload, sha256 } from "./evaluate";
import { runtimeFor } from "./runtime-registry";
import type {
  CampaignResult,
  FailureWitness,
  RegressionArtifact,
} from "./types";

export async function createRegressionArtifact(
  witness: FailureWitness,
): Promise<RegressionArtifact> {
  const runtime = runtimeFor(witness.runtimeVersion);
  const [rejected, repaired] = await Promise.all([
    evaluateWorkload(witness.suite, witness.policy, runtime.version),
    evaluateWorkload(witness.suite, witness.repairPolicy, runtime.version),
  ]);
  if (
    rejected.sourceHash !== witness.before.sourceHash ||
    repaired.sourceHash !== witness.after.sourceHash ||
    rejected.checks.find((check) => check.id === witness.invariantId)
      ?.passed !== false ||
    !repaired.passed
  )
    throw new Error(
      "This retained record belongs to another source version. Repeat verification before exporting the test.",
    );
  const response = await fetch(runtime.assetPath, { cache: "no-store" });
  if (!response.ok)
    throw new Error(
      "The regression runtime could not be downloaded. Please try again.",
    );
  const kernel = await response.text();
  const downloadedVersion = kernel.match(
    /export const RUNTIME_VERSION = ["']([^"']+)["']/,
  )?.[1];
  if (downloadedVersion !== runtime.version)
    throw new Error(
      "The downloaded runtime does not match this record. Please try again before exporting.",
    );
  const runtimeHash = await sha256(kernel);
  const fixture = JSON.stringify(witness, null, 2);
  const content = `// NIGHTSHIFT portable regression check\n// Run with: node --test nightshift-regression-${witness.scenario}.mjs\n// Runtime SHA-256: ${runtimeHash}\n// Results establish behavior on the retained reference workload.\n\nimport test from "node:test";\nimport assert from "node:assert/strict";\nimport { createHash } from "node:crypto";\n\n${kernel}\n\nconst fixture = ${fixture};\n\ntest("retained requests reproduce the rejected repair's failure", () => {\n  const result = evaluateKernel(fixture.suite, fixture.policy);\n  assert.equal(result.checks.find(check => check.id === fixture.invariantId)?.passed, false, fixture.invariantLabel);\n});\n\ntest("the strengthened repair passes the same retained requests", () => {\n  const result = evaluateKernel(fixture.suite, fixture.repairPolicy);\n  assert.equal(result.passed, true, JSON.stringify(result.checks.filter(check => !check.passed)));\n});\n\ntest("the checked policies match their recorded source fingerprints", () => {\n  const digest = source => createHash("sha256").update(source).digest("hex");\n  assert.equal(digest(policySource(fixture.policy)), fixture.before.sourceHash);\n  assert.equal(digest(policySource(fixture.repairPolicy)), fixture.after.sourceHash);\n  assert.equal(RUNTIME_VERSION, fixture.runtimeVersion);\n});\n`;
  return {
    filename: `nightshift-regression-${witness.scenario}.mjs`,
    content,
    mime: "text/javascript;charset=utf-8",
  };
}

function escapeHtml(value: unknown): string {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function createReportArtifact(
  witness: FailureWitness,
  campaigns: CampaignResult[] = [],
): RegressionArtifact {
  const rows = witness.suite.requests
    .map(
      (request) =>
        `<tr><td>${escapeHtml(request.id)}</td><td>${escapeHtml(request.tenant)}</td><td>${escapeHtml(request.orderId ?? request.productId)}</td><td>${escapeHtml(request.currency)}</td></tr>`,
    )
    .join("");
  const checks = witness.after.checks
    .map(
      (check) =>
        `<li><strong>${check.passed ? "PASS" : "FAIL"}</strong> ${escapeHtml(check.label)}<p>${escapeHtml(check.detail)}</p></li>`,
    )
    .join("");
  const results = campaigns
    .map(
      (campaign) =>
        `<p>${escapeHtml(campaign.policyId)}: ${campaign.completed}/${campaign.total} conditions executed, ${campaign.cells.filter((cell) => cell.result.passed).length} passed. Status: ${escapeHtml(campaign.status)}.</p>`,
    )
    .join("");
  const content = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>NIGHTSHIFT — Recovery receipt</title><style>body{font:18px/1.7 system-ui,sans-serif;color:#172334;background:#fafbff;max-width:940px;margin:60px auto;padding:0 24px}h1{font-size:48px;letter-spacing:-2px}h2{font-size:26px;margin-top:36px}p{color:#586579}table{width:100%;border-collapse:collapse;font-size:15px}td,th{text-align:left;border-bottom:1px solid #dde3ef;padding:12px}pre{font:13px/1.7 monospace;background:white;padding:20px;border:1px solid #dde3ef;overflow:auto;border-radius:12px}li{margin-bottom:18px}strong{color:#2459e0}</style><main><p>NIGHTSHIFT / RECOVERY RECEIPT</p><h1>The failure behind the fix.</h1><p>${escapeHtml(witness.originalCount)} requests reduced to ${escapeHtml(witness.reducedCount)}. Retained invariant: <strong>${escapeHtml(witness.invariantLabel)}</strong>.</p><h2>Smallest reproducer found</h2><table><thead><tr><th>Request</th><th>Customer</th><th>Operation</th><th>Currency</th></tr></thead><tbody>${rows}</tbody></table><h2>Verification</h2><ul>${checks}</ul><h2>Stress campaign</h2>${results || "<p>No campaign summaries attached.</p>"}<h2>Execution provenance</h2><p>This receipt describes execution of the recorded reference workload. The initial records and fault schedule were preserved during reduction. Logical service timing is modeled. The runtime and policy fingerprints below define its proof scope. These checks establish behavior for the recorded inputs, rather than arbitrary production conditions.</p><p>Rejected policy SHA-256: ${escapeHtml(witness.before.sourceHash)}<br>Strengthened policy SHA-256: ${escapeHtml(witness.after.sourceHash)}<br>Runtime: ${escapeHtml(witness.runtimeVersion)}</p><h2>Portable fixture</h2><pre>${escapeHtml(JSON.stringify(witness, null, 2))}</pre></main></html>`;
  return {
    filename: `nightshift-receipt-${witness.scenario}.html`,
    content,
    mime: "text/html;charset=utf-8",
  };
}
