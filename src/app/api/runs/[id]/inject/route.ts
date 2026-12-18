import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/server/access";
import { digest } from "@/server/http";
import { start } from "workflow/api";
import { investigateRun } from "@/workflows/incident";
import { assertSameOrigin, failure } from "@/server/http";
import {
  abortRun,
  assertNotExpired,
  claimOperation,
  ownedRun,
} from "@/server/store";
import { ApiError, requireLive } from "@/server/config";
export const runtime = "nodejs";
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
    if (stored.run.phase === "escalated" || stored.run.phase === "expired")
      throw new ApiError(
        409,
        "This live session has ended. Its report remains available.",
        "RUN_ENDED",
      );
    if (!stored.run.baseline?.passed || !stored.sandboxId)
      throw new ApiError(
        409,
        "The healthy baseline is still being measured. Please wait.",
        "BASELINE_PENDING",
      );
    if (await claimOperation(id, "injection-start")) {
      try {
        await start(investigateRun, [id]);
      } catch {
        await abortRun(
          id,
          "The incident workflow could not start. No recovery is claimed, and the live slot was released.",
        );
        throw new ApiError(
          503,
          "The live workflow could not start. Please use the guided lab.",
          "WORKFLOW_UNAVAILABLE",
        );
      }
    }
    return NextResponse.json({ run: stored.run }, { status: 202 });
  } catch (error) {
    return failure(error);
  }
}
