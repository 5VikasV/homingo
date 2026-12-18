import { requireUser } from "@/server/access";
import { aiFailure } from "@/server/ai-repair/http";
import { aiStore } from "@/server/ai-repair/runtime";
import { aiPassport } from "@/server/ai-repair/passport";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const user = await requireUser(request);
    const record = await aiStore.read((await params).id, user.id);
    const bytes = await aiPassport(record);
    return new Response(bytes, {
      headers: {
        "content-type": "application/zip",
        "content-disposition": `attachment; filename="nightshift-ai-repair-${record.run.id}.zip"`,
        "cache-control": "no-store",
        "x-content-type-options": "nosniff",
      },
    });
  } catch (e) {
    return aiFailure(e);
  }
}
