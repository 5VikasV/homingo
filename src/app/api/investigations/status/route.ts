import { connectedReadiness } from "@/server/connected/config";
import { connectedJson } from "@/server/connected/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET() {
  return connectedJson(connectedReadiness());
}
