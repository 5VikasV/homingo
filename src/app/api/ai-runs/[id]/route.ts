import { requireUser, finishAccess } from "@/server/access";
import { aiFailure, aiJson, assertAiOrigin } from "@/server/ai-repair/http";
import { aiStore, aiService } from "@/server/ai-repair/runtime";
import { publicAiRun } from "@/server/ai-repair/service";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;
type Context = { params: Promise<{ id: string }> };
export async function GET(request: Request, context: Context) {
  try {
    const user = await requireUser(request);
    const { id } = await context.params;
    const record = await aiStore.read(id, user.id);
    record.run.modelAttempts = await aiStore.attempts(id);
    const spent = record.run.modelAttempts.reduce(
      (n, a) => n + a.chargedMicros,
      0,
    );
    record.run.usage = {
      attempts: record.run.modelAttempts.length,
      spentMicros: spent,
      remainingMicros: Math.max(0, 200000 - spent),
    };
    return aiJson({ run: publicAiRun(record) });
  } catch (e) {
    return aiFailure(e);
  }
}
export async function DELETE(request: Request, context: Context) {
  try {
    const user = await requireUser(request);
    assertAiOrigin(request);
    const { id } = await context.params;
    const record = await aiStore.terminate(
      id,
      "cancelled",
      "The account owner stopped this investigation. Later results will not be accepted.",
      user.id,
    );
    await aiService.stop(record);
    await finishAccess(record.reservationId, "cancelled");
    return aiJson({ run: publicAiRun(record) });
  } catch (e) {
    return aiFailure(e);
  }
}
