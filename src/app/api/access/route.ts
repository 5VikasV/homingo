import { authReadiness } from "@/server/auth";
import {
  accessSummary,
  getAccessUser,
  isApprovedAccount,
} from "@/server/access";
import { failure } from "@/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET(request: Request) {
  try {
    const user = await getAccessUser(request);
    const approved = user ? await isApprovedAccount(user.id) : false;
    return Response.json(
      {
        user,
        approved,
        ...authReadiness(),
        usage: user && approved ? await accessSummary(user.id) : null,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return failure(error);
  }
}
