import { requireUser } from "@/server/access";
import { requireAiConfiguration } from "@/server/ai-repair/config";
import {
  aiFailure,
  aiJson,
  assertAiOrigin,
  idempotencyKey,
  parseAiInput,
} from "@/server/ai-repair/http";
import { aiStore, startAiRun } from "@/server/ai-repair/runtime";
import { initialFixtures, publicAiRun } from "@/server/ai-repair/service";
import { validateSource, validateFixtures } from "@/server/ai-repair/executor";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;
export async function POST(request: Request) {
  try {
    const user = await requireUser(request);
    assertAiOrigin(request);
    requireAiConfiguration();
    const input = await parseAiInput(request);
    validateSource(input.source);
    validateFixtures(input.contractId, initialFixtures(input));
    return aiJson(
      await startAiRun(input, user.id, idempotencyKey(request)),
      202,
    );
  } catch (e) {
    return aiFailure(e);
  }
}
export async function GET(request: Request) {
  try {
    const user = await requireUser(request);
    return aiJson({ runs: (await aiStore.list(user.id)).map(publicAiRun) });
  } catch (e) {
    return aiFailure(e);
  }
}
