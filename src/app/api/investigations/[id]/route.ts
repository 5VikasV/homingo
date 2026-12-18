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
  parseInvestigationId,
} from "@/server/connected/http";
import { connectedService } from "@/server/connected/runtime";
import { ConnectedError } from "@/server/connected/errors";
import {
  requireUser,
  requireRunOwner,
  PUBLISHED_INVESTIGATION_IDS,
} from "@/server/access";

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
    const internal = request.headers.has("x-nightshift-secret");
    const user =
      internal || PUBLISHED_INVESTIGATION_IDS.has(id)
        ? null
        : await requireUser(request);
    if (user) await requireRunOwner(id, user.id);
    const investigation = await connectedService(config).get(id);
    if (
      !internal &&
      !(
        PUBLISHED_INVESTIGATION_IDS.has(id) &&
        investigation.status === "completed" &&
        !investigation.ownerId
      ) &&
      (!user || investigation.ownerId !== user.id)
    )
      throw new ConnectedError(
        404,
        "INVESTIGATION_NOT_FOUND",
        "This investigation could not be found.",
      );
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
        Boolean(user && investigation.ownerId === user.id),
    });
  } catch (error) {
    return connectedFailure(error);
  }
}

export async function DELETE(request: Request, context: Context) {
  try {
    const user = await requireUser(request);
    const config = requireConnected();
    assertConnectedOrigin(request, config);
    const id = parseInvestigationId((await context.params).id);
    await requireRunOwner(id, user.id);
    const existing = await connectedService(config).get(id);
    if (existing.ownerId !== user.id)
      throw new ConnectedError(
        404,
        "INVESTIGATION_NOT_FOUND",
        "This investigation could not be found.",
      );
    return connectedJson({
      investigation: await connectedService(config).cancel(id),
    });
  } catch (error) {
    return connectedFailure(error);
  }
}
