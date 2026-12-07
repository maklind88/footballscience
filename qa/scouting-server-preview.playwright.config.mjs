import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: ".",
  testMatch: /scouting-server\.preview\.spec\.mjs/,
  timeout: 120_000,
  expect: { timeout: 20_000 },
  workers: 1,
  reporter: [["list"]],
  outputDir: "../test-results/scouting-server-preview",
  use: {
    ...devices["Desktop Chrome"],
    baseURL: process.env.SCOUTING_PREVIEW_BASE_URL,
    serviceWorkers: "block",
    screenshot: "only-on-failure",
    trace: "retain-on-failure",
  },
});
