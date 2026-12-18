import { aiStore } from "@/server/ai-repair/runtime";
import { digest, publicAiRun } from "@/server/ai-repair/service";
import { aiFailure, aiJson } from "@/server/ai-repair/http";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ token: string }> },
) {
  try {
    const { token } = await params;
    if (!/^[A-Za-z0-9_-]{43}$/.test(token))
      return aiJson({ error: "Published proof not found." }, 404);
    return aiJson({
      run: publicAiRun(await aiStore.shared(digest(token))),
      scope: "read-only",
    });
  } catch (e) {
    return aiFailure(e);
  }
}
