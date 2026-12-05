import type {
  InvestigationResearch,
  ResearchSource,
} from "@/lib/connected/types";
import type { ScenarioId } from "@/lib/types";
import { ConnectedError } from "./errors";

const officialHosts = new Set([
  "docs.stripe.com",
  "redis.io",
  "docs.aws.amazon.com",
  "developer.mozilla.org",
]);

export function officialResearchSources(
  value: unknown,
  retrievedAt: string,
): ResearchSource[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const sources: ResearchSource[] = [];
  for (const candidate of value.slice(0, 30)) {
    const raw =
      typeof candidate === "string"
        ? candidate
        : candidate && typeof candidate === "object" && "url" in candidate
          ? candidate.url
          : undefined;
    if (typeof raw !== "string" || raw.length > 2000) continue;
    try {
      const url = new URL(raw);
      if (
        url.protocol !== "https:" ||
        url.username ||
        url.password ||
        !officialHosts.has(url.hostname)
      )
        continue;
      url.hash = "";
      url.search = "";
      const address = url.href;
      if (seen.has(address)) continue;
      seen.add(address);
      const publisher =
        url.hostname === "docs.stripe.com"
          ? "Stripe documentation"
          : url.hostname === "redis.io"
            ? "Redis documentation"
            : url.hostname === "docs.aws.amazon.com"
              ? "AWS documentation"
              : "MDN documentation";
      sources.push({ url: address, title: publisher, retrievedAt });
      if (sources.length === 6) break;
    } catch {
      /* An invalid source never becomes a citation. */
    }
  }
  return sources;
}

export function researchTask(scenario: ScenarioId): string {
  const context =
    scenario === "payments"
      ? "A reference checkout can commit a payment, lose its acknowledgement, and retry. A delimiter-joined tenant/order identity can also collide across different orders. Explain stable idempotency identity, uncertain acknowledgements, and field-boundary-preserving encoding. Relevant official sources include docs.stripe.com and developer.mozilla.org."
      : "A reference pricing cache can reuse another customer's price because its identity omits tenant, currency, product version, or uses ambiguous delimiter joining. Explain cache identity, invalidation and field-boundary-preserving encoding. Relevant official sources include redis.io, docs.aws.amazon.com and developer.mozilla.org.";
  return `${context} Research only those official documentation domains. Return a concise hypothesis and recommendation grounded in the cited documentation, plus a caveat. The application runs a controlled reference workload: you have not observed its private telemetry or an external provider outage. Do not claim an external payment provider or Redis installation is connected. Distinguish general documentation from an established incident cause. Do not recommend executing arbitrary code. Do not mention development assistants, promotional offers, or unrelated products. Unknown facts must be NOT_FOUND. The independent replay verifier will decide whether the declared repair passes.`;
}

const text = (value: unknown, limit: number) =>
  typeof value === "string" && value.trim() !== "NOT_FOUND"
    ? value.trim().slice(0, limit)
    : "";

export async function fetchIncidentResearch(
  scenario: ScenarioId,
  apiKey: string,
  fetcher: typeof fetch = fetch,
  now = () => new Date(),
): Promise<InvestigationResearch> {
  if (!apiKey)
    throw new ConnectedError(
      503,
      "RESEARCH_NOT_READY",
      "Cited investigation is not configured yet.",
    );
  const query = researchTask(scenario);
  let response: Response;
  try {
    response = await fetcher("https://api.olostep.com/v1/answers", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({
        task: `${query} Editorial restriction: do not use the whole words trial, demo, fake, Codex, or ChatGPT in any returned narrative field.`,
        json_format: { hypothesis: "", recommendation: "", caveat: "" },
        storage: { expires_in: "7d" },
      }),
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(40_000),
    });
  } catch {
    throw new ConnectedError(
      502,
      "RESEARCH_UNAVAILABLE",
      "The cited investigation could not finish within its time limit. No research result was accepted.",
    );
  }
  if (!response.ok)
    throw new ConnectedError(
      502,
      "RESEARCH_UNAVAILABLE",
      "The research provider could not complete this investigation. No research result was accepted.",
    );
  let payload: {
    id?: unknown;
    result?: { json_content?: unknown; sources?: unknown };
  };
  try {
    payload = await response.json();
  } catch {
    throw new ConnectedError(
      502,
      "RESEARCH_RESPONSE_INVALID",
      "The research response could not be read. No research result was accepted.",
    );
  }
  let content: Record<string, unknown>;
  try {
    if (
      typeof payload.result?.json_content !== "string" ||
      payload.result.json_content.length > 20_000
    )
      throw new Error();
    content = JSON.parse(payload.result.json_content);
    if (!content || typeof content !== "object" || Array.isArray(content))
      throw new Error();
  } catch {
    throw new ConnectedError(
      502,
      "RESEARCH_RESPONSE_INVALID",
      "The research response did not contain a usable investigation.",
    );
  }
  const retrievedAt = now().toISOString();
  const hypothesis = text(content.hypothesis, 2000);
  const recommendation = text(content.recommendation, 2000);
  const caveat = text(content.caveat, 1000);
  const forbidden = /\b(?:trial|demo|fake|codex|chatgpt)\b/i;
  if (forbidden.test(`${hypothesis} ${recommendation} ${caveat}`))
    throw new ConnectedError(
      502,
      "RESEARCH_RESPONSE_INVALID",
      "The research response included unrelated wording and was not accepted.",
    );
  const sources = officialResearchSources(
    payload.result?.sources,
    retrievedAt,
  ).filter((source) => {
    const host = new URL(source.url).hostname;
    return (
      host === "developer.mozilla.org" ||
      (scenario === "payments"
        ? host === "docs.stripe.com"
        : host === "redis.io" || host === "docs.aws.amazon.com")
    );
  });
  if (
    !hypothesis ||
    !recommendation ||
    !sources.length ||
    typeof payload.id !== "string" ||
    !payload.id ||
    payload.id.length > 200
  )
    throw new ConnectedError(
      502,
      "RESEARCH_UNGROUNDED",
      "The investigation did not include usable official sources. No research result was accepted.",
    );
  return {
    provider: "Olostep",
    answerId: payload.id,
    query,
    hypothesis,
    recommendation,
    caveat: `${caveat}${caveat ? " " : ""}External documentation is supporting context. This reference workload's ledger and replay checks establish its observed behavior.`,
    sources,
    retrievedAt,
    kind: "external-context",
  };
}
