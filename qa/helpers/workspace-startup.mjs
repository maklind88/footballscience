// Runs only inside the QA page. Time each milestone in the browser, so a
// slow runner or a late poll cannot move a previously recorded timestamp.
function observeStartup(workspace) {
  const times = {};
  const visible = selector => Boolean(document.querySelector(selector)?.getClientRects().length);
  function frame() {
    const now = Math.round(performance.now());
    if (window.__footballScienceAppReady) times.app ??= now;
    const body = document.body;
    if (body?.classList.contains("is-authenticated") && !body.classList.contains("is-booting") &&
        visible("#hubShell") && !visible("#loginScreen")) {
      times.shell ??= now;
      if (body.dataset.activeWorkspace === workspace) {
        const content = workspace === "idp"
          ? visible("#idpWorkspace [data-idp-search]:enabled") &&
            visible("#idpWorkspace [data-idp-player], #idpWorkspace .idp-empty-row") &&
            !document.querySelector("#idpWorkspace .idp-notice:is(.is-loading,.is-warning)")
          : visible("[data-dashboard-open-presentation]:enabled") && visible("#dashboardSchedulePreview .dashboard-schedule-month-card");
        if (content) times.view ??= now;
        const state = window.footballScienceCentralState?.getStatus?.();
        if (state?.hydrated && !state.hydrating && !state.lastError) {
          times.data ??= now;
          if (content && times.app !== undefined) {
            // Only timings and a fixed workspace name leave the page.
            window.__qaWorkspaceStart = { workspace, ...times, together: now };
            return;
          }
        }
      }
    }
    if (now < 60000) requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}

export async function measureWorkspaceStartup(page, baseURL, workspace) {
  if (!["home", "idp"].includes(workspace)) throw new Error("Unknown QA workspace");
  await page.addInitScript(observeStartup, workspace);
  const url = new URL(baseURL);
  url.searchParams.set("workspace", workspace);
  await page.goto(url.href, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.__qaWorkspaceStart || document.body.dataset.appLoadError,
    null, { timeout: 60000 });
  const result = await page.evaluate(() => window.__qaWorkspaceStart);
  if (!result) throw new Error("App startup failed");
  return result;
}
