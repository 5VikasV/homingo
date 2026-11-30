import { NextRequest, NextResponse } from "next/server";
import { owner, failure } from "@/server/http";
import { ownedRun } from "@/server/store";
export const runtime = "nodejs";
export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await context.params;
    const { run } = await ownedRun(id, owner(request));
    return NextResponse.json(
      { run },
      { headers: { "cache-control": "no-store" } },
    );
  } catch (error) {
    return failure(error);
  }
}
