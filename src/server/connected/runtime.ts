import { connectedConfig, type ConnectedConfig } from "./config";
import { ConnectedError } from "./errors";
import { fetchIncidentResearch } from "./research";
import { N8nInvestigationStore } from "./store";
import { createInvestigationService } from "./service";
import type { ConnectedInvestigation } from "@/lib/connected/types";

export async function triggerInvestigation(
  record: ConnectedInvestigation,
  config: ConnectedConfig,
  fetcher: typeof fetch = fetch,
): Promise<void> {
  let response: Response;
  try {
    response = await fetcher(config.webhookUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-nightshift-secret": config.webhookSecret,
        Accept: "application/json",
      },
      body: JSON.stringify({ runId: record.id }),
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    throw new ConnectedError(
      502,
      "WORKFLOW_UNAVAILABLE",
      "The connected workflow could not be started.",
    );
  }
  if (!response.ok)
    throw new ConnectedError(
      502,
      "WORKFLOW_UNAVAILABLE",
      "The connected workflow did not accept this investigation.",
    );
}

export function connectedService(config = connectedConfig()) {
  return createInvestigationService({
    store: new N8nInvestigationStore(config),
    research: (scenario) => fetchIncidentResearch(scenario, config.olostepKey),
    trigger: (record) => triggerInvestigation(record, config),
  });
}
