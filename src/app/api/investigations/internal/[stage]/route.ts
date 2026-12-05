import {
  authorizeInternal,
  requireConnectedConfiguration,
} from "@/server/connected/config";
import {
  boundedJson,
  connectedFailure,
  connectedJson,
  parseCallback,
  parseStep,
} from "@/server/connected/http";
import { connectedService } from "@/server/connected/runtime";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(
  request: Request,
  context: { params: Promise<{ stage: string }> },
) {
  try {
    const config = requireConnectedConfiguration();
    authorizeInternal(request, config);
    const stage = parseStep((await context.params).stage);
    const { runId } = parseCallback(await boundedJson(request));
    const investigation = await connectedService(config).advance(runId, stage);
    return connectedJson({
      runId,
      status: investigation.status,
      stage: investigation.stage,
      investigation,
    });
  } catch (error) {
    return connectedFailure(error);
  }
}
