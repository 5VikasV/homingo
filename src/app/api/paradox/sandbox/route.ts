import { z } from "zod";
import { boundedJson } from "@/server/connected/http";
import {
  IsolationError,
  authorizeIsolation,
  isolationConfig,
  isolationReadiness,
} from "@/server/paradox/config";
import { IsolationQuota } from "@/server/paradox/quota";
import { N8nIsolationQuotaStore } from "@/server/paradox/store";
import { performIsolatedVerification } from "@/server/paradox/service";
import {
  requireUser,
  reserveAccess,
  finishAccess,
  saveAccessResult,
  readAccessResult,
} from "@/server/access";
import { ApiError } from "@/server/config";
import { PARADOX_VERSION } from "@/lib/paradox/engine";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

const input = z
  .object({
    scenario: z.enum(["payments", "cache"]),
    seed: z.number().int().min(0).max(0xffffffff),
  })
  .strict();
const json = (value: unknown, status = 200) =>
  Response.json(value, {
    status,
    headers: {
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
function failure(error: unknown) {
  if (error instanceof IsolationError || error instanceof ApiError)
    return json({ error: error.message, code: error.code }, error.status);
  if (
    error &&
    typeof error === "object" &&
    "status" in error &&
    typeof error.status === "number" &&
    error.status >= 400 &&
    error.status < 500
  )
    return json(
      {
        error:
          "Send a supported incident and unsigned 32-bit seed as a small JSON request.",
        code: "INVALID_INPUT",
      },
      error.status,
    );
  return json(
    {
      error:
        "Isolated verification could not finish. No passing provider result was recorded.",
      code: "ISOLATION_UNAVAILABLE",
    },
    502,
  );
}

export async function GET() {
  const config = isolationConfig();
  const readiness = isolationReadiness(config);
  if (!readiness.configured) return json(readiness);
  try {
    const quota = await new IsolationQuota(
      new N8nIsolationQuotaStore(config),
    ).summary();
    return json({ ...readiness, quota });
  } catch {
    return json({
      ...readiness,
      ready: false,
      reason:
        "Isolated verification storage could not confirm its execution allowance.",
    });
  }
}

export async function POST(request: Request) {
  let reservationId: string | undefined;
  try {
    const user = await requireUser(request);
    const config = isolationConfig();
    authorizeIsolation(request, config);
    const parsed = input.safeParse(await boundedJson(request));
    if (!parsed.success)
      throw new IsolationError(
        400,
        "INVALID_INPUT",
        "Choose payments or customer pricing and an unsigned 32-bit seed. Uploaded code and arbitrary URLs are not accepted.",
      );
    const reservation = await reserveAccess({
      userId: user.id,
      resource: "sandbox",
      key: `${parsed.data.scenario}:${parsed.data.seed}:${PARADOX_VERSION}`,
    });
    if (reservation.reused) {
      const result = await readAccessResult(reservation.id);
      if (result) return json(result);
      throw new ApiError(
        409,
        "This isolated attempt is already reserved. Its result remains pending or failed.",
        "ISOLATION_ALREADY_RESERVED",
      );
    }
    reservationId = reservation.id;
    const result = await performIsolatedVerification(
      parsed.data.scenario,
      parsed.data.seed,
      config,
    );
    await saveAccessResult(reservation.id, result);
    await finishAccess(reservation.id, "completed");
    return json(result);
  } catch (error) {
    if (reservationId)
      await finishAccess(reservationId, "failed").catch(() => undefined);
    return failure(error);
  }
}
