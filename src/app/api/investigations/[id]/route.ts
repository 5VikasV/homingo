import {
  assertConnectedOrigin,
  authorizeInternal,
  connectedConfig,
  requireConnected,
  requireConnectedConfiguration,
} from "@/server/connected/config";
import {
  connectedFailure,
  connectedJson,
  isInvestigationOwner,
  parseInvestigationId,
  requireInvestigationOwner,
} from "@/server/connected/http";
import { connectedService } from "@/server/connected/runtime";
import { ConnectedError } from "@/server/connected/errors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;
type Context = { params: Promise<{ id: string }> };

export async function GET(request: Request, context: Context) {
  try {
    const config = connectedConfig();
    if (request.headers.has("x-nightshift-secret")) {
      authorizeInternal(request, config);
      requireConnectedConfiguration(config);
    } else requireConnected(config);
    const id = parseInvestigationId((await context.params).id);
    const investigation = await connectedService(config).get(id);
    if (
      !request.headers.has("x-nightshift-secret") &&
      investigation.orchestration !== "n8n-cloud"
    )
      throw new ConnectedError(
        404,
        "INVESTIGATION_NOT_FOUND",
        "This investigation could not be found.",
      );
    return connectedJson({
      investigation,
      canCancel:
        !["completed", "failed", "cancelled"].includes(investigation.status) &&
        isInvestigationOwner(request, id, config),
    });
  } catch (error) {
    return connectedFailure(error);
  }
}

export async function DELETE(request: Request, context: Context) {
  try {
    const config = requireConnected();
    assertConnectedOrigin(request, config);
    const id = parseInvestigationId((await context.params).id);
    requireInvestigationOwner(request, id, config);
    return connectedJson({
      investigation: await connectedService(config).cancel(id),
    });
  } catch (error) {
    return connectedFailure(error);
  }
}
