import { sleep } from "workflow";

async function bootstrapStep(id: string) {
  "use step";
  const { prepareSandbox } = await import("@/server/sandbox");
  const { readRun, saveRun, event } = await import("@/server/store");
  const { verifySource } = await import("@/server/verify");
  const { requireLive } = await import("@/server/config");
  requireLive();
  const run = (await readRun(id)).run;
  if (run.baseline || run.phase !== "healthy") return;
  await prepareSandbox(id);
  if ((await readRun(id)).run.phase !== "healthy") {
    const { stopSandbox } = await import("@/server/sandbox");
    await stopSandbox(id);
    return;
  }
  run.baseline = await verifySource(id, run.source.after, "healthy", run.seed);
  if (!run.baseline.passed)
    throw new Error(
      "The healthy reference baseline did not pass independent verification",
    );
  event(
    run,
    "healthy",
    "Healthy baseline measured",
    `${run.baseline.caseCount} real HTTP workload cases completed. Ready to inject an incident.`,
  );
  await saveRun(run);
}
async function observeStep(id: string) {
  "use step";
  const { readRun, saveRun, event } = await import("@/server/store");
  const { verifySource } = await import("@/server/verify");
  const { requireLive } = await import("@/server/config");
  requireLive();
  const run = (await readRun(id)).run;
  if (run.phase === "escalated" || run.phase === "expired") return false;
  run.baseline = await verifySource(id, run.source.before, "broken", run.seed);
  event(
    run,
    "detected",
    "Business invariant violation detected",
    `${run.baseline.duplicateCharges} duplicate charges; ${run.baseline.incorrectPrices} incorrect prices. Observed independently of HTTP success.`,
    run.baseline.evidence
      .filter((item) => item.level !== "info")
      .slice(0, 3)
      .map((item) => item.id),
  );
  await saveRun(run);
  run.control = await verifySource(id, run.source.control, "control", run.seed);
  event(
    run,
    "investigating",
    "Naive control tested",
    run.control.passed
      ? "The comparison passed this workload; it is a labeled experimental control, not an AI decision."
      : "The comparison failed independent business checks. The AI can inspect actual request and ledger observations.",
  );
  await saveRun(run);
  return true;
}
async function repairStep(id: string, revision: number) {
  "use step";
  const { readRun, saveRun, event } = await import("@/server/store");
  const { proposeCandidate } = await import("@/server/agent");
  const { verifySource } = await import("@/server/verify");
  const { requireLive } = await import("@/server/config");
  requireLive();
  const run = (await readRun(id)).run;
  if (run.phase === "verified") return true;
  event(
    run,
    "investigating",
    revision
      ? "Revising a rejected candidate"
      : "Investigating observed evidence",
    "The model can inspect service source, request evidence and transaction records. It does not receive injection ground truth.",
  );
  await saveRun(run);
  run.candidate = await proposeCandidate(run, revision);
  event(
    run,
    "testing",
    "Candidate source submitted",
    run.candidate.rationale,
    run.candidate.evidenceIds,
  );
  await saveRun(run);
  run.candidate.result = await verifySource(
    id,
    run.candidate.source,
    "repaired",
    run.seed,
    false,
    `candidate-${revision}`,
  );
  if (!run.candidate.result.passed) {
    event(
      run,
      "testing",
      "Candidate rejected",
      "Independent checks failed. The source is not promoted.",
    );
    await saveRun(run);
    return false;
  }
  run.verification = await verifySource(
    id,
    run.candidate.source,
    "repaired",
    run.seed,
    true,
    `holdout-${revision}`,
  );
  if (!run.verification.passed) {
    event(
      run,
      "testing",
      "Holdout verification rejected candidate",
      "The repair did not generalize to held-out workload cases. It is not promoted.",
    );
    await saveRun(run);
    return false;
  }
  run.source.after = run.candidate.source;
  event(
    run,
    "verified",
    "Repair verified on diagnostic and held-out cases",
    `Executed source SHA-256 ${run.candidate.sourceHash}. The fault remained active. Historical incident impact is retained.`,
  );
  await saveRun(run);
  return true;
}
async function failStep(id: string, detail: string) {
  "use step";
  const { readRun, saveRun, event, releaseRun } =
    await import("@/server/store");
  const { stopSandbox } = await import("@/server/sandbox");
  const run = (await readRun(id)).run;
  run.error = detail;
  event(run, "escalated", "Human review required", detail);
  await saveRun(run);
  await stopSandbox(id);
  await releaseRun(id);
}
async function expireStep(id: string) {
  "use step";
  const { readRun, saveRun, event, releaseRun } =
    await import("@/server/store");
  const { stopSandbox } = await import("@/server/sandbox");
  const run = (await readRun(id)).run;
  if (run.phase !== "escalated") {
    event(
      run,
      "expired",
      "Live session ended",
      "The bounded sandbox has stopped. The report and verification evidence remain available.",
    );
    await saveRun(run);
  }
  await stopSandbox(id);
  await releaseRun(id);
}
export async function bootstrapRun(id: string) {
  "use workflow";
  try {
    await bootstrapStep(id);
  } catch {
    await failStep(
      id,
      "The free live infrastructure could not start. Use the guided lab while the owner checks configuration.",
    );
  }
}
export async function investigateRun(id: string) {
  "use workflow";
  try {
    if (!(await observeStep(id))) return;
    let success = await repairStep(id, 0);
    if (!success) success = await repairStep(id, 1);
    if (!success) {
      await failStep(
        id,
        "Neither bounded candidate passed independent verification. No repair was promoted.",
      );
      return;
    }
    await sleep("60s");
    await expireStep(id);
  } catch {
    await failStep(
      id,
      "The live investigation could not finish safely within its service or model limits. No unverified recovery is claimed.",
    );
  }
}
