import { expect, test } from "@playwright/test";

const date = "2026-12-24";

async function mount(page, { eligible = true, failure } = {}) {
  const calls = [];
  const state = {
    ok: true, date, time: "15:00", shared: false, revision: 4,
    blocks: [{ title: "Pass & move", minutes: 10 }, { title: "Finish", minutes: 50 }],
  };
  await page.route("**/api/performance-load-plan**", route => {
    const req = route.request();
    const view = new URL(req.url()).searchParams.get("view");
    expect(req.headers().authorization).toBe("Bearer qa-training");
    if (view === "gps-test-report") {
      expect(req.method()).toBe("GET");
      return route.fulfill({ json: { ok: true, eligible, report: null } });
    }
    expect(view).toBe("home-test-training");
    const body = req.postDataJSON();
    calls.push(body ?? req.method());
    if (failure === 403 || (failure && body)) return route.fulfill({ status: failure, json: { ok: false } });
    if (body) {
      state.shared = body.action === "share";
      state.revision++;
    }
    return route.fulfill({ json: state });
  });
  await page.route("**/test-home-training", route => route.fulfill({
    contentType: "text/html", body: `<!doctype html>
      <link rel="stylesheet" href="/src/modules/performance/performance.css">
      <main class="pr-room"><div id="host" hidden></div></main>
      <script type="module">
        import { createGpsTestReport } from "/src/modules/performance/performance-gps-test-report.mjs";
        import { createLoadPlanApi } from "/src/modules/performance/performance-load-plan-api.mjs";
        const reports = createGpsTestReport(createLoadPlanApi(async () => "qa-training"));
        reports.mount(document.getElementById("host"));
      </script>`,
  }));
  const ready = page.waitForResponse("**/api/performance-load-plan?view=gps-test-report");
  await page.goto("/test-home-training");
  await ready;
  return { card: page.getByRole("region", { name: "FS Player test training" }), calls };
}

test("test training shares and withdraws only the current revision, independently from GPS", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 760 });
  const { card, calls } = await mount(page);
  await expect(card.getByText(/Only Test Spelare/)).toBeVisible();
  await expect(card.getByText(/24 Dec 2026 · 15:00 ET · 60 min · Expires at midnight ET/)).toBeVisible();
  await expect(card.getByRole("listitem")).toHaveText([/Pass & move.*10 min/, /Finish.*50 min/]);
  expect(await card.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await card.getByRole("button", { name: "Share test training" }).click();
  await expect(card.getByRole("status")).toContainText("Shared with Test Spelare");
  await card.getByRole("button", { name: "Withdraw test training" }).click();
  await expect(card.getByRole("status")).toContainText("withdrawn");
  expect(calls).toEqual(["GET", { action: "share", date, revision: 4 }, { action: "withdraw", date, revision: 5 }]);
});

for (const failure of [409, 503]) {
  test(`test training requires a fresh read after ${failure} and never retries the write`, async ({ page }) => {
    const { card, calls } = await mount(page, { failure });
    await card.getByRole("button", { name: "Share test training" }).click();
    await card.getByRole("button", { name: "Reload test training" }).click();
    await expect(card.getByRole("button", { name: "Share test training" })).toBeVisible();
    expect(calls).toEqual(["GET", { action: "share", date, revision: 4 }, "GET"]);
  });
}

test("test training remains hidden for ineligible Staff", async ({ page }) => {
  const { card, calls } = await mount(page, { eligible: false });
  await expect(card).toHaveCount(0);
  expect(calls).toEqual([]);
});

test("test training remains hidden if the private recipient is unavailable", async ({ page }) => {
  const { card, calls } = await mount(page, { failure: 403 });
  await expect.poll(() => calls).toEqual(["GET"]);
  await expect(card).toHaveCount(0);
  await expect(page.getByRole("region", { name: "GPS test report" })).toBeVisible();
});
