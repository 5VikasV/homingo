import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/server/access";
import { digest } from "@/server/http";
import { failure } from "@/server/http";
import { ownedRun } from "@/server/store";
import { ApiError } from "@/server/config";
export const runtime = "nodejs";
export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const user = await requireUser(request);
    const { id } = await context.params,
      { run } = await ownedRun(id, digest(user.id));
    const cursor = Number(request.nextUrl.searchParams.get("after") || 0);
    if (!Number.isInteger(cursor) || cursor < 0)
      throw new ApiError(400, "Invalid event cursor.");
    return NextResponse.json(
      {
        events: run.events.slice(cursor),
        nextCursor: run.events.length,
        phase: run.phase,
      },
      { headers: { "cache-control": "no-store" } },
    );
  } catch (error) {
    return failure(error);
  }
}
