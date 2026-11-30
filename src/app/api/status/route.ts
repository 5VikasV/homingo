import { NextResponse } from "next/server";
import { readiness } from "@/server/config";
export const dynamic = "force-dynamic";
export async function GET() {
  return NextResponse.json(readiness(), {
    headers: { "cache-control": "no-store" },
  });
}
