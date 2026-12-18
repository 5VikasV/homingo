import {
  assertConnectedOrigin,
  requireConnected,
} from "@/server/connected/config";
import {
  boundedJson,
  connectedFailure,
  connectedJson,
  parseInvestigationInput,
} from "@/server/connected/http";
import { connectedService } from "@/server/connected/runtime";
import { requireUser } from "@/server/access";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(request: Request) {
  try {
    const user = await requireUser(request);
    const config = requireConnected();
    assertConnectedOrigin(request, config);
    const { scenario, seed } = parseInvestigationInput(
      await boundedJson(request),
    );
    const result = await connectedService(config).create(
      scenario,
      seed,
      user.id,
    );
    return connectedJson(
      {
        ...result,
        canCancel:
          result.investigation.ownerId === user.id &&
          !["completed", "cancelled", "failed"].includes(
            result.investigation.status,
          ),
      },
      202,
    );
  } catch (error) {
    return connectedFailure(error);
  }
}

export async function GET(request: Request) {
  try {
    const user = await requireUser(request);
    const config = requireConnected();
    return connectedJson({
      investigations: await connectedService(config).list(user.id),
    });
  } catch (error) {
    return connectedFailure(error);
  }
}
