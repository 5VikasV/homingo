import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/server/access";
import { digest } from "@/server/http";
import { failure } from "@/server/http";
import { ownedRun } from "@/server/store";
export const runtime = "nodejs";
export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const user = await requireUser(request);
    const { id } = await context.params;
    const { run } = await ownedRun(id, digest(user.id));
    return NextResponse.json(
      { run },
      { headers: { "cache-control": "no-store" } },
    );
  } catch (error) {
    return failure(error);
  }
}
