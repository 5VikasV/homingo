import { expect, test, type Page } from "@playwright/test";
import type {
  AiRepairReadiness,
  AiRepairRun,
} from "../src/lib/ai-repair/run-types";

const readiness: AiRepairReadiness = {
  configured: true,
  enabled: true,
  ready: true,
  authConfigured: true,
  reason: "AI repair is ready.",
  model: "configured-test-model",
  checks: [{ name: "Model provider", ready: true, detail: "Configured" }],
  limits: {
    modelAttempts: 6,
    revisions: 2,
    perRunUsd: 0.08,
    totalUsd: 2,
    sourceBytes: 32768,
  },
};
function accountResponse(authenticated: boolean) {
  return authenticated
    ? {
        user: {
          id: "owner-a",
          name: "Test Engineer",
          email: "engineer@example.test",
          emailVerified: false,
          image: null,
          createdAt: "2026-12-18T00:00:00.000Z",
          updatedAt: "2026-12-18T00:00:00.000Z",
        },
        session: {
          id: "session-a",
          userId: "owner-a",
          token: "interface-session-only",
          createdAt: "2026-12-18T00:00:00.000Z",
          updatedAt: "2026-12-18T00:00:00.000Z",
          expiresAt: "2099-01-01T00:00:00.000Z",
        },
      }
    : null;
}
async function session(page: Page, authenticated = false) {
  await page.route("**/api/auth/get-session**", (route) =>
    route.fulfill({ json: accountResponse(authenticated) }),
  );
  await page.route("**/api/access", (route) =>
    route.fulfill({
      json: {
        user: accountResponse(authenticated)?.user ?? null,
        approved: authenticated,
        authMethod: "email-password",
        configured: true,
        usage: authenticated
          ? {
              limits: { ai: 2, connected: 3, sandbox: 1 },
              used: { ai: 0, connected: 0, sandbox: 0 },
              remaining: { ai: 2, connected: 3, sandbox: 1 },
              active: null,
            }
          : null,
      },
    }),
  );
}

test("AI entry keeps the editor usable and refuses provider work without configuration or sign-in", async ({
  page,
}) => {
  await session(page);
  await page.route("**/api/ai-runs/status", (route) =>
    route.fulfill({
      json: {
        ...readiness,
        ready: false,
        configured: false,
        authConfigured: false,
        checks: [
          {
            name: "Email account database",
            ready: false,
            detail: "Server configuration is missing",
          },
          {
            name: "Model provider",
            ready: false,
            detail: "Server configuration is missing",
          },
        ],
      },
    }),
  );
  await page.goto("/workspace");
  await expect(page.getByTestId("ai-repair-workspace")).toBeVisible();
  await expect(page.getByTestId("ai-mode")).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(page.getByTestId("ai-repair-unavailable")).toContainText(
    "Email account database",
  );
  await expect(
    page.getByRole("button", { name: "Sign in with email" }),
  ).toBeDisabled();
  await expect(page.getByTestId("start-ai-repair")).toBeDisabled();
  await expect(page.getByTestId("ai-source")).toBeEditable();
  await page.getByTestId("ai-contract").selectOption("refunds");
  await expect(page.getByTestId("ai-source")).toContainText("handle");
  await page.getByTestId("ai-contract").selectOption("custom-json");
  await expect(
    page.getByRole("group", { name: "Declared input relationships" }),
  ).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => document.fonts.ready);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 1,
    ),
  ).toBe(true);
  await page.screenshot({
    path: "artifacts/qa/ai-repair-phone.png",
    fullPage: true,
  });
  await page
    .getByRole("tab", { name: "Checkout workspace", exact: true })
    .click();
  await expect(page.getByTestId("workspace-phase")).toContainText(
    "Ready to investigate",
  );
});

test("an unsigned visitor can inspect an owner-published proof without starting an investigation", async ({
  page,
}) => {
  await session(page);
  let published = true;
  await page.route("**/api/ai-runs/status", (route) =>
    route.fulfill({
      json: {
        ...readiness,
        ...(published
          ? {
              publishedProofUrl: new URL(
                `/share/ai/${"p".repeat(43)}`,
                route.request().url(),
              ).href,
            }
          : {}),
      },
    }),
  );
  await page.goto("/workspace");
  const proof = page.getByRole("link", {
    name: "Inspect a verified repair",
    exact: true,
  });
  await expect(proof).toBeVisible();
  await expect(proof).toHaveAttribute(
    "href",
    new RegExp(`/share/ai/${"p".repeat(43)}$`),
  );
  await expect(page.getByTestId("start-ai-repair")).toBeDisabled();
  published = false;
  await page.reload();
  await expect(proof).toHaveCount(0);
});

test("custom source and relationships reach the authenticated API and a mismatched receipt never earns a verified headline", async ({
  page,
}) => {
  await session(page, true);
  await page.route("**/api/ai-runs/status", (route) =>
    route.fulfill({ json: readiness }),
  );
  let submitted: Record<string, unknown> | null = null;
  const hash = "a".repeat(64),
    wrongHash = "b".repeat(64),
    at = "2026-12-18T00:00:00.000Z";
  const run: AiRepairRun = {
    version: 1,
    id: "550e8400-e29b-41d4-a716-446655440000",
    contractId: "custom-json",
    status: "verified",
    currentStage: "complete",
    createdAt: at,
    updatedAt: at,
    description: "",
    originalSource: "export async function handle(event) { return event; }",
    examples: [{ input: { items: [3, 1, 2] }, expected: { total: 6 } }],
    relations: ["order-independent"],
    events: [
      {
        id: "event-1",
        at,
        kind: "candidate",
        title: "Candidate source submitted",
        detail:
          "The model submitted an independently executable source module.",
      },
    ],
    candidates: [
      {
        id: "candidate-1",
        createdAt: at,
        source:
          "export async function handle(event) { return { total: event.items.reduce((sum, item) => sum + item, 0) }; }",
        sourceHash: hash,
        rationale: "Sum the submitted values.",
        evidenceIds: ["example-1"],
      },
    ],
    modelAttempts: [],
    experiments: [],
    providerEvidence: "observed",
    scope: "Declared custom examples and relationships",
    usage: { spentMicros: 0, remainingMicros: 80000, attempts: 1 },
    finalVerification: {
      passed: true,
      complete: true,
      testsPassed: 1,
      testsFailed: 0,
      testsTotal: 1,
      checks: [],
      sourceHash: wrongHash,
      installedSourceHash: wrongHash,
      fixtureHash: hash,
      provider: "Vercel Sandbox",
      durationMs: 4,
      execution: {
        sourceHash: wrongHash,
        installedSourceHash: wrongHash,
        fixtureHash: hash,
        executionProvider: "Vercel Sandbox",
        results: [],
        passed: true,
        durationMs: 4,
        receipt: {
          provider: "Vercel Sandbox",
          sandboxId: "interface-case",
          sourceHash: wrongHash,
          installedSourceHash: wrongHash,
          fixtureHash: hash,
          runnerHash: hash,
          runtimeVersion: "interface-check",
          exitCode: 0,
          completed: true,
          startedAt: at,
          completedAt: at,
        },
      },
    },
  };
  await page.route("**/api/ai-runs", async (route) => {
    if (route.request().method() === "GET")
      return route.fulfill({ json: { runs: [] } });
    submitted = route.request().postDataJSON();
    expect(route.request().headers()["idempotency-key"]).toMatch(
      /^[0-9a-f-]{36}$/,
    );
    return route.fulfill({ status: 201, json: { run, reused: false } });
  });
  await page.goto("/workspace?view=ai");
  await expect(page.getByTestId("ai-account")).toContainText("Test Engineer");
  await page.getByTestId("ai-contract").selectOption("custom-json");
  await page.getByTestId("ai-source").fill(run.originalSource);
  await page
    .getByRole("checkbox", {
      name: "Reordering input items preserves the result",
    })
    .uncheck();
  await page.getByTestId("start-ai-repair").click();
  await expect(
    page.getByTestId("ai-repair-workspace").getByRole("alert"),
  ).toContainText("Declare at least one input relationship");
  expect(submitted).toBeNull();
  await page
    .getByRole("checkbox", {
      name: "Reordering input items preserves the result",
    })
    .check();
  await page.getByTestId("start-ai-repair").click();
  await expect(page.getByTestId("ai-repair-run")).toContainText(
    "Verification receipt needs review",
  );
  await expect(
    page.getByRole("button", { name: "Create public proof link", exact: true }),
  ).toHaveCount(0);
  expect(submitted).toMatchObject({
    contractId: "custom-json",
    source: run.originalSource,
    relations: ["order-independent"],
    validationExamples: [
      { input: { items: [8, -2, 3] }, expected: { total: 9 } },
    ],
  });
  await page
    .getByRole("tab", { name: "Source comparison", exact: true })
    .click();
  await expect(
    page.getByRole("tabpanel", { name: "Source comparison" }),
  ).toContainText(run.candidates[0].source);
  await page.getByRole("tab", { name: "Model requests", exact: true }).click();
  await expect(
    page.getByRole("tabpanel", { name: "Model requests" }),
  ).toContainText("No model response has been recorded yet");
});

test("email signup cannot spend provider allowance until an account-bound invitation is redeemed", async ({
  page,
}) => {
  let authenticated = false,
    approved = false,
    costlyCalls = 0,
    signupCalls = 0;
  const password = `interface-${crypto.randomUUID()}`;
  const invitation = crypto.randomUUID();
  await page.route("**/api/auth/get-session**", (route) =>
    route.fulfill({ json: accountResponse(authenticated) }),
  );
  await page.route("**/api/auth/sign-up/email", async (route) => {
    signupCalls += 1;
    expect(route.request().postDataJSON()).toMatchObject({
      name: "Test Engineer",
      email: "engineer@example.test",
      password,
    });
    authenticated = true;
    return route.fulfill({
      json: {
        token: "interface-session-only",
        user: accountResponse(true)!.user,
      },
    });
  });
  await page.route("**/api/auth/sign-out", (route) => {
    authenticated = false;
    return route.fulfill({ json: { success: true } });
  });
  await page.route("**/api/access", (route) =>
    route.fulfill({
      json: {
        user: accountResponse(authenticated)?.user ?? null,
        approved,
        configured: true,
        authMethod: "email-password",
        usage: approved
          ? {
              limits: { ai: 2, connected: 3, sandbox: 1 },
              used: { ai: 0, connected: 0, sandbox: 0 },
              remaining: { ai: 2, connected: 3, sandbox: 1 },
              active: null,
            }
          : null,
      },
    }),
  );
  await page.route("**/api/access/redeem", (route) => {
    expect(authenticated).toBe(true);
    expect(route.request().postDataJSON()).toEqual({ code: invitation });
    approved = true;
    return route.fulfill({ json: { approved: true } });
  });
  await page.route("**/api/ai-runs/status", (route) =>
    route.fulfill({ json: readiness }),
  );
  await page.route("**/api/ai-runs", (route) => {
    if (route.request().method() === "POST") costlyCalls += 1;
    return route.fulfill({ json: { runs: [] } });
  });
  await page.goto("/workspace?view=ai");
  const form = page.getByRole("region", { name: "Account sign-in" });
  await form
    .getByRole("button", { name: "Create account", exact: true })
    .click();
  await form.getByLabel("Name", { exact: true }).fill("Test Engineer");
  await form.getByLabel("Email address").fill("engineer@example.test");
  await form.getByLabel("Password", { exact: false }).fill(password);
  await form
    .getByRole("button", { name: "Create your account", exact: true })
    .click();
  await expect(page.getByTestId("ai-account")).toContainText(
    "Signed in as Test Engineer",
  );
  expect(signupCalls).toBe(1);
  await expect(page.getByTestId("ai-invitation")).toBeVisible();
  await expect(page.getByTestId("start-ai-repair")).toBeDisabled();
  expect(costlyCalls).toBe(0);
  await page.getByLabel("Invitation code").fill(invitation);
  await page
    .getByRole("button", { name: "Redeem invitation", exact: true })
    .click();
  await expect(page.getByTestId("ai-invitation")).toHaveCount(0);
  await expect(page.getByTestId("start-ai-repair")).toBeEnabled();
  await expect(page.getByLabel("Your remaining starts today")).toContainText(
    "AI repair",
  );
  await page
    .getByTestId("ai-source")
    .fill(
      "// private draft belonging to this account\nexport async function handle(event) { return event; }",
    );
  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await expect(page.getByTestId("ai-account")).toContainText(
    "Your repairs belong to your account.",
  );
  await expect(page.getByTestId("start-ai-repair")).toBeDisabled();
  await expect(page.getByTestId("ai-source")).not.toHaveValue(/private draft/);
  expect(costlyCalls).toBe(0);
});

function verifiedInterfaceRun(
  id: string,
  contractId: "payments" | "cache",
): AiRepairRun {
  const at = "2026-12-18T00:00:00.000Z",
    hash = (contractId === "payments" ? "a" : "b").repeat(64);
  const source = `export async function handle(event) { return { family: '${contractId}', value: event.value }; }`;
  const execution = {
    sourceHash: hash,
    installedSourceHash: hash,
    fixtureHash: hash,
    executionProvider: "Vercel Sandbox" as const,
    results: [
      {
        fixtureId: "interface-case",
        outputs: [{ ok: true }],
        trace: [],
        observations: {},
        durationMs: 2,
        checks: [
          {
            id: "business-rule",
            label: "Business rule",
            passed: true,
            detail: "Interface fixture only",
          },
        ],
        passed: true,
      },
    ],
    passed: true,
    durationMs: 2,
    receipt: {
      provider: "Vercel Sandbox" as const,
      sandboxId: `interface-${contractId}`,
      sourceHash: hash,
      installedSourceHash: hash,
      fixtureHash: hash,
      runnerHash: hash,
      runtimeVersion: "interface-check",
      exitCode: 0,
      completed: true,
      startedAt: at,
      completedAt: at,
    },
  };
  return {
    version: 1,
    id,
    contractId,
    status: "verified",
    currentStage: "complete",
    createdAt: at,
    updatedAt: at,
    description: "Interface-only proof-sharing fixture",
    originalSource: `export async function handle(event) { return { family: '${contractId}', wrong: true }; }`,
    examples: [],
    relations: [],
    events: [],
    experiments: [],
    candidates: [
      {
        id: `candidate-${contractId}`,
        createdAt: at,
        source,
        sourceHash: hash,
        rationale: "Recorded interface fixture.",
        evidenceIds: [],
      },
    ],
    modelAttempts: [
      {
        id: `request-${contractId}`,
        at,
        provider: "OpenAI",
        model: "interface-model",
        responseId: `interface-response-${contractId}`,
        inputTokens: 1,
        outputTokens: 1,
        reservedMicros: 1,
        chargedMicros: 1,
        status: "completed",
        toolActions: [],
      },
    ],
    finalVerification: {
      passed: true,
      complete: true,
      testsPassed: 1,
      testsFailed: 0,
      testsTotal: 1,
      checks: [
        {
          id: "business-rule",
          label: "Business rule",
          passed: true,
          detail: "Interface fixture only",
        },
      ],
      sourceHash: hash,
      installedSourceHash: hash,
      fixtureHash: hash,
      provider: "Vercel Sandbox",
      durationMs: 2,
      execution,
    },
    certification: { candidateHash: hash, fixtureHash: hash, committedAt: at },
    providerEvidence: "observed",
    scope: "Interface-only fixture",
    usage: { spentMicros: 1, remainingMicros: 79999, attempts: 1 },
  };
}

test("a verified proof is published only after an explicit click and can be revoked", async ({
  page,
}) => {
  await session(page, true);
  const run = verifiedInterfaceRun(
    "550e8400-e29b-41d4-a716-446655440001",
    "payments",
  );
  let creates = 0,
    revokes = 0;
  await page.route("**/api/ai-runs/status", (route) =>
    route.fulfill({ json: readiness }),
  );
  await page.route("**/api/ai-runs", (route) =>
    route.fulfill({ json: { runs: [run] } }),
  );
  await page.route(`**/api/ai-runs/${run.id}`, (route) =>
    route.fulfill({ json: { run } }),
  );
  await page.route(`**/api/ai-runs/${run.id}/share`, (route) => {
    if (route.request().method() === "DELETE") {
      revokes += 1;
      return route.fulfill({ json: { revoked: true } });
    }
    creates += 1;
    return route.fulfill({
      status: 201,
      json: {
        url: `https://nightshift.example/share/ai/${"a".repeat(43)}`,
        expiresInDays: 7,
        scope: "read-only-source-and-evidence",
      },
    });
  });
  await page.goto("/workspace?view=ai");
  await page.getByRole("button", { name: /Payment retry idempotency/ }).click();
  const share = page.getByTestId("ai-proof-sharing");
  await expect(share).toContainText(
    "Publishes submitted source and evidence for 7 days",
  );
  expect(creates).toBe(0);
  await expect(share.getByRole("link")).toHaveCount(0);
  await share
    .getByRole("button", { name: "Create public proof link", exact: true })
    .click();
  await expect(share.getByRole("link")).toHaveAttribute(
    "href",
    `https://nightshift.example/share/ai/${"a".repeat(43)}`,
  );
  expect(creates).toBe(1);
  await share
    .getByRole("button", { name: "Revoke public proof links", exact: true })
    .click();
  await expect(share.getByRole("link")).toHaveCount(0);
  await expect(share).toContainText("Public proof links revoked.");
  expect(revokes).toBe(1);
});

test("a late public-link response cannot appear on a different source investigation", async ({
  page,
}) => {
  await session(page, true);
  const first = verifiedInterfaceRun(
    "550e8400-e29b-41d4-a716-446655440002",
    "payments",
  );
  const second = verifiedInterfaceRun(
    "550e8400-e29b-41d4-a716-446655440003",
    "cache",
  );
  let release: () => void = () => undefined;
  let started: () => void = () => undefined;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  const startedRequest = new Promise<void>((resolve) => {
    started = resolve;
  });
  let secondCreates = 0;
  await page.route("**/api/ai-runs/status", (route) =>
    route.fulfill({ json: readiness }),
  );
  await page.route("**/api/ai-runs", (route) =>
    route.fulfill({ json: { runs: [first, second] } }),
  );
  await page.route(`**/api/ai-runs/${first.id}`, (route) =>
    route.fulfill({ json: { run: first } }),
  );
  await page.route(`**/api/ai-runs/${second.id}`, (route) =>
    route.fulfill({ json: { run: second } }),
  );
  await page.route(`**/api/ai-runs/${first.id}/share`, async (route) => {
    started();
    await held;
    await route
      .fulfill({
        status: 201,
        json: {
          url: `https://nightshift.example/share/ai/${"a".repeat(43)}`,
          expiresInDays: 7,
          scope: "read-only-source-and-evidence",
        },
      })
      .catch(() => undefined);
  });
  await page.route(`**/api/ai-runs/${second.id}/share`, (route) => {
    secondCreates += 1;
    return route.fulfill({
      status: 201,
      json: {
        url: `https://nightshift.example/share/ai/${"b".repeat(43)}`,
        expiresInDays: 7,
        scope: "read-only-source-and-evidence",
      },
    });
  });
  await page.goto("/workspace?view=ai");
  await page.getByRole("button", { name: /Payment retry idempotency/ }).click();
  await page
    .getByRole("button", { name: "Create public proof link", exact: true })
    .click();
  await startedRequest;
  await page.getByRole("button", { name: /Customer price isolation/ }).click();
  await expect(page.getByTestId("ai-repair-run")).toContainText(second.id);
  release();
  await expect(
    page.getByTestId("ai-proof-sharing").getByRole("link"),
  ).toHaveCount(0);
  await page
    .getByRole("button", { name: "Create public proof link", exact: true })
    .click();
  await expect(
    page.getByTestId("ai-proof-sharing").getByRole("link"),
  ).toHaveAttribute(
    "href",
    `https://nightshift.example/share/ai/${"b".repeat(43)}`,
  );
  expect(secondCreates).toBe(1);
});
