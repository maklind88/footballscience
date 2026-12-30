import { defineConfig, devices } from "@playwright/test";
import base from "./playwright.config.mjs";

const testMatch = /staff-label-reflow\.smoke\.spec\.mjs$/;
export default defineConfig({
  ...base,
  projects: [
    { name: "labels-chromium", testMatch, use: devices["Desktop Chrome"] },
    { name: "labels-webkit", testMatch, use: devices["Desktop Safari"] },
  ],
});
