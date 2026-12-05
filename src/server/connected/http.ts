import { createHmac } from "node:crypto";
import { z } from "zod";
import { CONNECTED_STEPS } from "@/lib/connected/types";
import { connectedConfig, equalSecret, type ConnectedConfig } from "./config";
import { ConnectedError, publicConnectedError } from "./errors";

const input = z
  .object({
    scenario: z.enum(["payments", "cache"]),
    seed: z.number().int().min(0).max(0xffffffff),
  })
  .strict();
const callback = z.object({ runId: z.string().uuid() }).strict();
const identifier = z.string().uuid();

export async function boundedJson(request: Request): Promise<unknown> {
  if (
    !request.headers
      .get("content-type")
      ?.toLowerCase()
      .startsWith("application/json")
  )
    throw new ConnectedError(
      415,
      "JSON_REQUIRED",
      "Send this request as JSON.",
    );
  const reader = request.body?.getReader();
  if (!reader)
    throw new ConnectedError(
      400,
      "INVALID_INPUT",
      "This request needs a JSON body.",
    );
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      length += value.length;
      if (length > 2048) {
        await reader.cancel();
        throw new ConnectedError(
          413,
          "BODY_TOO_LARGE",
          "This request is too large.",
        );
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  try {
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw new ConnectedError(
      400,
      "INVALID_INPUT",
      "This request is not valid JSON.",
    );
  }
}

export const parseInvestigationInput = (value: unknown) => {
  const parsed = input.safeParse(value);
  if (!parsed.success)
    throw new ConnectedError(
      400,
      "INVALID_INPUT",
      "Choose a supported incident and an unsigned 32-bit seed.",
    );
  return parsed.data;
};
export const parseCallback = (value: unknown) => {
  const parsed = callback.safeParse(value);
  if (!parsed.success)
    throw new ConnectedError(
      400,
      "INVALID_INPUT",
      "The workflow callback needs a valid investigation identifier.",
    );
  return parsed.data;
};
export const parseInvestigationId = (id: string) => {
  if (!identifier.safeParse(id).success)
    throw new ConnectedError(
      400,
      "INVALID_INPUT",
      "This investigation identifier is not valid.",
    );
  return id;
};
export function parseStep(step: string) {
  const parsed = z.enum(CONNECTED_STEPS).safeParse(step);
  if (!parsed.success)
    throw new ConnectedError(
      404,
      "STAGE_NOT_FOUND",
      "This workflow step does not exist.",
    );
  return parsed.data;
}

export function connectedJson(
  value: unknown,
  status = 200,
  headers: HeadersInit = {},
) {
  return Response.json(value, {
    status,
    headers: {
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      ...headers,
    },
  });
}
export function connectedFailure(error: unknown) {
  const response = publicConnectedError(error);
  return connectedJson(response.body, response.status);
}

const ownerToken = (id: string, config: ConnectedConfig) =>
  createHmac("sha256", config.webhookSecret)
    .update(`nightshift-connected-owner:${id}`)
    .digest("base64url");
export function investigationOwnerCookie(
  id: string,
  config = connectedConfig(),
) {
  return `nightshift_run_${id}=${ownerToken(id, config)}; Path=/api/investigations; HttpOnly; SameSite=Lax; Max-Age=86400${config.appOrigin.startsWith("https:") ? "; Secure" : ""}`;
}
export function requireInvestigationOwner(
  request: Request,
  id: string,
  config = connectedConfig(),
) {
  if (!isInvestigationOwner(request, id, config))
    throw new ConnectedError(
      403,
      "OWNER_REQUIRED",
      "Only the browser that started this investigation can stop it.",
    );
}
export function isInvestigationOwner(
  request: Request,
  id: string,
  config = connectedConfig(),
) {
  const value =
    request.headers
      .get("cookie")
      ?.split(";")
      .map((part) => part.trim())
      .find((part) => part.startsWith(`nightshift_run_${id}=`))
      ?.split("=")
      .slice(1)
      .join("=") ?? null;
  return equalSecret(value, ownerToken(id, config));
}
