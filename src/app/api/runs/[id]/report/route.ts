import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/server/access";
import { digest, equalSecret, failure } from "@/server/http";
import { readRun, ownedRun } from "@/server/store";
import { ApiError } from "@/server/config";
import { markdownReport } from "@/server/report";
export const runtime = "nodejs";
export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await context.params;
    const share = request.nextUrl.searchParams.get("share");
    const user = share ? null : await requireUser(request);
    const stored = share
      ? await readRun(id)
      : await ownedRun(id, digest(user!.id));
    if (share && !equalSecret(digest(share), stored.shareHash))
      throw new ApiError(404, "Report not found.");
    const markdown = request.nextUrl.searchParams.get("format") === "markdown";
    return new NextResponse(
      markdown
        ? markdownReport(stored.run)
        : JSON.stringify({ reportVersion: 1, run: stored.run }, null, 2),
      {
        headers: {
          "content-type": markdown
            ? "text/markdown; charset=utf-8"
            : "application/json",
          "content-disposition": `attachment; filename="nightshift-${id}.${markdown ? "md" : "json"}"`,
          "cache-control": "no-store",
        },
      },
    );
  } catch (error) {
    return failure(error);
  }
}
