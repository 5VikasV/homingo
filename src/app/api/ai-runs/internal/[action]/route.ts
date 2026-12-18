import { z } from "zod";
import { authorizeInternal } from "@/server/connected/config";
import { boundedJson } from "@/server/connected/http";
import { aiFailure, aiJson } from "@/server/ai-repair/http";
import { aiService, aiStore } from "@/server/ai-repair/runtime";
import { finishAccess } from "@/server/access";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;
const input = z
  .object({
    runId: z.string().uuid(),
    revision: z.number().int().min(0).max(40),
    executionId: z
      .string()
      .regex(/^[A-Za-z0-9_-]{1,100}$/)
      .optional(),
  })
  .strict();
const actions = [
  "prepare",
  "baseline",
  "model",
  "inspect",
  "experiment",
  "patch",
  "freeze",
  "certify",
  "finalize",
] as const;
export async function POST(
  request: Request,
  { params }: { params: Promise<{ action: string }> },
) {
  try {
    authorizeInternal(request);
    const action = (await params).action;
    if (action === "fail") {
      const data = z
        .object({
          runId: z.string().uuid().optional(),
          executionId: z
            .string()
            .regex(/^[A-Za-z0-9_-]{1,100}$/)
            .optional(),
        })
        .strict()
        .parse(await boundedJson(request));
      const runId =
        data.runId ??
        (data.executionId
          ? (await aiStore.findByWorkflow(data.executionId)).run.id
          : undefined);
      if (!runId) throw new Error("Missing investigation identity");
      const record = await aiStore.terminate(
        runId,
        "failed",
        "The orchestration workflow stopped before verified completion.",
      );
      await aiService.stop(record);
      await finishAccess(record.reservationId, "failed");
      return aiJson({ runId, action: "done", status: "failed" });
    }
    const validated = z.enum(actions).parse(action);
    const body = input.parse(await boundedJson(request));
    if (body.executionId)
      await aiStore.rememberWorkflow(body.runId, body.executionId);
    return aiJson(
      await aiService.advance(body.runId, validated, body.revision),
    );
  } catch (e) {
    return aiFailure(e);
  }
}
