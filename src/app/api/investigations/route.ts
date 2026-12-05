import {
  assertConnectedOrigin,
  requireConnected,
} from "@/server/connected/config";
import {
  boundedJson,
  connectedFailure,
  connectedJson,
  investigationOwnerCookie,
  isInvestigationOwner,
  parseInvestigationInput,
} from "@/server/connected/http";
import { connectedService } from "@/server/connected/runtime";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(request: Request) {
  try {
    const config = requireConnected();
    assertConnectedOrigin(request, config);
    const { scenario, seed } = parseInvestigationInput(
      await boundedJson(request),
    );
    const result = await connectedService(config).create(scenario, seed);
    return connectedJson(
      {
        ...result,
        canCancel:
          !result.reused || isInvestigationOwner(request, result.id, config),
      },
      202,
      result.reused
        ? {}
        : { "Set-Cookie": investigationOwnerCookie(result.id, config) },
    );
  } catch (error) {
    return connectedFailure(error);
  }
}

export async function GET() {
  try {
    const config = requireConnected();
    return connectedJson({
      investigations: await connectedService(config).list(),
    });
  } catch (error) {
    return connectedFailure(error);
  }
}
