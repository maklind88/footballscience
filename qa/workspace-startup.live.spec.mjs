import { test } from "./helpers/live-browser-readonly.mjs";
import { measureWorkspaceStartup } from "./helpers/workspace-startup.mjs";

// Reuse the QA session and write guard from the manual production monitor.
// Keep scheduled health checks and staging at their existing request volume.
test.use({ trace: "off", screenshot: "off", video: "off" });
const manualMonitor = process.env.GITHUB_WORKFLOW === "Production Monitor" &&
  process.env.GITHUB_EVENT_NAME === "workflow_dispatch" && process.env.LIVE_QA_EXPECT_ADMIN === "1";
test.skip(!manualMonitor, "Only sample signed-in starts during a manual production monitor.");

for (let attempt = 1; attempt <= 5; attempt++) {
  for (const workspace of ["home", "idp"]) {
    test(`authenticated workspace startup ${workspace} ${attempt}`, async ({ page, baseURL }) => {
      test.skip(new URL(baseURL).origin !== "https://footballscience.xyz", "Production only");
      const times = await measureWorkspaceStartup(page, baseURL, workspace);
      console.log("[workspace-startup] " + JSON.stringify({ attempt, ...times }));
    });
  }
}
