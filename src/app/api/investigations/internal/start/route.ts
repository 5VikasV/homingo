import {
  authorizeInternal,
  requireConnectedConfiguration,
} from "@/server/connected/config";
import {
  boundedJson,
  connectedFailure,
  connectedJson,
  parseInvestigationInput,
} from "@/server/connected/http";
import { connectedService } from "@/server/connected/runtime";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Private canary entry point; public rollout may remain disabled during validation. */
export async function POST(request: Request) {
  try {
    const config = requireConnectedConfiguration();
    authorizeInternal(request, config);
    const { scenario, seed } = parseInvestigationInput(
      await boundedJson(request),
    );
    const result = await connectedService(config).create(scenario, seed);
    return connectedJson(
      { ...result, runId: result.id, canCancel: false },
      202,
    );
  } catch (error) {
    return connectedFailure(error);
  }
}
