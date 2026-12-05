import { runtimeFor } from "./runtime-registry";
import type { PolicySpec, ReplayResult, WorkloadSuite } from "./types";

export async function sha256(value: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(value),
  );
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

export async function evaluateWorkload(
  suite: WorkloadSuite,
  policy: PolicySpec,
  runtimeVersion?: string,
): Promise<ReplayResult> {
  const runtime = runtimeFor(runtimeVersion);
  const result = runtime.evaluate(suite, policy);
  result.sourceHash = await sha256(runtime.policySource(policy));
  return result;
}
