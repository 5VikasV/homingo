import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";

const unwantedCopy = /\b(?:trial|demo|fake|codex|chatgpt)\b/i;

async function expectCleanCopy(page: Page) {
  expect(await page.locator("body").innerText()).not.toMatch(unwantedCopy);
  expect(await page.title()).not.toMatch(unwantedCopy);
  const description = await page
    .locator('meta[name="description"]')
    .getAttribute("content");
  expect(description ?? "").not.toMatch(unwantedCopy);
}

async function expectNoPageOverflow(page: Page) {
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth + 1,
    ),
  ).toBe(true);
}

async function openIncident(
  page: Page,
  scenario: "payments" | "cache" = "payments",
) {
  await page.goto(`/workspace?scenario=${scenario}&start=incident`);
  await expect(page.getByTestId("workspace-phase")).toContainText(
    "Failure detected",
  );
}

async function findAndChallenge(page: Page) {
  await page.getByTestId("find-repair").click();
  await expect(page.getByTestId("workspace-phase")).toContainText(
    "Initial checks passed",
  );
  await page.getByTestId("challenge-repair").click();
  await expect(page.getByTestId("workspace-phase")).toContainText(
    "Hidden failure found",
    { timeout: 20_000 },
  );
  const map = page.getByTestId("stress-map");
  await expect(map.locator('button[data-testid^="stress-cell-"]')).toHaveCount(
    32,
  );
  expect(
    await map.locator('button[data-status="failed"]').count(),
  ).toBeGreaterThan(0);
  await expect(page.getByTestId("failure-witness")).toContainText("2 requests");
}

async function strengthen(page: Page) {
  await page.getByTestId("strengthen-repair").click();
  await expect(page.getByTestId("workspace-phase")).toContainText(
    "Recovery verified",
    { timeout: 20_000 },
  );
  const map = page.getByTestId("stress-map");
  await expect(map.locator('button[data-status="passed"]')).toHaveCount(32);
  await expect(map.locator('button[data-status="failed"]')).toHaveCount(0);
}

test("landing explains the product, opens AI Repair and preserves reference incidents", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toContainText(
    /Software breaks/i,
  );
  await expect(page.locator("#the-difference")).toContainText(
    "The information needed is all in the logs, metrics, code and past incidents",
  );
  await expect(page.locator("#how-it-works")).toContainText(
    "PARADOX tries to break it.",
  );
  await expect(page.locator("#incidents a")).toHaveCount(3);
  await expect(page.locator("#incidents")).toContainText(
    "COUNTERFACTUAL DEBUGGER",
  );
  await expect(page.locator("#incidents")).toContainText(
    "PATCH OVERFITTING DETECTOR",
  );
  await expect(page.locator("#incidents")).toContainText(
    "EXECUTABLE REPAIR PASSPORT",
  );
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(1500);
  await page.screenshot({
    path: "artifacts/qa/landing-desktop.png",
    fullPage: true,
  });
  await expectCleanCopy(page);
  await expectNoPageOverflow(page);
  await page
    .getByRole("link", { name: "How it works", exact: true })
    .first()
    .click();
  await expect(page.locator("#how-it-works")).toBeVisible();
  await page
    .getByRole("link", { name: "Start Investigation", exact: true })
    .first()
    .click();
  await expect(page).toHaveURL(/\/workspace\?view=ai/);
  await expect(page.getByTestId("ai-repair-workspace")).toBeVisible();
  await openIncident(page);
  await expect(page.getByTestId("workspace-phase")).toContainText(
    "Failure detected",
  );
  expect(errors).toEqual([]);
});

test("payment repair reveals its hidden failure and exports a portable regression", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.setViewportSize({ width: 1440, height: 1000 });
  await openIncident(page);
  await page.screenshot({
    path: "artifacts/qa/workspace-incident.png",
    fullPage: true,
  });
  await findAndChallenge(page);
  await expectCleanCopy(page);
  await page.screenshot({
    path: "artifacts/qa/workspace-witness.png",
    fullPage: true,
  });
  await page.getByRole("button", { name: "Inspect the source change" }).click();
  await expect(page.getByRole("dialog")).toContainText("JSON.stringify");
  await expectCleanCopy(page);
  await page
    .getByRole("button", { name: "Request evidence", exact: true })
    .click();
  expect(
    await page.getByRole("dialog").locator("tbody tr").count(),
  ).toBeGreaterThan(0);
  await page
    .getByRole("textbox", { name: "Filter request evidence" })
    .fill("no-matching-observation");
  await expect(page.getByRole("dialog").locator("tbody tr")).toHaveCount(0);
  await page.getByRole("button", { name: "Clear evidence filter" }).click();
  expect(
    await page.getByRole("dialog").locator("tbody tr").count(),
  ).toBeGreaterThan(0);
  await expectCleanCopy(page);
  await page.keyboard.press("Escape");
  await page.getByTestId("incident-report").click();
  const [failedReceipt] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Download HTML receipt" }).click(),
  ]);
  const failedReceiptText = await readFile(
    (await failedReceipt.path())!,
    "utf8",
  );
  expect(failedReceiptText).not.toMatch(unwantedCopy);
  expect(failedReceiptText).toContain("Hidden failure found");
  expect(failedReceiptText).toContain('class="failed"');
  await page.keyboard.press("Escape");
  await strengthen(page);
  await page.screenshot({
    path: "artifacts/qa/workspace-verified.png",
    fullPage: true,
  });
  await page.reload();
  await expect(page.getByTestId("workspace-phase")).toContainText(
    "Recovery verified",
  );
  await page.getByTestId("scenario-cache").click();
  await expect(page.getByTestId("workspace-phase")).toContainText(
    "Ready to investigate",
  );
  await page.getByRole("button", { name: "Incident history" }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: /Payment retries.*Recovery verified/ })
    .click();
  await expect(page.getByTestId("workspace-phase")).toContainText(
    "Recovery verified",
  );
  await expect(
    page.getByTestId("stress-map").locator('button[data-status="passed"]'),
  ).toHaveCount(32);
  await expectCleanCopy(page);
  const [regression] = await Promise.all([
    page.waitForEvent("download"),
    page.getByTestId("save-regression").click(),
  ]);
  const regressionPath = test.info().outputPath(regression.suggestedFilename());
  await regression.saveAs(regressionPath);
  const regressionSource = await readFile(regressionPath, "utf8");
  expect(regression.suggestedFilename()).toMatch(/\.mjs$/);
  expect(regressionSource).not.toMatch(unwantedCopy);
  const check = spawnSync(process.execPath, ["--test", regressionPath], {
    encoding: "utf8",
    timeout: 10_000,
  });
  expect(check.status, check.stdout + check.stderr).toBe(0);
  await page.getByTestId("incident-report").click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(page.getByRole("dialog")).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  expect(
    await page
      .getByRole("dialog")
      .evaluate((dialog) => dialog.contains(document.activeElement)),
  ).toBe(true);
  await page.keyboard.press("Tab");
  expect(
    await page
      .getByRole("dialog")
      .evaluate((dialog) => dialog.contains(document.activeElement)),
  ).toBe(true);
  await expectCleanCopy(page);
  await page.screenshot({
    path: "artifacts/qa/workspace-report.png",
    fullPage: true,
  });
  const [receipt] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: /download evidence json/i }).click(),
  ]);
  const reportPath = await receipt.path();
  const reportText = await readFile(reportPath!, "utf8");
  expect(reportText).not.toMatch(unwantedCopy);
  const report = JSON.parse(reportText);
  expect(report.scenario).toBe("payments");
  expect(report.phase).toBe("verified");
  expect(report.candidateCampaign.completed).toBe(32);
  expect(
    report.candidateCampaign.cells.some(
      (cell: { result: { passed: boolean } }) => !cell.result.passed,
    ),
  ).toBe(true);
  expect(report.strengthenedCampaign.completed).toBe(32);
  expect(
    report.strengthenedCampaign.cells.every(
      (cell: { result: { passed: boolean } }) => cell.result.passed,
    ),
  ).toBe(true);
  expect(report.witnesses[0].reducedCount).toBe(2);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByTestId("incident-report")).toBeFocused();
  await page.evaluate(() => {
    const key = "nightshift:v2:current";
    const record = JSON.parse(sessionStorage.getItem(key)!);
    record.strengthenedCampaign.cells[0].result.passed = false;
    sessionStorage.setItem(key, JSON.stringify(record));
  });
  await page.reload();
  await expect(page.getByTestId("workspace-phase")).toContainText("Run paused");
  expect(errors).toEqual([]);
});

test("pricing repair survives its challenge after a real identity collision", async ({
  page,
}) => {
  await openIncident(page, "cache");
  await findAndChallenge(page);
  await strengthen(page);
  await expectCleanCopy(page);
});

test("phone and tablet layouts retain readable controls without document overflow", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(1500);
  await page.screenshot({
    path: "artifacts/qa/landing-mobile.png",
    fullPage: true,
  });
  await expectNoPageOverflow(page);
  await page
    .getByRole("link", { name: "Start Investigation", exact: true })
    .first()
    .click();
  await expect(page.getByTestId("ai-repair-workspace")).toBeVisible();
  await openIncident(page);
  await expect(page.getByTestId("workspace-phase")).toContainText(
    "Failure detected",
  );
  await findAndChallenge(page);
  await page.screenshot({
    path: "artifacts/qa/workspace-mobile.png",
    fullPage: true,
  });
  await expectNoPageOverflow(page);
  await strengthen(page);
  await expectNoPageOverflow(page);
  await page.setViewportSize({ width: 834, height: 1112 });
  await expectNoPageOverflow(page);
  await page.screenshot({
    path: "artifacts/qa/workspace-tablet.png",
    fullPage: true,
  });
});

test("pausing a slow-start campaign cannot overwrite a newly selected incident", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const NativeWorker = window.Worker;
    window.Worker = new Proxy(NativeWorker, {
      construct(target, args) {
        const worker = Reflect.construct(target, args) as Worker;
        const send = worker.postMessage.bind(worker);
        const stop = worker.terminate.bind(worker);
        const timers = new Set<ReturnType<typeof setTimeout>>();
        Object.defineProperty(worker, "postMessage", {
          value(
            message: unknown,
            options?: Transferable[] | StructuredSerializeOptions,
          ) {
            if ((message as { type?: string })?.type === "campaign") {
              const timer = setTimeout(() => {
                timers.delete(timer);
                Reflect.apply(send, worker, [message, options]);
              }, 2000);
              timers.add(timer);
            } else Reflect.apply(send, worker, [message, options]);
          },
        });
        Object.defineProperty(worker, "terminate", {
          value() {
            timers.forEach(clearTimeout);
            timers.clear();
            stop();
          },
        });
        return worker;
      },
    });
  });
  await openIncident(page);
  await page.getByTestId("find-repair").click();
  await expect(page.getByTestId("workspace-phase")).toContainText(
    "Initial checks passed",
  );
  await page.getByTestId("challenge-repair").click();
  await page
    .getByRole("button", { name: "Pause execution", exact: true })
    .click();
  await expect(page.getByTestId("workspace-phase")).toContainText("Run paused");
  await page.getByTestId("scenario-cache").click();
  await expect(page.getByTestId("workspace-phase")).toContainText(
    "Ready to investigate",
  );
  // Let the delayed campaign finish: its events must not replace the new session.
  await page.waitForTimeout(2500);
  await expect(page.getByTestId("workspace-phase")).toContainText(
    "Ready to investigate",
  );
  await expect(
    page.getByTestId("stress-map").locator('button[data-status="unchecked"]'),
  ).toHaveCount(32);
});

test("reduced motion and unavailable WebGL preserve the full entry flow", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    Object.defineProperty(HTMLCanvasElement.prototype, "getContext", {
      value: function (this: HTMLCanvasElement, type: string) {
        if (/^webgl/.test(type)) return null;
        return Reflect.apply(original, this, [type]);
      },
    });
  });
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expectCleanCopy(page);
  const launch = page
    .getByRole("link", { name: "Start Investigation", exact: true })
    .first();
  await launch.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("ai-repair-workspace")).toBeVisible();
  await openIncident(page);
  await expect(page.getByTestId("workspace-phase")).toContainText(
    "Failure detected",
  );
  await page.getByTestId("find-repair").click();
  await expect(page.getByTestId("workspace-phase")).toContainText(
    "Initial checks passed",
  );
  expect(errors).toEqual([]);
});

test("records the failure-to-regression showcase @showcase", async ({
  page,
}) => {
  test.skip(
    process.env.RECORD_SHOWCASE !== "1",
    "Enable the separate showcase recording run.",
  );
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1440, height: 1000 });
  const caption = async (text: string) => {
    await page.evaluate((message) => {
      let element = document.getElementById("nightshift-recording-caption");
      if (!element) {
        element = document.createElement("div");
        element.id = "nightshift-recording-caption";
        Object.assign(element.style, {
          position: "fixed",
          bottom: "18px",
          left: "50%",
          transform: "translateX(-50%)",
          zIndex: "100000",
          padding: "16px 25px",
          borderRadius: "12px",
          background: "#fffffff2",
          border: "1px solid #b7c9f5",
          color: "#182b51",
          font: "19px/1.5 system-ui, sans-serif",
          boxShadow: "0 8px 30px #244f9020",
          maxWidth: "980px",
          width: "max-content",
          textAlign: "center",
          pointerEvents: "none",
        });
        document.body.appendChild(element);
      }
      element.textContent = message;
    }, text);
  };
  await page.goto("/");
  await page.evaluate(() => document.fonts.ready);
  await expect(page.getByTestId("hero-execution-paths")).toHaveAttribute(
    "data-ready",
    "true",
  );
  await page.waitForTimeout(1000);
  await page.screenshot({ path: "artifacts/nightshift-cover.png" });
  await caption("Software breaks. NIGHTSHIFT makes the fix prove itself.");
  await page.waitForTimeout(8000);
  await page
    .getByRole("link", { name: "How it works", exact: true })
    .first()
    .click();
  await caption(
    "Reproduce. Compare. Challenge. Verify. Keep the failure as a regression check.",
  );
  await page.waitForTimeout(7000);
  await page
    .getByRole("link", { name: "Start Investigation", exact: true })
    .first()
    .click();
  await expect(page.getByTestId("ai-repair-workspace")).toBeVisible();
  await openIncident(page);
  await expect(page.getByTestId("workspace-phase")).toContainText(
    "Failure detected",
  );
  await caption(
    "The reference checkout runs in your browser. A lost acknowledgement can charge one order twice.",
  );
  await page.waitForTimeout(10000);
  await page.getByTestId("find-repair").click();
  await expect(page.getByTestId("workspace-phase")).toContainText(
    "Initial checks passed",
  );
  await caption(
    "A stable operation identity passes ordinary requests. A first passing repair is still a hypothesis.",
  );
  await page.waitForTimeout(10000);
  await page.getByTestId("challenge-repair").click();
  await expect(page.getByTestId("workspace-phase")).toContainText(
    "Hidden failure found",
    { timeout: 20_000 },
  );
  await page.getByTestId("stress-map").scrollIntoViewIfNeeded();
  await caption(
    "Every square is an executed workload. The stress campaign found conditions the first checks missed.",
  );
  await page.waitForTimeout(12000);
  await page.getByTestId("failure-witness").scrollIntoViewIfNeeded();
  await caption(
    "The failure reduces to two requests: different customer orders accidentally share the same address.",
  );
  await page.waitForTimeout(14000);
  await page.getByTestId("strengthen-repair").click();
  await expect(page.getByTestId("workspace-phase")).toContainText(
    "Recovery verified",
    { timeout: 20_000 },
  );
  await page.getByTestId("stress-map").scrollIntoViewIfNeeded();
  await caption(
    "Structured identity passes the retained faulty requests and all 32 generated conditions.",
  );
  await page.waitForTimeout(12000);
  await page.getByTestId("save-regression").click();
  await caption(
    "Keep the regression test. Its standalone kernel reproduces the rejected policy and checks the stronger repair.",
  );
  await page.waitForTimeout(10000);
  await page.getByTestId("incident-report").click();
  await caption(
    "The recovery receipt preserves the conditions, source identity, and observed business outcomes.",
  );
  await page.waitForTimeout(10000);
});
