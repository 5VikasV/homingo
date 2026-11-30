import { NextRequest, NextResponse } from "next/server";
import { start } from "workflow/api";
import { bootstrapRun } from "@/workflows/incident";
import { requireLive } from "@/server/config";
import { abortRun, createRun } from "@/server/store";
import {
  assertSameOrigin,
  digest,
  failure,
  jsonBody,
  OWNER_COOKIE,
  runInput,
  secret,
} from "@/server/http";

export const runtime = "nodejs";
export const maxDuration = 60;
export async function POST(request: NextRequest) {
  try {
    assertSameOrigin(request);
    requireLive();
    const input = await jsonBody(request, runInput);
    const existing = request.cookies.get(OWNER_COOKIE)?.value;
    const token =
      existing && /^[a-f0-9]{64}$/.test(existing) ? existing : secret();
    const created = await createRun(
      input.scenario,
      input.seed ?? Math.floor(Math.random() * 2_000_000_000) + 1,
      digest(token),
    );
    let run = created.run;
    try {
      await start(bootstrapRun, [run.id]);
    } catch {
      run = await abortRun(
        run.id,
        "The durable live workflow could not be started. The quota slot was released; use the guided lab or try later.",
      );
    }
    const response = NextResponse.json(
      {
        run,
        shareToken: created.share,
        ...(run.error
          ? { error: run.error, code: "WORKFLOW_UNAVAILABLE" }
          : {}),
      },
      {
        status: run.error ? 503 : 201,
        headers: { "cache-control": "no-store" },
      },
    );
    response.cookies.set(OWNER_COOKIE, token, {
      httpOnly: true,
      secure: request.nextUrl.protocol === "https:",
      sameSite: "strict",
      path: "/",
      maxAge: 60 * 60 * 24,
    });
    return response;
  } catch (error) {
    return failure(error);
  }
}
