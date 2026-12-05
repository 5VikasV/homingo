import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { RUNTIME_VERSION } from "../public/replay-runtime.mjs";
import type {
  ConnectedInvestigation,
  ConnectedReadiness,
  ConnectedStage,
  ConnectedStatus,
} from "../src/lib/connected/types";
import { evaluateWorkload } from "../src/lib/verification/evaluate";
import { policyFor } from "../src/lib/verification/policies";
import { makeOrdinarySuite } from "../src/lib/verification/suites";
import {
  minimizeFailureCore,
  runCampaignCore,
} from "../src/lib/verification/campaign-core";

const runId = "3c3befd3-c9f2-4f60-a202-a49774202b94";
const at = "2026-12-05T10:00:00.000Z";
const unwantedCopy = /\b(?:trial|demo|fake|codex|chatgpt)\b/i;
const ready: ConnectedReadiness = {
  configured: true,
  enabled: true,
  ready: true,
  reason: "Connected investigation is available.",
  providers: { n8n: true, olostep: true },
};

let complete: ConnectedInvestigation;

test.beforeAll(async () => {
  const suite = makeOrdinarySuite("payments", 1842);
  const candidate = policyFor("payments", "candidate");
  const repaired = policyFor("payments", "strengthened");
  const candidateCampaign = await runCampaignCore("payments", 1842, candidate);
  const failure = candidateCampaign.cells.find((cell) => !cell.result.passed);
  if (!failure)
    throw new Error("The fixture must contain a surviving failure.");
  const witness = await minimizeFailureCore(failure.suite, candidate, repaired);
  complete = {
    ...record("complete", "completed"),
    research: {
      provider: "Olostep",
      answerId: "answer-connected-browser-fixture",
      query:
        "Document the ambiguity of retrying a payment after a lost acknowledgement.",
      hypothesis:
        "A lost acknowledgement can leave a charge committed before a retry begins.",
      recommendation:
        "Keep a stable operation identity and verify the scoped ledger outcome.",
      caveat:
        "External documentation explains the mechanism; the reference records establish this incident's outcome.",
      sources: [
        {
          url: "https://docs.stripe.com/error-low-level",
          title: "Stripe advanced error handling",
          retrievedAt: at,
        },
      ],
      retrievedAt: at,
      kind: "external-context",
    },
    incident: await evaluateWorkload(suite, policyFor("payments", "broken")),
    candidate: await evaluateWorkload(suite, candidate),
    candidateCampaign,
    witness,
    verification: await evaluateWorkload(suite, repaired),
    strengthenedCampaign: await runCampaignCore("payments", 1842, repaired),
  };
});

function record(
  stage: ConnectedStage,
  status: ConnectedStatus,
): ConnectedInvestigation {
  return {
    version: 1,
    id: runId,
    scenario: "payments",
    seed: 1842,
    stage,
    status,
    createdAt: at,
    updatedAt: at,
    runtimeVersion: RUNTIME_VERSION,
    orchestration: "n8n-cloud",
    events: [
      {
        id: `event-${stage}`,
        at,
        stage,
        status:
          status === "completed"
            ? "completed"
            : status === "failed"
              ? "failed"
              : "started",
        label:
          stage === "complete" ? "Reference repair verified" : `Stage ${stage}`,
        detail: "Observed progress from the stored workflow record.",
      },
    ],
  };
}

async function openWorkspace(page: Page) {
  await page.goto("/workspace?scenario=payments&start=incident");
  await page.getByTestId("connected-mode").click();
  await expect(page.getByTestId("connected-investigation")).toBeVisible();
}

async function cleanCopy(page: Page) {
  expect(await page.locator("body").innerText()).not.toMatch(unwantedCopy);
  expect(await page.title()).not.toMatch(unwantedCopy);
}

async function noOverflow(page: Page) {
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 1,
    ),
  ).toBe(true);
}

test("connected investigation follows stored progress and exports the checked reference proof", async ({
  page,
}) => {
  let current = record("queued", "queued");
  let starts = 0;
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route("**/api/investigations**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/status")) return route.fulfill({ json: ready });
    if (route.request().method() === "POST") {
      starts++;
      expect(route.request().postDataJSON()).toMatchObject({
        scenario: "payments",
        seed: 1842,
      });
      return route.fulfill({
        status: 202,
        json: { id: runId, reused: false, investigation: current },
      });
    }
    return route.fulfill({ json: { investigation: current } });
  });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await openWorkspace(page);
  await expect(page.getByTestId("workspace-phase")).toContainText(
    "Failure detected",
  );
  await page.getByTestId("connected-start").click();
  await expect(page.getByTestId("connected-stage")).toHaveAttribute(
    "data-status",
    "queued",
  );
  await expect(page.getByTestId("connected-proof")).toHaveAttribute(
    "data-verified",
    "false",
  );
  current = {
    ...record("challenge", "running"),
    research: complete.research,
    incident: complete.incident,
  };
  await expect(page.getByTestId("connected-stage")).toHaveAttribute(
    "data-stage",
    "challenge",
  );
  await expect(
    page.getByTestId("connected-sources").getByRole("link"),
  ).toHaveAttribute("href", "https://docs.stripe.com/error-low-level");
  await expect(page.getByTestId("connected-research")).toContainText(
    complete.research!.hypothesis,
  );
  await expect(page.getByTestId("connected-proof")).toHaveAttribute(
    "data-verified",
    "false",
  );
  current = complete;
  await expect(page.getByTestId("connected-stage")).toHaveAttribute(
    "data-status",
    "completed",
  );
  await expect(page.getByTestId("connected-proof")).toContainText(
    /32\s*\/\s*32/,
  );
  await expect(page.getByTestId("connected-proof")).toContainText(
    /2 requests/i,
  );
  await expect(page.getByTestId("workspace-phase")).toContainText(
    "Failure detected",
  );
  await cleanCopy(page);
  await noOverflow(page);
  await page.getByTestId("connected-investigation").scrollIntoViewIfNeeded();
  await page.screenshot({
    path: "artifacts/qa/connected-interface-completed.png",
    fullPage: true,
  });
  const [regression] = await Promise.all([
    page.waitForEvent("download"),
    page.getByTestId("connected-regression").click(),
  ]);
  const regressionPath = test.info().outputPath(regression.suggestedFilename());
  await regression.saveAs(regressionPath);
  const node = spawnSync(process.execPath, ["--test", regressionPath], {
    encoding: "utf8",
    timeout: 10000,
  });
  expect(node.status, node.stdout + node.stderr).toBe(0);
  await page.getByTestId("connected-receipt").click();
  const [receipt] = await Promise.all([
    page.waitForEvent("download"),
    page.getByTestId("connected-download-receipt").click(),
  ]);
  const content = await readFile((await receipt.path())!, "utf8");
  expect(content).toContain(runId);
  expect(content).toContain("docs.stripe.com");
  expect(content).not.toMatch(unwantedCopy);
  await page.keyboard.press("Escape");
  await page.reload();
  await expect(page.getByTestId("connected-stage")).toHaveAttribute(
    "data-status",
    "completed",
  );
  await expect(page.getByTestId("connected-proof")).toContainText(
    /32\s*\/\s*32/,
  );
  expect(starts).toBe(1);
  await page.getByTestId("checkout-mode").click();
  await expect(page.getByTestId("workspace-phase")).toContainText(
    "Failure detected",
  );
  expect(errors).toEqual([]);
});

test("unavailable connected accounts leave the browser investigation usable", async ({
  page,
}) => {
  await page.route("**/api/investigations/status", (route) =>
    route.fulfill({
      json: {
        configured: false,
        enabled: false,
        ready: false,
        reason: "Connected investigation is not configured.",
        providers: { n8n: false, olostep: false },
      } satisfies ConnectedReadiness,
    }),
  );
  await openWorkspace(page);
  await expect(page.getByTestId("connected-start")).toBeDisabled();
  await page.getByTestId("checkout-mode").click();
  await page.getByTestId("find-repair").click();
  await expect(page.getByTestId("workspace-phase")).toContainText(
    "Initial checks passed",
  );
  await cleanCopy(page);
});

test("a failed or malformed connected result cannot display verified recovery", async ({
  page,
}) => {
  let current: ConnectedInvestigation = {
    ...record("research", "failed"),
    error: "The research provider could not complete this investigation.",
  };
  await page.route("**/api/investigations**", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/status")) return route.fulfill({ json: ready });
    if (route.request().method() === "POST")
      return route.fulfill({
        status: 202,
        json: { id: runId, reused: false, investigation: current },
      });
    return route.fulfill({ json: { investigation: current } });
  });
  await openWorkspace(page);
  await page.getByTestId("connected-start").click();
  await expect(page.getByTestId("connected-stage")).toHaveAttribute(
    "data-status",
    "failed",
  );
  await expect(page.getByTestId("connected-investigation")).toContainText(
    current.error!,
  );
  await expect(page.getByTestId("connected-proof")).toHaveAttribute(
    "data-verified",
    "false",
  );
  current = structuredClone(complete);
  current.strengthenedCampaign!.cells[0].result.passed = false;
  await page.reload();
  await expect(page.getByTestId("connected-stage")).toBeVisible();
  await expect(page.getByTestId("connected-proof")).toHaveAttribute(
    "data-verified",
    "false",
  );
  await expect(page.getByTestId("connected-regression")).toBeDisabled();
  current = { ...complete, orchestration: "server-canary" };
  await page.reload();
  await expect(page.getByTestId("connected-stage")).toContainText(
    "Evidence needs review",
  );
  await expect(page.getByTestId("connected-proof")).toHaveAttribute(
    "data-verified",
    "false",
  );
  await expect(page.getByTestId("connected-regression")).toBeDisabled();
  await cleanCopy(page);
});

test("changing the scenario discards a late connected poll response", async ({
  page,
}) => {
  let release: (() => void) | undefined;
  let delayed = false;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/api/investigations**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/status")) return route.fulfill({ json: ready });
    if (route.request().method() === "POST")
      return route.fulfill({
        status: 202,
        json: {
          id: runId,
          reused: false,
          investigation: record("research", "running"),
        },
      });
    delayed = true;
    await gate;
    await route.fulfill({ json: { investigation: complete } }).catch(() => {});
  });
  await openWorkspace(page);
  await page.getByTestId("connected-start").click();
  await expect.poll(() => delayed).toBe(true);
  await page.getByTestId("scenario-cache").click();
  release?.();
  await expect(page.getByTestId("workspace-phase")).toContainText(
    "Ready to investigate",
  );
  await expect(page.getByTestId("connected-proof")).toHaveCount(0);
  await expect(page.getByTestId("connected-research")).toHaveCount(0);
  await expect(page.getByTestId("connected-start")).toBeEnabled();
  await cleanCopy(page);
});

test("creator cancellation survives a late completed poll response", async ({
  page,
}) => {
  let release: (() => void) | undefined;
  let waiting = false;
  let deletes = 0;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/api/investigations**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/status")) return route.fulfill({ json: ready });
    if (route.request().method() === "POST")
      return route.fulfill({
        status: 202,
        json: {
          id: runId,
          reused: false,
          canCancel: true,
          investigation: record("research", "running"),
        },
      });
    if (route.request().method() === "DELETE") {
      deletes++;
      return route.fulfill({
        json: {
          investigation: record("research", "cancelled"),
          canCancel: false,
        },
      });
    }
    waiting = true;
    await gate;
    await route.fulfill({
      json: { investigation: complete, canCancel: false },
    });
  });
  await openWorkspace(page);
  await page.getByTestId("connected-start").click();
  await expect.poll(() => waiting).toBe(true);
  await expect(page.getByTestId("connected-cancel")).toBeVisible();
  await page.getByTestId("connected-cancel").click();
  await expect(page.getByTestId("connected-stage")).toHaveAttribute(
    "data-status",
    "cancelled",
  );
  const late = page.waitForResponse(
    (response) =>
      response.url().endsWith(`/api/investigations/${runId}`) &&
      response.request().method() === "GET",
  );
  release?.();
  await (await late).finished();
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => requestAnimationFrame(() => resolve())),
  );
  await expect(page.getByTestId("connected-stage")).toHaveAttribute(
    "data-status",
    "cancelled",
  );
  await expect(page.getByTestId("connected-proof")).toHaveAttribute(
    "data-verified",
    "false",
  );
  await expect(page.getByTestId("connected-regression")).toBeDisabled();
  await expect(page.getByTestId("connected-cancel")).toHaveCount(0);
  expect(deletes).toBe(1);
});

test("connected evidence stays usable on a phone", async ({ page }) => {
  await page.route("**/api/investigations**", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/status")) return route.fulfill({ json: ready });
    if (route.request().method() === "POST")
      return route.fulfill({
        status: 202,
        json: { id: runId, reused: true, investigation: complete },
      });
    return route.fulfill({ json: { investigation: complete } });
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await openWorkspace(page);
  await page.getByTestId("connected-start").click();
  await expect(page.getByTestId("connected-proof")).toContainText(
    /32\s*\/\s*32/,
  );
  await expect(page.getByTestId("connected-regression")).toBeVisible();
  await noOverflow(page);
  await page.screenshot({
    path: "artifacts/qa/connected-interface-mobile.png",
    fullPage: true,
  });
});

test("account-backed connected investigation completes against the deployed origin @connected-account", async ({
  page,
}) => {
  test.skip(
    process.env.CONNECTED_ACCOUNT_TEST !== "1",
    "Enable only after actual account and deployed-route readiness is confirmed.",
  );
  test.setTimeout(180000);
  await openWorkspace(page);
  await expect(page.getByTestId("connected-start")).toBeEnabled();
  await page.getByTestId("connected-start").click();
  await expect(page.getByTestId("connected-stage")).toHaveAttribute(
    "data-status",
    "completed",
    { timeout: 150000 },
  );
  await expect(
    page.getByTestId("connected-sources").getByRole("link").first(),
  ).toBeVisible();
  await expect(page.getByTestId("connected-proof")).toContainText(
    /32\s*\/\s*32/,
  );
  await cleanCopy(page);
  await page.screenshot({
    path: "artifacts/qa/connected-account.png",
    fullPage: true,
  });
});
