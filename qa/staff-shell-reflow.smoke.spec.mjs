import { expect, test } from "@playwright/test";

async function installLocalWorkspaceFixture(page, baseURL) {
  const origin = new URL(baseURL).origin;
  await page.route("**/*", (route) => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  await page.addInitScript(() => {
    const workspaceIds = [
      "home", "player-profiles", "schedule", "periodization", "medical-team", "session-planner",
      "set-pieces-room", "idp", "analysis-room", "performance-room", "settings",
    ];
    const roles = ["admin", "club-admin", "team-admin", "coach", "scout", "analyst", "performance", "medical", "guest"];
    localStorage.setItem("football-workspace-hub-v3", JSON.stringify({
      activeWorkspaceId: "home",
      workspaceAccess: Object.fromEntries(workspaceIds.map(id => [id, { view: roles, edit: roles }])),
    }));
  });
}

async function openStaffShell(page) {
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.__footballScienceAppReady && !document.getElementById("hubShell").hidden);
  await page.evaluate(() => document.querySelector(
    "#dashboardModalRoot:not([hidden]) :is([data-dashboard-news-dismiss], [data-dashboard-tutorial-never], [data-dashboard-modal-close])",
  )?.click());
}

test("staff navigation stays reachable in narrow and short windows", async ({ page, baseURL }) => {
  await installLocalWorkspaceFixture(page, baseURL);
  await page.setViewportSize({ width: 900, height: 320 });
  await openStaffShell(page);

  const navigation = page.getByRole("navigation", { name: "Platform sections" });
  const more = navigation.locator(".platform-nav-more-trigger");
  const morePanel = navigation.getByRole("menu", { name: "More platform sections" });

  await expect(navigation.getByRole("button", { name: "Analysis", exact: true })).toBeAttached();
  await more.focus();
  await expect(more).toBeInViewport({ ratio: 0.99 });
  await more.press("Enter");
  await expect(morePanel).toBeInViewport({ ratio: 0.99 });
  await more.press("Enter");

  await page.setViewportSize({ width: 320, height: 256 });
  const schedule = navigation.getByRole("button", { name: "Schedule", exact: true });
  await schedule.click();
  await expect(page.locator("body")).toHaveAttribute("data-active-workspace", "schedule");
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);

  const profile = page.getByRole("button", { name: "Open profile menu" });
  await profile.click();
  await expect(page.locator("#profileMenu")).toBeInViewport({ ratio: 0.99 });
  await page.keyboard.press("Escape");
  await expect(profile).toBeFocused();

  const home = navigation.getByRole("button", { name: "Home", exact: true });
  await expect(home).toBeInViewport({ ratio: 0.99 });
  await home.press("Enter");
  await expect(page.locator("body")).toHaveAttribute("data-active-workspace", "home");
  await expect(home).toHaveAttribute("aria-current", "page");
});

test("IDP focus stays editable and saves explicitly through a narrow resize", async ({ page, baseURL }) => {
  await installLocalWorkspaceFixture(page, baseURL);
  const profile = {
    playerId: "qa-player-1", playerName: "Alexandra Very Long Player Surname", position: "CMF", role: "8", status: "active",
  };
  const focus = {
    id: "focus-1", title: "Receive under pressure", description: "Synthetic training notes", focusLevel: "main",
    category: "Technical", ownerId: "coach1", reviewDate: "2026-12-08", status: "Active", rowVersion: 5, metadata: {},
  };
  const writes = [];
  await page.route(`${baseURL}/api/idp**`, async (route) => {
    const request = route.request();
    if (request.method() === "POST") {
      const body = request.postDataJSON();
      writes.push(body);
      return route.fulfill({ json: { ok: true, focus: { ...focus, ...body.focus, rowVersion: 6 } } });
    }
    const action = new URL(request.url()).searchParams.get("action");
    return route.fulfill({ json: action === "dashboard" ? { players: [{ profile, focus }] } : {
      profile, focuses: [focus], goals: [], evidence: [], interventions: [], reviews: [], clipBank: [],
    } });
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await openStaffShell(page);
  await page.getByRole("navigation", { name: "Platform sections" }).getByRole("button", { name: "IDP", exact: true }).click();
  await page.locator('[data-idp-player="qa-player-1"]').click();
  await page.getByRole("button", { name: "Edit focus: Receive under pressure" }).click();

  const dialog = page.getByRole("dialog", { name: "Edit focus", exact: true });
  const description = dialog.getByLabel("Focus areas");
  const draft = "Remember the receiving cue.\n\nKeep this line through the window change.";
  await description.fill(draft);
  await description.evaluate(input => input.setSelectionRange(3, 14));
  for (const [width, height] of [[390, 630], [768, 450], [320, 500]]) {
    await page.setViewportSize({ width, height });
    await expect(description).toBeFocused();
    await expect(description).toHaveValue(draft);
    expect(await description.evaluate(input => [input.selectionStart, input.selectionEnd])).toEqual([3, 14]);
    expect(writes).toHaveLength(0);
  }

  await dialog.getByRole("button", { name: "Save focus", exact: true }).click();
  await expect.poll(() => writes).toEqual([expect.objectContaining({
    action: "update-focus", focus: expect.objectContaining({ id: focus.id, description: draft }),
  })]);
});
