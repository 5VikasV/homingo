import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";

test("payment incident rejects the control and verifies a challenged repair", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
    if (message.type() === "warning")
      console.log(`[browser warning] ${message.text()}`);
  });
  await page.goto("/");
  await expect(page.getByLabel("Service measurements")).toContainText("100%");
  await expect(
    page.getByTestId("rf__node-checkout").getByText("Checkout API"),
  ).toBeVisible();
  await page.screenshot({
    path: "artifacts/qa/desktop-initial.png",
    fullPage: true,
  });
  await page.getByTestId("scenario-payments").click();
  await page.getByTestId("start-guided").click();
  await expect(page.getByText(/guided lab/i).first()).toBeVisible();
  await page.getByTestId("inject-incident").click();
  await expect(page.getByTestId("run-phase")).toContainText(
    /detected|incident/i,
  );
  await page.screenshot({
    path: "artifacts/qa/desktop-incident.png",
    fullPage: true,
  });
  await page.getByTestId("run-investigation").click();
  await expect(page.getByTestId("run-phase")).toContainText(
    /verified|recovered/i,
    { timeout: 30_000 },
  );
  await page.getByRole("tab", { name: /experiments/i }).click();
  await expect(page.getByTestId("experiment-control")).toContainText(
    /reject|fail/i,
  );
  await expect(page.getByTestId("experiment-candidate")).toContainText(
    /pass|verified/i,
  );
  await expect(
    page.locator(".comparison-chart .recharts-surface"),
  ).toBeVisible();
  await page.screenshot({
    path: "artifacts/qa/desktop-experiments.png",
    fullPage: true,
  });
  await page.getByTestId("challenge-repair").click();
  await expect(
    page.getByText(/fresh seed.*all checks passed/i).first(),
  ).toBeVisible({ timeout: 15_000 });
  await page.reload();
  await expect(page.getByTestId("run-phase")).toContainText(
    /verified|recovered/i,
  );
  await page.getByTestId("incident-report").click();
  await expect(
    page.getByRole("heading", { name: /recovery receipt/i }),
  ).toBeVisible();
  await page.screenshot({
    path: "artifacts/qa/desktop-report.png",
    fullPage: true,
  });
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: /download evidence json/i }).click(),
  ]);
  const downloadedPath = await download.path();
  expect(downloadedPath).toBeTruthy();
  const report = JSON.parse(await readFile(downloadedPath!, "utf8"));
  expect(report.mode).toBe("guided");
  expect(report.baseline.duplicateCharges).toBeGreaterThan(0);
  expect(report.control.passed).toBe(false);
  expect(report.verification.passed).toBe(true);
  expect(report.candidate.sourceHash).toBe(report.verification.sourceHash);
  expect(report.challenges).toHaveLength(1);
  expect(report.disclosure).toContain("No AI calls");
  expect(errors).toEqual([]);
});

test("tenant-cache incident repairs customer-level correctness", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.getByLabel("Service measurements")).toContainText("100%");
  await page.getByTestId("scenario-cache").click();
  await page.getByTestId("start-guided").click();
  await page.getByTestId("inject-incident").click();
  await page.getByTestId("run-investigation").click();
  await expect(page.getByTestId("run-phase")).toContainText(
    /verified|recovered/i,
    { timeout: 30_000 },
  );
  await page.getByRole("tab", { name: /experiments/i }).click();
  await expect(page.getByTestId("experiment-candidate")).toContainText(
    /pass|verified/i,
  );
});

test("mobile layout exposes usable guided controls without horizontal overflow", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await expect(page.getByLabel("Service measurements")).toContainText("100%");
  await expect(page.getByTestId("start-guided")).toBeVisible();
  await page.screenshot({
    path: "artifacts/qa/mobile-initial.png",
    fullPage: true,
  });
  await page.getByTestId("start-guided").click();
  await expect(page.getByTestId("inject-incident")).toBeVisible();
  await page.screenshot({
    path: "artifacts/qa/mobile-ready.png",
    fullPage: true,
  });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth + 1,
    ),
  ).toBe(true);
});

test("records an honest guided walkthrough @demo", async ({ page }) => {
  test.skip(
    process.env.RECORD_DEMO !== "1",
    "Set RECORD_DEMO=1 to capture the submission walkthrough.",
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
          padding: "14px 24px",
          borderRadius: "12px",
          background: "#16233bed",
          color: "white",
          font: "16px/1.5 system-ui, sans-serif",
          boxShadow: "0 8px 28px #14213b20",
          maxWidth: "900px",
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
  await expect(page.getByLabel("Service measurements")).toContainText("100%");
  await caption("NIGHTSHIFT · An on-call engineer that has to prove the fix.");
  await page.waitForTimeout(4000);
  await page.getByTestId("scenario-payments").click();
  await page.getByTestId("start-guided").click();
  await caption(
    "This is the guided executable lab. No LLM calls; synthetic transactions only.",
  );
  await page.waitForTimeout(4000);
  await page.getByTestId("inject-incident").click();
  await caption(
    "A gateway loses its acknowledgement after committing a charge. Checkout retries.",
  );
  await page.waitForTimeout(7000);
  await page.screenshot({
    path: "artifacts/nightshift-incident.png",
    fullPage: true,
  });
  await page.getByTestId("run-investigation").click();
  await caption(
    "The lab executes a labeled naive control and a predefined repair against the same fault.",
  );
  await expect(page.getByTestId("run-phase")).toContainText(
    /verified|recovered/i,
    { timeout: 30_000 },
  );
  await page.waitForTimeout(5000);
  await page.getByRole("tab", { name: /experiments/i }).click();
  await page.getByTestId("experiment-control").scrollIntoViewIfNeeded();
  await caption(
    "HTTP was already green. A longer timeout avoids some retries, but duplicate charges remain.",
  );
  await page.waitForTimeout(6000);
  await page.getByTestId("experiment-candidate").scrollIntoViewIfNeeded();
  await caption(
    "The repair preserves the tenant-and-order key. The provider deduplicates retries.",
  );
  await page.waitForTimeout(5000);
  await page.getByRole("tab", { name: /code changes/i }).click();
  await caption(
    "The known repair is inspectable. The report pins its source hash to the executed checks.",
  );
  await page.waitForTimeout(6000);
  await page.screenshot({
    path: "artifacts/qa/desktop-source.png",
    fullPage: true,
  });
  await page.getByTestId("challenge-repair").click();
  await caption(
    "Challenge the repair with new generated cases. The gateway fault remains enabled.",
  );
  await page.waitForTimeout(6000);
  await page.screenshot({
    path: "artifacts/nightshift-verified.png",
    fullPage: true,
  });
  await page.getByTestId("incident-report").click();
  await caption(
    "An inspectable receipt preserves evidence, tested source identity, and the results of each check.",
  );
  await page.waitForTimeout(7000);
});
