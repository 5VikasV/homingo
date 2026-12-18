import { test, expect, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { evaluateWorkload } from "../src/lib/verification/evaluate";
import { policyFor } from "../src/lib/verification/policies";
import { makeOrdinarySuite } from "../src/lib/verification/suites";

async function startExploration(
  page: Page,
  scenario = "payments",
  seed = "1842",
) {
  await page.goto(`/workspace?scenario=${scenario}&view=simulation`);
  await expect(
    page.getByRole("tab", { name: "Execution lab", exact: true }),
  ).toHaveAttribute("aria-selected", "true");
  await page.getByRole("textbox", { name: "Exploration seed" }).fill(seed);
  await page
    .getByRole("combobox", { name: "Number of execution branches" })
    .selectOption("16");
  await expect(
    page.getByRole("textbox", { name: "Exploration seed" }),
  ).toHaveValue(seed);
  await page.getByTestId("run-exploration").click();
  await expect(page.getByTestId("execution-branch")).toHaveCount(16);
  await expect(page.getByTestId("execution-timeline")).toBeVisible();
  expect(
    await page.evaluate(
      (name) =>
        JSON.parse(localStorage.getItem(`nightshift:exploration:v2:${name}`)!)
          .seed,
      scenario,
    ),
  ).toBe(Number(seed));
}

test("generated payment paths replay real state transitions and export an executable regression", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await startExploration(page);
  const branches = page.getByTestId("execution-branch");
  expect(await branches.filter({ has: page.locator("circle") }).count()).toBe(
    16,
  );
  expect(
    await page
      .locator('[data-testid="execution-branch"][data-status="failed"]')
      .count(),
  ).toBeGreaterThan(0);
  const inspector = page.getByTestId("execution-inspector");
  await expect(inspector.getByTestId("compare-candidate")).toContainText(
    "violated",
  );
  await expect(inspector.getByTestId("compare-strengthened")).toContainText(
    "Invariants hold",
  );
  await expect(inspector.locator('[data-first-violation="true"]')).toHaveCount(
    1,
  );
  await inspector
    .getByRole("button", { name: "First violation", exact: true })
    .click();
  await expect(inspector.getByTestId("execution-event-detail")).toContainText(
    "violates this invariant",
  );
  await expect(inspector.getByTestId("execution-state")).toBeVisible();
  expect(
    await inspector.getByTestId("execution-timeline").evaluate((list) => {
      const row = list
        .querySelector('[aria-current="step"]')!
        .getBoundingClientRect();
      const frame = list.getBoundingClientRect();
      return row.top >= frame.top && row.bottom <= frame.bottom;
    }),
  ).toBe(true);
  await inspector.getByRole("tab", { name: "request", exact: true }).click();
  await expect(inspector.getByRole("tabpanel")).toContainText("tenant");
  await page.keyboard.press("ArrowRight");
  await expect(
    inspector.getByRole("tab", { name: "response", exact: true }),
  ).toBeFocused();
  const [execution] = await Promise.all([
    page.waitForEvent("download"),
    inspector
      .getByRole("button", { name: "Save execution", exact: true })
      .click(),
  ]);
  const recorded = JSON.parse(
    await readFile((await execution.path())!, "utf8"),
  );
  expect(recorded.suite.execution.network.length).toBeGreaterThan(0);
  expect(recorded.results.candidate.passed).toBe(false);
  expect(recorded.results.strengthened.passed).toBe(true);
  const before = recorded.results.candidate.trace;
  expect(
    before.events.find(
      (event: { id: string }) => event.id === before.firstViolationEventId,
    ).violatedInvariantIds.length,
  ).toBeGreaterThan(0);
  await inspector.getByTestId("replay-execution").click();
  await expect(inspector.getByTestId("compare-candidate")).toContainText(
    "violated",
  );
  const [replayed] = await Promise.all([
    page.waitForEvent("download"),
    inspector
      .getByRole("button", { name: "Save execution", exact: true })
      .click(),
  ]);
  const after = JSON.parse(await readFile((await replayed.path())!, "utf8"));
  expect(after.results.candidate.trace).toEqual(before);
  const [regression] = await Promise.all([
    page.waitForEvent("download"),
    inspector.getByTestId("execution-save-regression").click(),
  ]);
  const output = test.info().outputPath(regression.suggestedFilename());
  await regression.saveAs(output);
  const check = spawnSync(process.execPath, ["--test", output], {
    encoding: "utf8",
    timeout: 15_000,
  });
  expect(check.status, check.stdout + check.stderr).toBe(0);
  await page.getByTestId("verify-exploration").click();
  await expect(
    page.locator('[data-testid="execution-branch"][data-status="passed"]'),
  ).toHaveCount(16);
  await expect(
    page.locator('[data-testid="execution-branch"][data-status="failed"]'),
  ).toHaveCount(0);
  await expect(inspector.getByTestId("compare-strengthened")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(
    inspector.getByRole("button", { name: "First violation", exact: true }),
  ).toBeDisabled();
  expect(errors).toEqual([]);
});

test("custom seeds survive refresh and saved verdicts are independently reexecuted", async ({
  page,
}) => {
  const response = await page.request.get("/workspace?view=simulation");
  const markup = await response.text();
  // Controls must already be disabled in HTML, before hydration can reset input.
  expect(
    markup.match(/<input[^>]*aria-label="Exploration seed"[^>]*>/)?.[0],
  ).toMatch(/\bdisabled(?:=|[ >])/);
  expect(
    markup.match(/<button[^>]*data-testid="run-exploration"[^>]*>/)?.[0],
  ).toMatch(/\bdisabled(?:=|[ >])/);
  await startExploration(page, "payments", "4271");
  const failed = await page
    .locator('[data-testid="execution-branch"][data-status="failed"]')
    .count();
  expect(failed).toBeGreaterThan(0);
  await page.evaluate(() => {
    const key = "nightshift:exploration:v2:payments";
    const saved = JSON.parse(localStorage.getItem(key)!);
    saved.branches.forEach((branch: { result: { passed: boolean } }) => {
      branch.result.passed = true;
    });
    localStorage.setItem(key, JSON.stringify(saved));
  });
  await page.reload();
  await expect(
    page.getByRole("textbox", { name: "Exploration seed" }),
  ).toHaveValue("4271");
  await expect(page.getByTestId("execution-branch")).toHaveCount(16);
  await expect(
    page.locator('[data-testid="execution-branch"][data-status="failed"]'),
  ).toHaveCount(failed);
  await expect(page.getByTestId("execution-lab")).toContainText(
    "Saved seed and configuration replayed",
  );
});

test("pricing exploration checks financial correctness and remains usable on a phone", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await startExploration(page, "cache");
  await expect(
    page.getByTestId("execution-inspector").getByTestId("compare-strengthened"),
  ).toContainText("Invariants hold");
  expect(
    await page
      .locator('[data-testid="execution-branch"][data-status="failed"]')
      .count(),
  ).toBeGreaterThan(0);
  const [execution] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Save execution", exact: true }).click(),
  ]);
  const recorded = JSON.parse(
    await readFile((await execution.path())!, "utf8"),
  );
  expect(recorded.results.candidate.incorrectPrices).toBeGreaterThan(0);
  expect(recorded.results.strengthened.incorrectPrices).toBe(0);
  await page.getByTestId("verify-exploration").click();
  await expect(
    page.locator('[data-testid="execution-branch"][data-status="passed"]'),
  ).toHaveCount(16);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth + 1,
  );
  expect(overflow).toBe(false);
});

test("an archived guided incident continues with its recorded v2 engine and exports its original proof", async ({
  page,
}) => {
  const suite = makeOrdinarySuite("payments", 1842);
  const incident = await evaluateWorkload(
    suite,
    policyFor("payments", "broken"),
    "nightshift-replay/2.0.0",
  );
  await page.addInitScript(
    (record) => {
      sessionStorage.setItem("nightshift:v2:current", JSON.stringify(record));
    },
    {
      version: 2,
      id: "archived-guided-payment",
      scenario: "payments",
      seed: 1842,
      createdAt: "2026-12-01T00:00:00Z",
      updatedAt: "2026-12-01T00:00:00Z",
      phase: "incident",
      incident,
      witnesses: [],
      events: [],
    },
  );
  await page.goto("/workspace?view=checkout");
  await expect(page.getByTestId("workspace-phase")).toContainText(
    "Failure detected",
  );
  await page.getByTestId("find-repair").click();
  await expect(page.getByTestId("workspace-phase")).toContainText(
    "Initial checks passed",
  );
  await page.getByTestId("challenge-repair").click();
  await expect(page.getByTestId("workspace-phase")).toContainText(
    "Hidden failure found",
  );
  await page.getByTestId("strengthen-repair").click();
  await expect(page.getByTestId("workspace-phase")).toContainText(
    "Recovery verified",
  );
  const [regression] = await Promise.all([
    page.waitForEvent("download"),
    page.getByTestId("save-regression").click(),
  ]);
  const output = test.info().outputPath(regression.suggestedFilename());
  await regression.saveAs(output);
  const source = await readFile(output, "utf8");
  expect(source).toContain("nightshift-replay/2.0.0");
  const checked = spawnSync(process.execPath, ["--test", output], {
    encoding: "utf8",
    timeout: 15_000,
  });
  expect(checked.status, checked.stdout + checked.stderr).toBe(0);
});

test("guided history retains exact workloads without persisting large trace snapshots", async ({
  page,
}) => {
  await page.goto("/workspace?start=incident");
  await expect(page.getByTestId("workspace-phase")).toContainText(
    "Failure detected",
  );
  await page.getByTestId("find-repair").click();
  await expect(page.getByTestId("workspace-phase")).toContainText(
    "Initial checks passed",
  );
  await page.getByTestId("challenge-repair").click();
  await expect(page.getByTestId("workspace-phase")).toContainText(
    "Hidden failure found",
  );
  await page.getByTestId("strengthen-repair").click();
  await expect(page.getByTestId("workspace-phase")).toContainText(
    "Recovery verified",
  );
  const retained = await page.evaluate(() => ({
    current: sessionStorage.getItem("nightshift:v2:current")!,
    history: localStorage.getItem("nightshift:v2:history")!,
  }));
  expect(retained.current).not.toContain('"trace":');
  expect(retained.history).not.toContain('"trace":');
  const record = JSON.parse(retained.current);
  expect(record.witnesses[0].suite.requests).toHaveLength(2);
  expect(record.candidateCampaign.cells).toHaveLength(32);
  expect(
    record.strengthenedCampaign.cells.every(
      (cell: { result: { passed: boolean } }) => cell.result.passed,
    ),
  ).toBe(true);
  expect(retained.current.length).toBeLessThan(500_000);
  await page.reload();
  await expect(page.getByTestId("workspace-phase")).toContainText(
    "Recovery verified",
  );
  await page.getByTestId("stress-cell-0-0").click();
  await expect(page.getByTestId("execution-timeline")).toBeVisible();
});
