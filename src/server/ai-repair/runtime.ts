import { randomUUID } from "node:crypto";
import { AiRunStore } from "./store";
import { AiRepairService, newAiRun, publicAiRun, digest } from "./service";
import { finishAccess, reserveAccess } from "../access";
import { AiRepairError } from "./config";
import type { AiRepairInput } from "@/lib/ai-repair/run-types";
import { assertValidationExamples } from "@/lib/ai-repair/validation-examples";
export const aiStore = new AiRunStore();
export const aiService = new AiRepairService({
  store: aiStore,
  finish: finishAccess,
});
export async function startAiRun(
  input: AiRepairInput,
  userId: string,
  key: string,
) {
  try {
    assertValidationExamples(input);
  } catch (error) {
    throw new AiRepairError(
      400,
      (error as Error).message,
      "CUSTOM_VALIDATION_REQUIRED",
    );
  }
  const runId = randomUUID();
  const reserved = await reserveAccess({ userId, resource: "ai", key, runId });
  if (reserved.reused) {
    if (!reserved.runId)
      throw new AiRepairError(
        409,
        "The original start is still being prepared.",
        "START_PENDING",
      );
    const record = await aiStore.read(reserved.runId, userId);
    if (record.private.inputHash !== digest(JSON.stringify(input)))
      throw new AiRepairError(
        409,
        "An Idempotency-Key cannot be reused for a different target.",
        "IDEMPOTENCY_CONFLICT",
      );
    return { run: publicAiRun(record), reused: true };
  }
  let record;
  try {
    record = newAiRun(input, runId, userId, reserved.id);
    record.private.inputHash = digest(JSON.stringify(input));
    await aiStore.create(record);
    const target = new URL(process.env.N8N_AI_WEBHOOK_URL!);
    const origin = new URL(process.env.N8N_BASE_URL!);
    if (
      target.origin !== origin.origin ||
      target.protocol !== "https:" ||
      target.username ||
      target.password ||
      target.search ||
      target.hash ||
      !target.pathname.startsWith("/webhook/")
    )
      throw new Error("Workflow origin is invalid.");
    const response = await fetch(target, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-nightshift-secret": process.env.N8N_WEBHOOK_SECRET!,
      },
      body: JSON.stringify({ runId, action: "prepare", revision: 0 }),
      redirect: "error",
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) throw new Error("Workflow start failed.");
    return { run: publicAiRun(record), reused: false };
  } catch {
    await aiStore
      .terminate(
        runId,
        "failed",
        "The workflow did not accept this investigation. No repair was claimed.",
      )
      .catch(() => undefined);
    await finishAccess(reserved.id, "failed");
    throw new AiRepairError(
      502,
      "The AI investigation workflow could not be started.",
      "AI_WORKFLOW_UNAVAILABLE",
    );
  }
}
