import { aiReadiness } from "@/server/ai-repair/config";
import { aiJson } from "@/server/ai-repair/http";
import { publishedProofUrl } from "@/server/ai-repair/published-proof";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET() {
  const readiness = aiReadiness(),
    proof = await publishedProofUrl();
  return aiJson({
    ...readiness,
    ...(proof ? { publishedProofUrl: proof } : {}),
  });
}
