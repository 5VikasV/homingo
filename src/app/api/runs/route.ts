import { NextRequest, NextResponse } from "next/server";
import { start } from "workflow/api";
import { bootstrapRun } from "@/workflows/incident";
import { ApiError, requireLive } from "@/server/config";
import { abortRun, createRun } from "@/server/store";
import {
  requireUser,
  reserveAccess,
  finishAccess,
  bindReservationRun,
} from "@/server/access";
import {
  assertSameOrigin,
  digest,
  failure,
  jsonBody,
  runInput,
} from "@/server/http";

export const runtime = "nodejs";
export const maxDuration = 60;
export async function POST(request: NextRequest) {
  let reservationId: string | undefined;
  try {
    const user = await requireUser(request);
    assertSameOrigin(request);
    requireLive();
    const input = await jsonBody(request, runInput);
    const seed = input.seed ?? Math.floor(Math.random() * 2_000_000_000) + 1;
    const reservation = await reserveAccess({
      userId: user.id,
      resource: "ai",
      key: `legacy:${input.scenario}:${seed}`,
    });
    if (reservation.reused)
      throw new ApiError(
        409,
        "This live attempt is already reserved. Open its retained run.",
        "RUN_ALREADY_RESERVED",
      );
    reservationId = reservation.id;
    const created = await createRun(input.scenario, seed, digest(user.id));
    await bindReservationRun(reservation.id, created.run.id, user.id, "legacy");
    let run = created.run;
    try {
      await start(bootstrapRun, [run.id]);
    } catch {
      run = await abortRun(
        run.id,
        "The durable live workflow could not be started. The quota slot was released; use the guided lab or try later.",
      );
    }
    const response = NextResponse.json(
      {
        run,
        shareToken: created.share,
        ...(run.error
          ? { error: run.error, code: "WORKFLOW_UNAVAILABLE" }
          : {}),
      },
      {
        status: run.error ? 503 : 201,
        headers: { "cache-control": "no-store" },
      },
    );
    return response;
  } catch (error) {
    if (reservationId)
      await finishAccess(reservationId, "failed").catch(() => undefined);
    return failure(error);
  }
}
