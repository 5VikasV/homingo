import { z } from "zod";
import { requireAccount } from "@/server/access";
import { boundedJson, connectedFailure } from "@/server/connected/http";
import { redeemAccessInvitation } from "@/server/invitations";
import { ApiError } from "@/server/config";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const input = z.object({ code: z.string().min(1).max(128) }).strict();
export async function POST(request: Request) {
  try {
    const user = await requireAccount(request);
    const origin = request.headers.get("origin");
    if (!origin || origin !== new URL(request.url).origin)
      throw new ApiError(
        403,
        "Redeem invitations from the NIGHTSHIFT website.",
        "ORIGIN_REJECTED",
      );
    const parsed = input.safeParse(await boundedJson(request));
    if (!parsed.success)
      throw new ApiError(
        400,
        "Supply only the invitation code.",
        "INVALID_INPUT",
      );
    await redeemAccessInvitation(user, parsed.data.code.trim());
    return Response.json(
      { approved: true },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return connectedFailure(error);
  }
}
