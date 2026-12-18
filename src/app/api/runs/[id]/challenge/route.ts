import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/server/access";
import { digest } from "@/server/http";
import { assertSameOrigin, failure } from "@/server/http";
import {
  assertNotExpired,
  claimOperation,
  ownedRun,
  saveRun,
  event,
  releaseRun,
} from "@/server/store";
import { ApiError, requireLive } from "@/server/config";
import { verifySource } from "@/server/verify";
import { stopSandbox } from "@/server/sandbox";
export const runtime = "nodejs";
export const maxDuration = 180;
export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const user = await requireUser(request);
    assertSameOrigin(request);
    requireLive();
    const { id } = await context.params,
      stored = await ownedRun(id, digest(user.id));
    await assertNotExpired(stored);
    const run = stored.run;
    if (run.phase !== "verified" || !run.candidate || !run.verification?.passed)
      throw new ApiError(
        409,
        "A verified live candidate is required before challenging it.",
      );
    if (run.challenges.length >= 3)
      throw new ApiError(
        429,
        "This session has used its three independent challenges.",
      );
    if (!(await claimOperation(id, `challenge-start-${run.challenges.length}`)))
      throw new ApiError(
        409,
        "This challenge is already running. Its result will appear in the workspace.",
        "CHALLENGE_PENDING",
      );
    const seed = run.seed + 104729 * (run.challenges.length + 1);
    const result = await verifySource(
      id,
      run.candidate.source,
      "repaired",
      seed,
      true,
      `challenge-${run.challenges.length}`,
    );
    const latest = await ownedRun(id, digest(user.id));
    if (latest.run.phase !== "verified")
      throw new ApiError(
        410,
        "The live session ended while this challenge was running. Its existing report is retained.",
        "RUN_EXPIRED",
      );
    run.challenges.push(result);
    event(
      run,
      result.passed ? "verified" : "escalated",
      result.passed
        ? "Independent challenge passed"
        : "Challenge exposed a regression",
      `${result.caseCount} new held-out workload cases against exact source ${run.candidate.sourceHash}.`,
    );
    if (!result.passed) {
      run.error =
        "The subsequent challenge failed. The candidate was withdrawn and the isolated service was stopped; human review is required.";
    }
    await saveRun(run);
    if (!result.passed) {
      await stopSandbox(id);
      await releaseRun(id);
    }
    return NextResponse.json({ run });
  } catch (error) {
    return failure(error);
  }
}
