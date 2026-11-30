import { describe, expect, it, vi } from "vitest";
import { readiness } from "../src/server/config";
import {
  validateSource,
  sourceDigest,
  SERVICE_SOURCE,
} from "../src/server/sandbox";
import { getSources } from "../src/lib/scenarios";
import {
  digest,
  equalSecret,
  assertSameOrigin,
  owner,
} from "../src/server/http";
import { NextRequest } from "next/server";
import { markdownReport } from "../src/server/report";

describe("Live capability boundaries", () => {
  it("never advertises live mode without actual environment configuration", () => {
    vi.stubEnv("GROQ_API_KEY", "");
    vi.stubEnv("DATABASE_URL", "");
    vi.stubEnv("NIGHTSHIFT_LIVE_ENABLED", "");
    expect(readiness().live).toBe(false);
    expect(
      readiness().checks.find((check) => check.name === "Model")?.ready,
    ).toBe(false);
    vi.unstubAllEnvs();
  });
  it("keeps live operations disabled until the infrastructure smoke marker is explicitly enabled", () => {
    vi.stubEnv("GROQ_API_KEY", "test-only");
    vi.stubEnv("DATABASE_URL", "test-only");
    vi.stubEnv("VERCEL_OIDC_TOKEN", "test-only");
    vi.stubEnv("APP_URL", "https://nightshift.example");
    vi.stubEnv("NIGHTSHIFT_LIVE_ENABLED", "true");
    vi.stubEnv("NIGHTSHIFT_LIVE_SMOKE_PASSED", "false");
    expect(readiness().live).toBe(false);
    expect(
      readiness().checks.find((check) => check.name === "Live smoke test")
        ?.ready,
    ).toBe(false);
    vi.unstubAllEnvs();
  });
  it("requires both same-origin mutation requests and a valid ownership cookie", () => {
    const origin = "https://nightshift.example";
    const valid = new NextRequest(`${origin}/api/runs`, {
      method: "POST",
      headers: { origin, cookie: `nightshift_session=${"a".repeat(64)}` },
    });
    expect(() => assertSameOrigin(valid)).not.toThrow();
    expect(owner(valid)).toBe(digest("a".repeat(64)));
    expect(() =>
      assertSameOrigin(
        new NextRequest(`${origin}/api/runs`, {
          method: "POST",
          headers: { origin: "https://other.example" },
        }),
      ),
    ).toThrow();
    expect(() =>
      assertSameOrigin(
        new NextRequest(`${origin}/api/runs`, { method: "POST" }),
      ),
    ).toThrow();
    expect(() => owner(new NextRequest(`${origin}/api/runs`))).toThrow();
  });
  it("accepts both policy interfaces and binds a candidate to its actual bytes", () => {
    for (const scenario of ["payments", "cache"] as const) {
      const source = getSources(scenario).after;
      expect(validateSource(source, scenario)).toBe(sourceDigest(source));
      expect(sourceDigest(source)).not.toBe(sourceDigest(source + "\n"));
    }
  });
  it("rejects runtime capabilities and interface replacement", () => {
    expect(() =>
      validateSource(
        getSources("payments").after + "\nprocess.exit(0)",
        "payments",
      ),
    ).toThrow();
    expect(() =>
      validateSource(
        "export const unrelated = true; // no policy module",
        "payments",
      ),
    ).toThrow();
    expect(() =>
      validateSource(
        getSources("cache").after + "\nfetch('https://example.com')",
        "cache",
      ),
    ).toThrow();
  });
  it("rejects constructor escapes, extra module statements, mutation and runaway code", () => {
    const valid = getSources("payments").after;
    const expression = valid.replace(
      "JSON.stringify([tenant, orderId])",
      "({}).constructor.constructor('return this')()",
    );
    expect(() => validateSource(expression, "payments")).toThrow();
    expect(() =>
      validateSource(valid + "\nwhile(true) {}", "payments"),
    ).toThrow();
    expect(() =>
      validateSource(
        valid.replace(
          "return JSON.stringify([tenant, orderId]);",
          "tenant = 'other'; return orderId;",
        ),
        "payments",
      ),
    ).toThrow();
    expect(() =>
      validateSource(
        valid.replace(
          "return JSON.stringify([tenant, orderId]);",
          "return `key:${({}).constructor}`;",
        ),
        "payments",
      ),
    ).toThrow();
    expect(() =>
      validateSource(
        valid.replace("maxAttempts: 3", "get maxAttempts() { return 3; }"),
        "payments",
      ),
    ).toThrow();
  });
  it("permits safe alternative key encodings and cache mitigation", () => {
    const valid = getSources("payments").after;
    expect(() =>
      validateSource(
        valid.replace(
          "JSON.stringify([tenant, orderId])",
          "[tenant, orderId].join(':')",
        ),
        "payments",
      ),
    ).not.toThrow();
    expect(() =>
      validateSource(
        valid.replace(
          "JSON.stringify([tenant, orderId])",
          "tenant + ':' + orderId",
        ),
        "payments",
      ),
    ).not.toThrow();
    expect(() =>
      validateSource(
        getSources("cache").before.replace(
          "cacheEnabled: true",
          "cacheEnabled: false",
        ),
        "cache",
      ),
    ).not.toThrow();
  });
  it("compares ownership hashes without accepting prefixes", () => {
    const value = digest("session");
    expect(equalSecret(value, digest("session"))).toBe(true);
    expect(equalSecret(value, digest("other"))).toBe(false);
    expect(equalSecret(value, value.slice(0, 2))).toBe(false);
  });
  it("keeps verifier and ledger authority out of the runtime harness", () => {
    expect(SERVICE_SOURCE).not.toContain("DATABASE_URL");
    expect(SERVICE_SOURCE).not.toContain("GROQ_API_KEY");
    expect(SERVICE_SOURCE).not.toContain("ns_charges");
  });
});
