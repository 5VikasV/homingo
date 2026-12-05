import { expect, test, type Page } from "@playwright/test";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { spawnSync } from "node:child_process";

const unwantedCopy = /\b(?:trial|demo|fake|codex|chatgpt)\b/i;
test.beforeEach(async ({ page }) => {
  // The unavailable provider branch is interface QA. Reference executions remain
  // real, and this suite never starts a provider VM or invents a passed receipt.
  await page.route("**/api/paradox/sandbox", async (route) => {
    expect(route.request().method()).toBe("GET");
    await route.fulfill({
      json: {
        provider: "Vercel Sandbox",
        ready: false,
        enabled: false,
        configured: false,
        reason:
          "Isolated verification is not configured for this account-free check.",
        limits: { daily: 2, concurrency: 1, timeoutMs: 60000 },
      },
    });
  });
});

async function investigate(page: Page, scenario = "payments", seed = "1842") {
  await page.goto(`/workspace?scenario=${scenario}&view=paradox`);
  await expect(
    page.getByRole("tab", { name: "PARADOX", exact: true }),
  ).toHaveAttribute("aria-selected", "true");
  await expect(page.getByTestId("run-paradox")).toBeEnabled();
  await page.getByRole("textbox", { name: "PARADOX seed" }).fill(seed);
  await page.getByTestId("run-paradox").click();
  await expect(page.getByTestId("paradox-finding")).toContainText(
    "CONTROLLED INVESTIGATION COMPLETE",
    { timeout: 20000 },
  );
  await expect(page.getByTestId("paradox-policy-stronger")).toContainText(
    "Invariants hold",
  );
}

function unzipStored(bytes: Buffer) {
  const entries = new Map<string, Buffer>();
  let offset = 0;
  while (
    offset + 30 <= bytes.length &&
    bytes.readUInt32LE(offset) === 0x04034b50
  ) {
    expect(bytes.readUInt16LE(offset + 8)).toBe(0);
    const size = bytes.readUInt32LE(offset + 18),
      nameSize = bytes.readUInt16LE(offset + 26),
      extraSize = bytes.readUInt16LE(offset + 28);
    const name = bytes.subarray(offset + 30, offset + 30 + nameSize).toString();
    expect(name.startsWith("/") || name.split("/").includes("..")).toBe(false);
    const start = offset + 30 + nameSize + extraSize;
    entries.set(name, bytes.subarray(start, start + size));
    offset = start + size;
  }
  return entries;
}

test("PARADOX discovers a controlled breaking point and exports independently executable evidence", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.setViewportSize({ width: 1440, height: 1000 });
  await investigate(page);
  const finding = page.getByTestId("paradox-finding");
  await expect(finding).toContainText("1 changed condition");
  await expect(finding).toContainText("initial repair passed its baseline");
  expect(await page.getByTestId("paradox-future").count()).toBeGreaterThan(1);
  expect(
    await page
      .locator('[data-testid="paradox-future"][data-passed="false"]')
      .count(),
  ).toBeGreaterThan(0);
  await expect(page.getByTestId("paradox-counterfactuals")).toContainText(
    "Target violation prevented",
  );
  await expect(page.getByTestId("paradox-event-detail")).toContainText(
    /fulfill/i,
  );
  await expect(page.getByTestId("paradox-first-violation")).toBeEnabled();
  await page.getByTestId("paradox-first-violation").click();
  expect(
    await page.getByTestId("paradox-timeline").evaluate((list) => {
      const row = list
          .querySelector('[aria-current="step"]')!
          .getBoundingClientRect(),
        frame = list.getBoundingClientRect();
      return row.top >= frame.top - 1 && row.bottom <= frame.bottom + 1;
    }),
  ).toBe(true);
  await page.getByTestId("paradox-replay").click();
  await expect(page.getByTestId("paradox-policy-initial")).toContainText(
    "violated",
  );
  await expect(page.getByTestId("paradox-policy-stronger")).toContainText(
    "Invariants hold",
  );
  await expect(page.getByTestId("paradox-isolate")).toBeDisabled();
  await expect(page.getByTestId("paradox-isolation")).not.toContainText(
    "Isolated verification passed",
  );
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByTestId("paradox-passport").click(),
  ]);
  const files = unzipStored(await readFile((await download.path())!));
  expect(files.has("regression.test.mjs")).toBe(true);
  expect(files.has("patch.diff")).toBe(true);
  const passport = JSON.parse(files.get("passport.json")!.toString());
  expect(passport.report.seed).toBe(1842);
  expect(passport.report.breakingPoint.changes).toHaveLength(1);
  expect(passport.isolatedVerification).toBeUndefined();
  await page
    .getByRole("button", { name: "Inspect retained witness", exact: true })
    .click();
  await expect(page.getByTestId("paradox-policy-initial")).toContainText(
    "violated",
  );
  await expect(page.getByTestId("paradox-policy-stronger")).toContainText(
    "Invariants hold",
  );
  const retained = JSON.parse(
    (await page.getByTestId("paradox-configuration").textContent())!,
  );
  expect(retained.suite).toEqual(passport.report.witness.suite);
  const root = test.info().outputPath("passport");
  for (const [name, bytes] of files) {
    const file = join(root, name);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, bytes);
  }
  const checked = spawnSync(
    process.execPath,
    ["--test", "--test-isolation=none", join(root, "regression.test.mjs")],
    { encoding: "utf8", timeout: 30000 },
  );
  expect(checked.status, checked.stdout + checked.stderr).toBe(0);
  const saved = await page.evaluate(() =>
    JSON.parse(localStorage.getItem("nightshift:paradox:v1:payments")!),
  );
  expect(saved.seed).toBe(1842);
  expect(saved.executions).toBeUndefined();
  expect(await page.locator("body").innerText()).not.toMatch(unwantedCopy);
  await page.screenshot({
    path: "artifacts/qa/paradox-desktop.png",
    fullPage: true,
  });
  expect(errors).toEqual([]);
});

test("pricing PARADOX exposes history contradictions, withheld regressions and real survival cells on a phone", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await investigate(page, "cache");
  await page.getByRole("tab", { name: "Repair arena", exact: true }).click();
  await expect(page.getByTestId("paradox-arena")).toContainText(
    "Patch overfitting detected",
  );
  await expect(page.getByTestId("paradox-arena")).toContainText(
    "Survived withheld checks",
  );
  await expect(page.getByTestId("paradox-metamorphic")).toContainText(
    "Transform an input",
  );
  await page.getByRole("tab", { name: "Domino engine", exact: true }).click();
  await expect(page.getByTestId("paradox-domino")).toBeVisible();
  await page.getByTestId("paradox-service-inventory").click();
  await expect(page.getByTestId("paradox-history")).toContainText("HTTP 200");
  await expect(page.getByTestId("paradox-domino")).toContainText("inventory");
  await expect(page.getByTestId("paradox-impact")).toContainText(
    "HYPOTHETICAL EXCEPTION EXPOSURE",
  );
  const before = await page.getByTestId("paradox-exposure").innerText();
  await page
    .getByRole("textbox", { name: "Assumed incidents per day" })
    .fill("2");
  await expect(page.getByTestId("paradox-impact")).toContainText(
    "2 assumed incidents per day",
  );
  await page
    .getByRole("textbox", { name: "Assumed incidents per day" })
    .fill("0.5");
  await expect(page.getByTestId("paradox-exposure")).toHaveText(
    "Check assumptions",
  );
  expect(before).not.toBe("Check assumptions");
  await page
    .getByRole("tab", { name: "Survival landscape", exact: true })
    .click();
  const map = page.getByTestId("paradox-landscape");
  expect(await map.getByTestId("paradox-heat-cell").count()).toBeGreaterThan(1);
  expect(
    await map
      .locator('[data-testid="paradox-heat-cell"][data-passed="false"]')
      .count(),
  ).toBeGreaterThan(0);
  await map
    .getByRole("button", { name: "Stronger repair", exact: true })
    .click();
  await expect(
    map.locator('[data-testid="paradox-heat-cell"][data-passed="false"]'),
  ).toHaveCount(0);
  await map.getByTestId("paradox-heat-cell").first().click();
  await expect(page.getByTestId("paradox-policy-stronger")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 1,
    ),
  ).toBe(true);
  await page.screenshot({
    path: "artifacts/qa/paradox-mobile.png",
    fullPage: true,
  });
});

test("PARADOX restores a custom seed by reexecution and refuses a mismatched saved revision", async ({
  page,
}) => {
  const response = await page.request.get("/workspace?view=paradox");
  const markup = await response.text();
  expect(
    markup.match(/<input[^>]*aria-label="PARADOX seed"[^>]*>/)?.[0],
  ).toMatch(/\bdisabled(?:=|[ >])/);
  await investigate(page, "payments", "4271");
  await page.reload();
  await expect(page.getByRole("textbox", { name: "PARADOX seed" })).toHaveValue(
    "4271",
    { timeout: 20000 },
  );
  await expect(page.getByTestId("paradox-workspace")).toContainText(
    "Every displayed verdict was independently executed again",
  );
  await page.evaluate(() => {
    const key = "nightshift:paradox:v1:payments",
      value = JSON.parse(localStorage.getItem(key)!);
    value.configHash = "wrong-model-revision";
    localStorage.setItem(key, JSON.stringify(value));
  });
  await page.reload();
  await expect(page.getByTestId("paradox-workspace")).toContainText(
    "another model revision",
    { timeout: 20000 },
  );
  await expect(page.getByTestId("paradox-finding")).toHaveCount(0);
  await expect(page.getByTestId("run-paradox")).toBeEnabled();
});

test("malformed isolated receipts never establish a passing provider verification", async ({
  page,
}) => {
  const { runParadoxCore } = await import("../src/lib/paradox/engine");
  const report = await runParadoxCore("payments", 1842);
  const base = {
    provider: "Vercel Sandbox",
    status: "passed",
    complete: true,
    scenario: report.scenario,
    seed: report.seed,
    modelVersion: report.modelVersion,
    oracleVersion: report.oracleVersion,
    runtimeVersion: report.runtimeVersion,
    configurationHash: report.configHash,
    completedAt: "2026-12-05T12:00:00.000Z",
    sandboxId: "interface-invalid-receipt",
    exitCode: 0,
    testsPassed: 3,
    testsFailed: 0,
    stdout: "Invalid interface payload; no provider process was started.",
    scope: "isolated-reference-execution",
    sourceHashes: {
      "replay-runtime.mjs": "0".repeat(64),
      "paradox-commerce.mjs": "1".repeat(64),
      "paradox-oracle.mjs": "2".repeat(64),
    },
  };
  const invalid = [
    { ...base, exitCode: 1, testsFailed: 1 },
    { ...base, oracleVersion: "unmatched-oracle" },
    { ...base, complete: false },
    { ...base, sourceHashes: {} },
  ];
  let index = 0;
  await page.route("**/api/paradox/sandbox", async (route) => {
    if (route.request().method() === "GET")
      await route.fulfill({
        json: {
          provider: "Vercel Sandbox",
          ready: true,
          enabled: true,
          configured: true,
          reason: "Interface validation check only.",
          limits: { daily: 2, concurrency: 1, timeoutMs: 60000 },
        },
      });
    else
      await route.fulfill({
        json: { verification: invalid[index++], reused: false },
      });
  });
  await investigate(page);
  for (let attempt = 0; attempt < invalid.length; attempt++) {
    const posted = page.waitForResponse(
      (response) =>
        response.url().endsWith("/api/paradox/sandbox") &&
        response.request().method() === "POST",
    );
    await page.getByTestId("paradox-isolate").click();
    await posted;
    await expect(page.getByTestId("paradox-isolation")).toContainText(
      "No verification result was attached",
    );
    await expect(page.getByTestId("paradox-isolate")).toBeEnabled();
    await expect(page.getByTestId("paradox-isolation")).not.toContainText(
      "Isolated verification passed",
    );
  }
});

test("stopping an isolated request keeps a late response from changing its visible outcome", async ({
  page,
}) => {
  let release!: () => void, finish!: () => void, started!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const requested = new Promise<void>((resolve) => {
    started = resolve;
  });
  const served = new Promise<void>((resolve) => {
    finish = resolve;
  });
  await page.route("**/api/paradox/sandbox", async (route) => {
    if (route.request().method() === "GET") {
      await route.fulfill({
        json: {
          provider: "Vercel Sandbox",
          ready: true,
          enabled: true,
          configured: true,
          reason: "Interface cancellation check only.",
          limits: { daily: 2, concurrency: 1, timeoutMs: 60000 },
        },
      });
      return;
    }
    started();
    await gate;
    try {
      await route.fulfill({
        json: { verification: { status: "passed" }, reused: false },
      });
    } catch {
      /* The browser already cancelled its request. */
    }
    finish();
  });
  await investigate(page);
  await page.getByTestId("paradox-isolate").click();
  await expect(page.getByTestId("paradox-isolate")).toContainText(
    "Running isolated verification",
  );
  await requested;
  await page.getByRole("button", { name: "Stop waiting", exact: true }).click();
  release();
  await served;
  await expect(page.getByTestId("paradox-isolation")).toContainText(
    "The browser request stopped",
  );
  await expect(page.getByTestId("paradox-isolation")).not.toContainText(
    "Isolated verification passed",
  );
});
