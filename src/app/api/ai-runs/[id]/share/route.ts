import { randomBytes } from "node:crypto";
import { requireUser } from "@/server/access";
import { aiStore } from "@/server/ai-repair/runtime";
import { digest } from "@/server/ai-repair/service";
import { aiFailure, aiJson, assertAiOrigin } from "@/server/ai-repair/http";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
type C = { params: Promise<{ id: string }> };
export async function POST(request: Request, { params }: C) {
  try {
    const user = await requireUser(request);
    assertAiOrigin(request);
    const { id } = await params;
    const token = randomBytes(32).toString("base64url");
    await aiStore.share(id, user.id, digest(token));
    const origin = process.env.APP_URL ?? new URL(request.url).origin;
    return aiJson(
      {
        url: origin + "/share/ai/" + token,
        expiresInDays: 7,
        scope: "read-only-source-and-evidence",
      },
      201,
    );
  } catch (e) {
    return aiFailure(e);
  }
}
export async function DELETE(request: Request, { params }: C) {
  try {
    const user = await requireUser(request);
    assertAiOrigin(request);
    await aiStore.revokeShares((await params).id, user.id);
    return aiJson({ revoked: true });
  } catch (e) {
    return aiFailure(e);
  }
}
