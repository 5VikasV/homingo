import { z } from "zod";
import { CONTRACT_IDS } from "@/lib/ai-repair/types";
import { AI_LIMITS, AiRepairError } from "./config";
import { assertValidationExamples } from "@/lib/ai-repair/validation-examples";
const jsonValue: z.ZodType<import("@/lib/ai-repair/types").JsonValue> = z.lazy(
  () =>
    z.union([
      z.null(),
      z.boolean(),
      z.number().finite(),
      z.string().max(8192),
      z.array(jsonValue).max(128),
      z.record(z.string().max(128), jsonValue),
    ]),
);
export const aiInputSchema = z
  .object({
    contractId: z.enum(CONTRACT_IDS),
    source: z.string().min(20).max(AI_LIMITS.sourceBytes),
    description: z.string().max(1600).optional(),
    examples: z
      .array(
        z.object({ input: jsonValue, expected: jsonValue.optional() }).strict(),
      )
      .max(16)
      .optional(),
    relations: z
      .array(z.enum(["equal", "retry-idempotency", "order-independent"]))
      .max(3)
      .optional(),
    validationExamples: z
      .array(z.object({ input: jsonValue, expected: jsonValue }).strict())
      .min(1)
      .max(8)
      .optional(),
  })
  .strict();
export async function parseAiInput(request: Request) {
  if (
    !request.headers
      .get("content-type")
      ?.toLowerCase()
      .startsWith("application/json")
  )
    throw new AiRepairError(415, "Send a JSON repair target.", "JSON_REQUIRED");
  const reader = request.body?.getReader();
  if (!reader)
    throw new AiRepairError(400, "This request needs a repair target.");
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.length;
      if (length > AI_LIMITS.payloadBytes) {
        await reader.cancel();
        throw new AiRepairError(
          413,
          "The repair target exceeds 64 KiB.",
          "BODY_TOO_LARGE",
        );
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const raw = new Uint8Array(length);
  let at = 0;
  for (const c of chunks) {
    raw.set(c, at);
    at += c.length;
  }
  let value: unknown;
  try {
    value = JSON.parse(new TextDecoder().decode(raw));
  } catch {
    throw new AiRepairError(
      400,
      "The repair target is not valid JSON.",
      "INVALID_INPUT",
    );
  }
  const stack: [unknown, number][] = [[value, 0]];
  let nodes = 0;
  while (stack.length) {
    const [item, depth] = stack.pop()!;
    if (depth > 12 || ++nodes > 6000)
      throw new AiRepairError(
        400,
        "Repair examples exceed the JSON depth or item bound.",
        "JSON_TOO_COMPLEX",
      );
    if (item && typeof item === "object")
      for (const child of Object.values(item)) stack.push([child, depth + 1]);
  }
  const serialized = JSON.stringify(value);
  if (
    /(?:sk-(?:proj-)?[A-Za-z0-9_-]{30,}|github_pat_[A-Za-z0-9_]{30,}|-----BEGIN [A-Z ]*PRIVATE KEY-----)/.test(
      serialized,
    ) ||
    Object.entries(process.env).some(
      ([key, val]) =>
        /(?:KEY|TOKEN|SECRET|PASSWORD|DATABASE_URL)$/.test(key) &&
        val &&
        val.length >= 16 &&
        serialized.includes(val),
    )
  )
    throw new AiRepairError(
      400,
      "Remove credentials from the submitted source or examples before continuing.",
      "CREDENTIAL_IN_INPUT",
    );
  const parsed = aiInputSchema.safeParse(value);
  if (!parsed.success)
    throw new AiRepairError(
      400,
      "Provide a supported contract, JavaScript source and bounded JSON examples.",
      "INVALID_INPUT",
    );
  if (
    new TextEncoder().encode(parsed.data.source).length > AI_LIMITS.sourceBytes
  )
    throw new AiRepairError(413, "Source exceeds 24 KiB.");
  if (
    parsed.data.contractId === "custom-json" &&
    (!parsed.data.examples?.length ||
      parsed.data.examples.some((e) => e.expected === undefined) ||
      !parsed.data.relations?.length)
  )
    throw new AiRepairError(
      400,
      "Custom JSON targets need expected outputs and at least one declared relationship.",
      "CUSTOM_CONTRACT_REQUIRED",
    );
  try {
    assertValidationExamples(parsed.data);
  } catch (error) {
    throw new AiRepairError(
      400,
      (error as Error).message,
      "CUSTOM_VALIDATION_REQUIRED",
    );
  }
  return parsed.data;
}
export function idempotencyKey(request: Request) {
  const key = request.headers.get("idempotency-key");
  if (!key || !/^[a-f0-9-]{36}$/i.test(key))
    throw new AiRepairError(
      400,
      "Include a UUID Idempotency-Key for this investigation.",
      "IDEMPOTENCY_REQUIRED",
    );
  return key;
}
export function assertAiOrigin(request: Request) {
  const origin = request.headers.get("origin");
  const self = new URL(request.url).origin;
  if (
    !origin ||
    ![self, process.env.APP_URL, process.env.BETTER_AUTH_URL].includes(origin)
  )
    throw new AiRepairError(
      403,
      "Start this operation from NIGHTSHIFT.",
      "ORIGIN_REJECTED",
    );
}
export function aiJson(value: unknown, status = 200) {
  return Response.json(value, {
    status,
    headers: {
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
export function aiFailure(error: unknown) {
  if (
    error &&
    typeof error === "object" &&
    "status" in error &&
    typeof error.status === "number"
  )
    return aiJson(
      {
        error:
          error instanceof Error
            ? error.message
            : "The request could not complete.",
        code: "code" in error ? error.code : "REQUEST_FAILED",
      },
      error.status,
    );
  return aiJson(
    {
      error: "Live repair could not finish. No verified result was inferred.",
      code: "AI_REPAIR_FAILED",
    },
    500,
  );
}
