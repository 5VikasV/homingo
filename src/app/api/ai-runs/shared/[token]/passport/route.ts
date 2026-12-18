import { aiStore } from "@/server/ai-repair/runtime";
import { digest } from "@/server/ai-repair/service";
import { aiFailure, aiJson } from "@/server/ai-repair/http";
import { aiPassport } from "@/server/ai-repair/passport";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ token: string }> },
) {
  try {
    const { token } = await params;
    if (!/^[A-Za-z0-9_-]{43}$/.test(token))
      return aiJson({ error: "Published proof not found." }, 404);
    const record = await aiStore.shared(digest(token));
    return new Response(await aiPassport(record), {
      headers: {
        "content-type": "application/zip",
        "content-disposition": `attachment; filename="nightshift-ai-proof-${record.run.id}.zip"`,
        "cache-control": "no-store",
      },
    });
  } catch (e) {
    return aiFailure(e);
  }
}
