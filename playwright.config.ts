import { defineConfig, devices } from "@playwright/test";

const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? "http://localhost:3000";
const recording =
  process.env.RECORD_SHOWCASE === "1" ||
  process.argv.some(
    (arg, index, args) => arg === "--grep" && args[index + 1] === "@showcase",
  );
if (recording) process.env.RECORD_SHOWCASE = "1";

export default defineConfig({
  testDir: "./tests",
  testMatch: [
    "browser.spec.ts",
    "browser-ai-repair.spec.ts",
    "browser-connected.spec.ts",
    "browser-execution.spec.ts",
    "browser-paradox.spec.ts",
  ],
  fullyParallel: false,
  retries: process.env.CI ? 1 : 0,
  reporter: [["list"], ["html", { open: "never" }]],
  timeout: 60_000,
  use: {
    baseURL,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    video: recording
      ? { mode: "on", size: { width: 1440, height: 1000 } }
      : "off",
    ...devices["Desktop Chrome"],
    launchOptions: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH
      ? {
          executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
        }
      : undefined,
  },
  webServer: process.env.PLAYWRIGHT_BASE_URL
    ? undefined
    : {
        command: "npm run dev",
        url: baseURL,
        reuseExistingServer: !process.env.CI,
        timeout: 120_000,
      },
});
