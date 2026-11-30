import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { ApiError } from "./config";

export const OWNER_COOKIE = "nightshift_session";
export const digest = (value: string) =>
  createHash("sha256").update(value).digest("hex");
export const secret = () => randomBytes(32).toString("hex");
export function equalSecret(a: string, b: string) {
  return (
    a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b))
  );
}
export function owner(request: NextRequest) {
  const token = request.cookies.get(OWNER_COOKIE)?.value;
  if (!token || !/^[a-f0-9]{64}$/.test(token))
    throw new ApiError(
      401,
      "Start a new session to access this live run.",
      "SESSION_REQUIRED",
    );
  return digest(token);
}
export function assertSameOrigin(request: NextRequest) {
  const origin = request.headers.get("origin");
  if (!origin || origin !== request.nextUrl.origin)
    throw new ApiError(
      403,
      "This action must come from the NIGHTSHIFT workspace.",
      "ORIGIN_MISMATCH",
    );
}
export async function jsonBody<T extends z.ZodType>(
  request: NextRequest,
  schema: T,
): Promise<z.infer<T>> {
  if (Number(request.headers.get("content-length") || 0) > 16_384)
    throw new ApiError(413, "Request is too large.");
  const raw = await request.text();
  if (raw.length > 16_384) throw new ApiError(413, "Request is too large.");
  try {
    return schema.parse(raw ? JSON.parse(raw) : {});
  } catch {
    throw new ApiError(
      400,
      "The request contains invalid fields.",
      "INVALID_INPUT",
    );
  }
}
export function failure(error: unknown) {
  if (error instanceof ApiError)
    return NextResponse.json(
      { error: error.message, code: error.code },
      { status: error.status },
    );
  console.error(
    "NIGHTSHIFT server operation failed",
    error instanceof Error ? error.name : "UnknownError",
  );
  return NextResponse.json(
    {
      error:
        "The live operation could not complete. Your guided lab remains available.",
      code: "SERVER_ERROR",
    },
    { status: 500 },
  );
}
export const runInput = z
  .object({
    scenario: z.enum(["payments", "cache"]),
    seed: z.number().int().min(1).max(2_147_483_647).optional(),
  })
  .strict();
export const actionInput = z
  .object({
    key: z
      .string()
      .regex(/^[a-zA-Z0-9_-]{8,80}$/)
      .optional(),
  })
  .strict();
