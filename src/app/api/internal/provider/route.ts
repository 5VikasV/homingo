import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { jsonBody, failure } from "@/server/http";
import { providerOperation } from "@/server/provider";
import { ApiError, requireLive } from "@/server/config";
export const runtime = "nodejs";
export const maxDuration = 30;
const inputSchema = z
  .object({
    branchId: z.string().regex(/^b[a-f0-9]{32}$/),
    caseId: z.string().min(1).max(120),
    key: z.string().min(1).max(512).optional(),
  })
  .strict();
export async function POST(request: NextRequest) {
  try {
    requireLive();
    const bearer = request.headers
      .get("authorization")
      ?.replace(/^Bearer /, "");
    if (!bearer || !/^[a-f0-9]{64}$/.test(bearer))
      throw new ApiError(401, "A branch capability is required.");
    const input = await jsonBody(request, inputSchema),
      result = await providerOperation(input, bearer);
    if (result.delayMs)
      await new Promise((resolve) => setTimeout(resolve, result.delayMs));
    return NextResponse.json(result.body, {
      status: result.status,
      headers: { "cache-control": "no-store" },
    });
  } catch (error) {
    return failure(error);
  }
}
