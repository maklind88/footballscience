import { expect, test } from "@playwright/test";

const teamId = "361ac054-6a22-422e-acb8-ff9cbd423f28";
const newActionId = "d28868d7-a735-47c4-a8c6-a39c8491efcb";
const starterItems = [
  {
    id: "team-build-up-keep-control", kind: "team-principle", subPhaseId: "build-up",
    title: "Keep control through pressure", when: "", detail: "", positionIds: [], revision: 0, archived: false,
  },
  {
    id: "mini-build-up-third-player", kind: "mini-game-principle", subPhaseId: "build-up",
    title: "Find the Third", when: "", detail: "", positionIds: [], revision: 0, archived: false,
  },
  {
    id: "build-up-6-find-the-free-third-player", kind: "individual-action", subPhaseId: "build-up",
    title: "Find the free third player", when: "You receive with pressure close to you.",
    detail: "Adapt the first touch to play forward.", positionIds: ["CMF-6"], revision: 0, archived: false,
  },
  {
    id: "build-up-cb-open-line", kind: "individual-action", subPhaseId: "build-up",
    title: "Show a clear passing line", when: "The ball holder looks inside.",
    detail: "Move outside the cover shadow.", positionIds: ["CB"], revision: 0, archived: false,
  },
];

const singleTrainingId = "qa-training";
const gkSeeds = [
  { id: "gk-action-set-before-shot", revision: 0, title: "Set before the shot", when: "When the attacker draws back their foot to shoot." },
  { id: "gk-action-claim-cross", revision: 0, title: "Claim the cross", when: "When you can meet the ball above the attackers." },
];

async function mockCatalog(page, { canEdit = true, items = starterItems, extraItems = [], focuses, sessionFocuses, trainings } = {}) {
  const rows = structuredClone([...items, ...extraItems]);
  const positionFocuses = focuses && structuredClone(focuses);
  const reportsByActivity = new Map();
  const reads = [];
  const writes = [];
  const scheduled = (date) => trainings ? (trainings[date] ?? []) : [{ id: singleTrainingId, title: "Team training", time: "10:00" }];
  function scopedFocuses(date, activityId) {
    const key = `${date}:${activityId}`;
    if (!reportsByActivity.has(key)) reportsByActivity.set(key, structuredClone(sessionFocuses ?? []));
    return reportsByActivity.get(key);
  }
  await page.route("**/api/game-model**", async (route) => {
    const request = route.request();
    expect(request.headers().authorization).toBe("Bearer qa-game-model-token");
    if (request.method() === "GET") {
      const params = new URL(request.url()).searchParams;
      const date = params.get("focusDate");
      if (date) {
        const activities = scheduled(date);
        const activityId = params.get("activityId") ?? (activities.length === 1 ? activities[0].id : null);
        reads.push([date, activityId]);
        return route.fulfill({ json: {
          ok: true, teamId, canEdit, items: rows, focusSchedule: { date, activityId, activities },
          positionFocuses: activityId ? scopedFocuses(date, activityId) : [],
        } });
      }
      return route.fulfill({ json: { ok: true, teamId, canEdit, items: rows, positionFocuses } });
    }
    expect(request.method()).toBe("POST");
    const payload = request.postDataJSON();
    writes.push(payload);
    expect(payload.teamId).toBe(teamId);
    if (payload.positionFocus) {
      const { positionId, revision, items } = payload.positionFocus;
      const { focusDate, activityId } = payload;
      if (focusDate) expect(scheduled(focusDate).some(({ id }) => id === activityId)).toBeTruthy();
      const publications = focusDate ? scopedFocuses(focusDate, activityId) : positionFocuses;
      const priorIndex = publications.findIndex((record) => record.positionId === positionId);
      expect(revision).toBe(publications[priorIndex]?.revision ?? 0);
      const focus = {
        positionId, revision: revision + 1,
        items: items.map(({ id, revision: itemRevision }) => {
          if (positionId === "GK") {
            expect(focusDate).toBeTruthy();
            const seed = gkSeeds.find((row) => row.id === id && row.revision === itemRevision);
            expect(seed).toBeDefined();
            return seed;
          }
          const item = rows.find((row) =>
            row.id === id && row.revision === itemRevision && row.positionIds.includes(positionId) && !row.archived);
          expect(item).toBeTruthy();
          return { id, revision: itemRevision, title: item.title, when: item.when };
        }),
      };
      if (priorIndex === -1) publications.push(focus);
      else publications[priorIndex] = focus;
      return route.fulfill({ json: { ok: true, positionFocus: focus, ...(focusDate ? { activityId } : {}) } });
    }
    const existing = rows.find((row) => row.id === payload.item.id);
    expect(payload.item.revision ?? 0).toBe(existing?.revision ?? 0);
    const item = {
      ...existing, ...payload.item,
      id: payload.item.id || newActionId,
      archived: payload.item.archived ?? existing?.archived ?? false,
      revision: (existing?.revision ?? 0) + 1,
    };
    if (existing) Object.assign(existing, item);
    else rows.push(item);
    return route.fulfill({ json: { ok: true, item } });
  });
  return { writes, reads };
}

async function mockIdpPlayer(page) {
  const profile = { playerId: "qa-game-model-player", playerName: "Test Player", position: "CMF", role: "6", status: "active" };
  await page.route("**/api/idp**", (route) => {
    const request = route.request();
    expect(request.method()).toBe("GET");
    const action = new URL(request.url()).searchParams.get("action");
    return route.fulfill({ json: action === "dashboard" ? { players: [{ profile }] } : { profile, focuses: [] } });
  });
}

async function selectStaffWorkspace(page, id, heading) {
  const nav = page.getByRole("navigation", { name: "Platform sections" });
  const entry = nav.locator(`[data-open-workspace="${id}"]`);
  if (!await entry.isVisible()) await nav.locator(".platform-nav-more-trigger").click();
  await expect(entry).toBeVisible();
  await entry.click();
  await expect(entry).toHaveClass(/is-active/);
  const workspace = page.locator(`[data-workspace-view="${id}"].is-active`);
  await expect(workspace.getByRole("heading", { name: heading, exact: true })).toBeVisible();
  return workspace;
}

const selectGameModel = (page) => selectStaffWorkspace(page, "game-model", "Game Model");
const selectSessionPlanner = (page) => selectStaffWorkspace(page, "session-planner", "Session Planner");

async function openStaffHome(page) {
  // Enter through Home to install the fixture token before reading the catalogue.
  await page.goto("/?workspace=home", { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.__footballScienceAppReady && document.body.dataset.appReady === "true");
  await page.evaluate(() => {
    window.platformAuthStore.getAccessToken = async () => "qa-game-model-token";
  });
  const dashboardDismiss = page.locator(
    "#dashboardModalRoot button:is([data-dashboard-news-dismiss], [data-dashboard-tutorial-never], [data-dashboard-tutorial-save]):visible",
  ).first();
  if (await dashboardDismiss.isVisible()) await dashboardDismiss.click();
}

async function openGameModel(page) {
  await openStaffHome(page);
  return selectGameModel(page);
}

async function chooseBuildUp(workspace) {
  await workspace.locator('[data-gm-subphase="build-up"]').click();
}

async function showActions(workspace) {
  await workspace.getByRole("button", { name: "Individual Actions", exact: true }).click();
}

test("main navigation opens Game Model and staff can create, edit and archive an action", async ({ page }) => {
  const { writes } = await mockCatalog(page);
  await mockIdpPlayer(page);
  const workspace = await openGameModel(page);
  await chooseBuildUp(workspace);
  await workspace.getByRole("button", { name: "Team Principles", exact: true }).click();
  await expect(workspace.getByText("Keep control through pressure", { exact: true })).toBeVisible();
  await workspace.getByRole("button", { name: "Mini-Game Principles", exact: true }).click();
  await expect(workspace.getByText("Find the Third", { exact: true })).toBeVisible();

  await showActions(workspace);
  await workspace.getByRole("combobox", { name: "Position", exact: true }).selectOption("CMF-6");
  await expect(workspace.getByText("Find the free third player", { exact: true })).toBeVisible();
  await expect(workspace.getByText("Show a clear passing line", { exact: true })).toHaveCount(0);

  const actionTitle = "Create a forward angle";
  await workspace.getByRole("button", { name: "Add action", exact: true }).click();
  const editor = workspace.locator("[data-gm-editor]");
  await editor.locator('[name="title"]').fill(actionTitle);
  await editor.locator('[name="when"]').fill("The pass into midfield is available.");
  await editor.locator('[name="detail"]').fill("Show on the outside shoulder.");
  await editor.locator('[name="positionIds"][value="CMF-6"]').check();
  await editor.getByLabel("Related principle (optional)").selectOption("mini-build-up-third-player");
  await editor.getByText("Technical skills (optional)", { exact: true }).click();
  await editor.getByRole("checkbox", { name: "Directional First Touch" }).check();
  await editor.getByRole("checkbox", { name: "First-Time Set Pass" }).check();
  await editor.getByRole("button", { name: "Save action", exact: true }).click();
  await expect(workspace.getByText(actionTitle, { exact: true })).toBeVisible();
  expect(writes[0].item).toMatchObject({
    kind: "individual-action", subPhaseId: "build-up", title: actionTitle, positionIds: ["CMF-6"],
    when: "The pass into midfield is available.", detail: "Show on the outside shoulder.",
    relatedPrincipleId: "mini-build-up-third-player", technicalSkillIds: ["directional-first-touch", "first-time-set-pass"],
  });

  const editedTitle = "Create a clearer forward angle";
  await workspace.getByRole("button", { name: `Edit ${actionTitle}`, exact: true }).click();
  await editor.locator('[name="title"]').fill(editedTitle);
  await editor.getByRole("button", { name: "Save changes", exact: true }).click();
  await expect(workspace.getByText(editedTitle, { exact: true })).toBeVisible();
  expect(writes[1].item).toMatchObject({
    id: writes[0].item.id || newActionId, revision: 1, title: editedTitle,
    relatedPrincipleId: "mini-build-up-third-player", technicalSkillIds: ["directional-first-touch", "first-time-set-pass"],
  });

  const reopened = await openGameModel(page);
  await chooseBuildUp(reopened);
  await showActions(reopened);
  const action = reopened.locator(".gm-item").filter({ has: page.getByRole("heading", { name: editedTitle, exact: true }) });
  await expect(action.getByText("Related principle", { exact: true })).toBeVisible();
  await expect(action.getByText("Find the Third", { exact: true })).toBeVisible();
  const skill = action.locator("details").filter({ hasText: "Directional First Touch" });
  await skill.getByText("Directional First Touch", { exact: true }).click();
  await expect(skill.getByText("Coaching points", { exact: true })).toBeVisible();
  await expect(skill.getByText("What good looks like", { exact: true })).toBeVisible();

  const nav = page.getByRole("navigation", { name: "Platform sections" });
  await nav.locator('[data-open-workspace="idp"]').click();
  const idp = page.locator('[data-workspace-view="idp"].is-active');
  await idp.locator('[data-idp-player="qa-game-model-player"]').click();
  await idp.getByRole("button", { name: "Add focus (Main focus)", exact: true }).click();
  const focus = idp.locator("[data-idp-create-focus]");
  await focus.getByText("Use Game Model action", { exact: true }).click();
  await focus.getByRole("combobox", { name: "Sub-Phase", exact: true }).selectOption("build-up");
  await focus.getByRole("combobox", { name: "Position", exact: true }).selectOption("CMF-6");
  await expect(focus.getByRole("button", { name: `Use action: ${editedTitle}`, exact: true })).toBeVisible();
  await focus.getByRole("button", { name: "Cancel", exact: true }).click();

  await selectGameModel(page);
  await chooseBuildUp(reopened);
  await showActions(reopened);
  await reopened.getByRole("button", { name: `Archive ${editedTitle}`, exact: true }).click();
  await page.locator("[data-platform-confirm-ok]").click();
  await expect(reopened.getByText(editedTitle, { exact: true })).toHaveCount(0);
  expect(writes).toHaveLength(3);
  expect(writes[2].item).toMatchObject({
    id: writes[0].item.id || newActionId, revision: 2, archived: true,
  });
});

test("read-only staff see Game Model actions and published focus in Session Planner", async ({ page }) => {
  const { id, revision, title, when } = starterItems[2];
  const { writes } = await mockCatalog(page, {
    canEdit: false, sessionFocuses: [
      { positionId: "CMF-6", revision: 1, items: [{ id, revision, title, when }] },
      { positionId: "GK", revision: 1, items: [gkSeeds[0]] },
    ],
  });
  const workspace = await openGameModel(page);
  await chooseBuildUp(workspace);
  await showActions(workspace);
  await expect(workspace.getByText("Find the free third player", { exact: true })).toBeVisible();
  await expect(workspace.locator("[data-gm-add]")).toHaveCount(0);
  await expect(workspace.getByRole("button", { name: /^(Edit|Archive) / })).toHaveCount(0);
  await workspace.getByRole("combobox", { name: "Position", exact: true }).selectOption("CMF-6");
  await expect(workspace.getByRole("region", { name: "Player app focus", exact: true })).toHaveCount(0);

  const sessions = await selectSessionPlanner(page);
  const slot = sessions.locator(".session-blocks-card > [data-session-player-app-focus]:last-child");
  const panel = slot.getByRole("region", { name: "Player app focus", exact: true });
  await panel.getByRole("combobox", { name: "Position", exact: true }).selectOption("CMF-6");
  await expect(panel.getByRole("list", { name: "Published position focus" })).toContainText(title);
  await expect(panel.getByRole("form")).toHaveCount(0);
  await expect(panel.getByRole("button")).toHaveCount(0);
  await sessions.getByRole("button", { name: "GK mode", exact: true }).click();
  const gkPanel = slot.getByRole("region", { name: "GK app focus", exact: true });
  await expect(gkPanel.locator("header p")).toHaveText("1 published");
  await expect(gkPanel.getByRole("listitem")).toContainText(gkSeeds[0].title);
  await expect(gkPanel).not.toContainText(title);
  await expect(gkPanel.getByRole("combobox")).toHaveCount(0);
  await expect(gkPanel.getByRole("button")).toHaveCount(0);
  expect(writes).toHaveLength(0);
});

test("staff publish and remove two ordered player app actions from Session Planner", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const first = starterItems[2];
  const second = {
    ...first,
    id: "qa-midfield-position-home",
    subPhaseId: "high-press",
    title: "Keep the lane closed",
    when: "The centre-back looks forward.",
    detail: "Staff cue for coaches",
    revision: 2,
  };
  const archived = { ...second, id: "qa-midfield-home-archived", archived: true };
  const { writes } = await mockCatalog(page, { extraItems: [second, archived], focuses: [] });
  await openStaffHome(page);
  const sessions = await selectSessionPlanner(page);
  const focusDate = await sessions.locator(".session-date-pill.is-active").getAttribute("data-session-date");
  const sidebar = sessions.locator(".session-blocks-card");
  const slot = sidebar.locator(":scope > [data-session-player-app-focus]:last-child");
  const panel = slot.getByRole("region", { name: "Player app focus", exact: true });
  const position = panel.getByRole("combobox", { name: "Position", exact: true });
  await expect(position).toHaveValue("");
  await expect(position.locator("option:checked")).toHaveText(/Choose position/);
  await expect(sidebar.locator("[data-session-review-local]")).toHaveCount(0);
  await expect(slot).toHaveCSS("border-top-width", "1px");
  await expect(panel).toHaveCSS("border-top-width", "0px");
  const exercisesHeading = sidebar.getByRole("heading", { name: "Exercises", exact: true });
  await expect(panel.getByRole("heading", { name: "Player app focus", exact: true }))
    .toHaveCSS("font-size", await exercisesHeading.evaluate((heading) => getComputedStyle(heading).fontSize));
  await expect(panel.locator("time")).toHaveCount(0);
  await expect(panel).not.toContainText("Team training");
  await expect(panel.getByText("Position", { exact: true })).toHaveCount(0);
  await expect(panel.getByRole("combobox")).toHaveCount(1);
  expect(await position.evaluate((select) => select.offsetWidth)).toBe(await panel.evaluate((section) => section.clientWidth));
  await position.selectOption("CMF-6");
  const primary = panel.getByRole("combobox", { name: "Focus 1", exact: true });
  const secondary = panel.getByRole("combobox", { name: "Focus 2", exact: true });
  await expect(primary.locator(`option[value="${archived.id}"]`)).toHaveCount(0);
  await expect(primary.locator(`option[value="${starterItems[3].id}"]`)).toHaveCount(0);
  await primary.selectOption(second.id);
  await expect(secondary.locator(`option[value="${second.id}"]`)).toHaveJSProperty("disabled", true);
  await secondary.selectOption(first.id);
  expect(await panel.evaluate((section) => section.scrollWidth - section.clientWidth)).toBeLessThanOrEqual(1);

  await sessions.getByRole("button", { name: "GK mode", exact: true }).click();
  const gkPanel = slot.getByRole("region", { name: "GK app focus", exact: true });
  const gkFirst = gkPanel.getByRole("combobox", { name: "Action 1", exact: true });
  await expect(gkFirst).toHaveValue("");
  await expect(panel).toHaveCount(0);
  await expect(gkPanel.getByRole("combobox", { name: "Position", exact: true })).toHaveCount(0);
  await expect(gkPanel).not.toContainText(first.title);
  await gkFirst.selectOption("gk-action-claim-cross");
  expect(await gkPanel.evaluate((section) => section.scrollWidth - section.clientWidth)).toBeLessThanOrEqual(1);
  await sessions.getByRole("button", { name: "Team mode", exact: true }).click();
  await expect(position).toHaveValue("CMF-6");
  await expect(position.locator('option[value="GK"]')).toHaveCount(0);
  await expect(primary).toHaveValue(second.id);
  await expect(secondary).toHaveValue(first.id);
  await sessions.getByRole("button", { name: "GK mode", exact: true }).click();
  await expect(gkFirst).toHaveValue("gk-action-claim-cross");
  await sessions.getByRole("button", { name: "Team mode", exact: true }).click();

  const preview = panel.getByRole("list", { name: "Player app preview" });
  await expect(preview.getByRole("listitem")).toHaveText([
    `${second.title}${second.when}`, `${first.title}${first.when}`,
  ]);
  await expect(preview).not.toContainText(second.detail);
  expect(writes).toHaveLength(0);
  await panel.getByRole("button", { name: "Publish to player app" }).click();
  await expect(panel.getByRole("status")).toHaveText("Published to the player app.");
  expect(writes[0]).toEqual({
    teamId, focusDate, activityId: singleTrainingId, positionFocus: { positionId: "CMF-6", revision: 0, items: [
      { id: second.id, revision: second.revision }, { id: first.id, revision: first.revision },
    ] },
  });

  await position.selectOption("CB");
  await expect(panel.locator("header p")).toHaveText("Not published");
  await position.selectOption("CMF-6");
  await expect(panel.locator("header p")).toHaveText("2 published");
  await expect(primary).toHaveValue(second.id);
  await expect(secondary).toHaveValue(first.id);
  await primary.selectOption("");
  await secondary.selectOption("");
  await panel.getByRole("button", { name: "Remove player app focus" }).click();
  await expect(panel.getByRole("status")).toHaveText("Focus removed from the player app.");
  expect(writes[1]).toEqual({ teamId, focusDate, activityId: singleTrainingId, positionFocus: { positionId: "CMF-6", revision: 1, items: [] } });
});

test("Session Planner publishes and removes GK focus for the chosen training only", async ({ page }) => {
  const date = "2026-12-07";
  await page.clock.setFixedTime(new Date(`${date}T17:00:00Z`));
  const { writes } = await mockCatalog(page, {
    trainings: { [date]: [
      { id: "qa-am", title: "Morning training", time: "09:00" },
      { id: "qa-pm", title: "Afternoon training", time: "15:00" },
    ] },
  });
  await openStaffHome(page);
  const sessions = await selectSessionPlanner(page);
  await sessions.locator(`[data-session-date="${date}"]`).click();
  const team = sessions.getByRole("region", { name: "Player app focus", exact: true });
  await team.getByRole("combobox", { name: "Training session" }).selectOption("qa-pm");
  await expect(team.getByRole("combobox", { name: "Position", exact: true })).toBeVisible();
  await sessions.getByRole("button", { name: "GK mode", exact: true }).click();
  const panel = sessions.getByRole("region", { name: "GK app focus", exact: true });
  const training = panel.getByRole("combobox", { name: "Training session" });
  const primary = panel.getByRole("combobox", { name: "Action 1", exact: true });
  const secondary = panel.getByRole("combobox", { name: "Action 2", exact: true });
  const publish = panel.getByRole("button", { name: "Publish to goalkeepers", exact: true });
  const publishedStatus = panel.locator("header p");
  await expect(training).toHaveValue("qa-pm");
  await expect(publish).toBeDisabled();
  await expect(publishedStatus).toHaveCount(0);
  await expect(primary.locator("option:checked")).toHaveText("Choose action");
  const columns = await panel.locator(".gm-position-focus-fields label").evaluateAll((labels) =>
    labels.map((label) => {
      const text = document.createRange();
      text.selectNodeContents(label.firstChild);
      return [text.getClientRects().length, label.querySelector("select").offsetLeft];
    }));
  expect(columns[0][0]).toBe(1);
  expect(columns[1]).toEqual(columns[0]);
  for (const picker of [primary, secondary]) {
    const options = picker.locator('option:not([value=""])');
    await expect(options).toHaveCount(12);
    expect(await options.evaluateAll((nodes) => nodes.every((option) => option.value.startsWith("gk-action-")))).toBe(true);
  }
  await primary.selectOption("gk-action-set-before-shot");
  await expect(secondary.locator('option[value="gk-action-set-before-shot"]')).toHaveJSProperty("disabled", true);
  await secondary.selectOption("gk-action-claim-cross");
  const preview = panel.getByRole("list", { name: "Player app preview" });
  await expect(preview.getByRole("listitem")).toHaveText(gkSeeds.map(({ title, when }) => title + when));
  await expect(publishedStatus).toHaveCount(0);
  expect(writes).toHaveLength(0);
  await publish.click();
  await expect(panel.getByRole("status")).toHaveText("Published to the player app.");
  await expect(publishedStatus).toHaveText("2 published");
  const scope = { teamId, focusDate: date, activityId: "qa-pm" };
  expect(writes).toEqual([{ ...scope, positionFocus: {
    positionId: "GK", revision: 0, items: gkSeeds.map(({ id, revision }) => ({ id, revision })),
  } }]);
  await training.selectOption("qa-am");
  await expect(primary).toHaveValue("");
  await expect(secondary).toHaveValue("");
  await expect(publishedStatus).toHaveCount(0);
  await training.selectOption("qa-pm");
  await expect(primary).toHaveValue("gk-action-set-before-shot");
  await expect(secondary).toHaveValue("gk-action-claim-cross");
  await expect(publishedStatus).toHaveText("2 published");
  await primary.selectOption("");
  await secondary.selectOption("");
  await panel.getByRole("button", { name: "Remove GK focus", exact: true }).click();
  await expect(panel.getByRole("status")).toHaveText("Focus removed from the player app.");
  await expect(publishedStatus).toHaveCount(0);
  expect(writes).toHaveLength(2);
  expect(writes[1]).toEqual({ ...scope, positionFocus: { positionId: "GK", revision: 1, items: [] } });
});

test("Session Planner keeps a previously shared GK topic until replaced with an action", async ({ page }) => {
  const date = "2026-12-07";
  await page.clock.setFixedTime(new Date(`${date}T17:00:00Z`));
  const previous = { id: "gk-shot-stopping", revision: 0, title: "Shot-stopping", when: "When a shot is struck towards goal." };
  const { writes } = await mockCatalog(page, { sessionFocuses: [{ positionId: "GK", revision: 3, items: [previous] }] });
  await openStaffHome(page);
  const sessions = await selectSessionPlanner(page);
  await sessions.locator(`[data-session-date="${date}"]`).click();
  await sessions.getByRole("button", { name: "GK mode", exact: true }).click();
  const panel = sessions.getByRole("region", { name: "GK app focus" });
  const primary = panel.getByRole("combobox", { name: "Action 1" });
  await expect(panel.locator("header p")).toHaveText("1 published");
  await expect(panel).toContainText("Goalkeepers still see Shot-stopping");
  await expect(primary).toHaveValue("");
  await expect(panel.locator('option[value="gk-shot-stopping"]')).toHaveCount(0);
  await primary.selectOption(gkSeeds[1].id);
  expect(writes).toHaveLength(0);
  await panel.getByRole("button", { name: "Publish to goalkeepers" }).click();
  await expect(panel.getByRole("status")).toHaveText("Published to the player app.");
  await expect(panel).not.toContainText(previous.title);
  expect(writes[0].positionFocus).toEqual({ positionId: "GK", revision: 3, items: [{ id: gkSeeds[1].id, revision: 0 }] });
});

test("Session Planner scopes position focus to the selected date and training", async ({ page }) => {
  const date = "2026-12-07";
  const offDay = "2026-12-08";
  const action = starterItems[2];
  await page.clock.setFixedTime(new Date(`${date}T17:00:00Z`));
  const { reads, writes } = await mockCatalog(page, {
    focuses: [{ positionId: "CMF-6", revision: 4, items: [action] }],
    trainings: { [date]: [
      { id: "qa-am", title: "Morning training", time: "09:00" },
      { id: "qa-pm", title: "Afternoon training", time: "15:00" },
    ] },
  });
  await openStaffHome(page);
  const sessions = await selectSessionPlanner(page);
  await sessions.locator(`[data-session-date="${date}"]`).click();
  const panel = sessions.getByRole("region", { name: "Player app focus", exact: true });
  const training = panel.getByRole("combobox", { name: "Training session", exact: true });
  const position = panel.getByRole("combobox", { name: "Position", exact: true });
  const primary = panel.getByRole("combobox", { name: "Focus 1", exact: true });
  await expect(training).toHaveValue("");
  await expect(panel.locator("time")).toHaveCount(0);
  await expect(training.locator("option")).toHaveText(["Choose training", "09:00 · Morning training", "15:00 · Afternoon training"]);
  await expect(position).toHaveCount(0);
  await training.selectOption("qa-am");
  await position.selectOption("CMF-6");
  await expect(primary).toHaveValue("");
  await primary.selectOption(action.id);
  await training.selectOption("qa-pm");
  await expect(training).toBeFocused();
  await expect(primary).toHaveValue("");
  await primary.selectOption(action.id);
  await panel.getByRole("button", { name: "Publish to player app" }).click();
  await expect(panel.getByRole("status")).toHaveText("Published to the player app.");
  expect(writes).toEqual([{
    teamId, focusDate: date, activityId: "qa-pm",
    positionFocus: { positionId: "CMF-6", revision: 0, items: [{ id: action.id, revision: action.revision }] },
  }]);
  await sessions.locator(`[data-session-date="${offDay}"]`).click();
  await expect(panel).toContainText("No scheduled training");
  await expect(position).toHaveCount(0);
  await expect(panel.getByRole("button", { name: "Publish to player app" })).toHaveCount(0);
  await sessions.locator(`[data-session-date="${date}"]`).click();
  await expect(training).toHaveValue("");
  await training.selectOption("qa-am");
  await position.selectOption("CMF-6");
  await expect(primary).toHaveValue("");
  await training.selectOption("qa-pm");
  await expect(primary).toHaveValue(action.id);
  expect(reads).toEqual(expect.arrayContaining([[date, null], [date, "qa-am"], [date, "qa-pm"], [offDay, null]]));
});

test("Technical Skills filters position priorities and preserves the previous Game Model view", async ({ page }) => {
  const { writes } = await mockCatalog(page, { canEdit: false });
  const workspace = await openGameModel(page);
  await chooseBuildUp(workspace);
  await showActions(workspace);
  const position = workspace.getByRole("combobox", { name: "Position", exact: true });
  await position.selectOption("CMF-6");
  await workspace.getByRole("button", { name: "Technical Skills", exact: true }).click();
  const library = workspace.getByRole("region", { name: "Technical Skills", exact: true });
  await expect(library).toBeVisible();
  await expect(position).toHaveValue("");
  await position.selectOption("CB");
  const core = library.getByRole("region", { name: "Core Skills" });
  const priorities = library.getByRole("region", { name: "Position Priorities" });
  await expect(core.getByText("Pass Weight & Accuracy", { exact: true })).toBeVisible();
  await expect(priorities.getByText(/^Curled Pass\b/)).toBeVisible();
  await expect(priorities.getByText(/^Receiving on the Move\b/)).toHaveCount(0);
  await page.setViewportSize({ width: 320, height: 764 });
  expect(await library.evaluate((element) => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1);
  await workspace.getByRole("button", { name: "Back to Game Model", exact: true }).click();
  await expect(position).toHaveValue("CMF-6");
  await expect(workspace.locator("[data-gm-subphase-select]")).toHaveValue("build-up");
  await expect(workspace.getByText("Find the free third player", { exact: true })).toBeVisible();
  expect(writes).toHaveLength(0);
});

test("action editing keeps an archived principle link until staff remove it", async ({ page }) => {
  const items = structuredClone(starterItems);
  items[1].archived = true;
  items[2].relatedPrincipleId = items[1].id;
  items[2].technicalSkillIds = ["first-time-set-pass"];
  items.push({ ...items[0], id: "other-phase-principle", subPhaseId: "creating-phase", title: "Create width" });
  const { writes } = await mockCatalog(page, { items });
  const workspace = await openGameModel(page);
  await chooseBuildUp(workspace);
  await showActions(workspace);

  const title = items[2].title;
  const action = workspace.locator(".gm-item").filter({ has: page.getByRole("heading", { name: title, exact: true }) });
  await expect(action.getByText("Find the Third (archived)", { exact: true })).toBeVisible();
  const editButton = action.getByRole("button", { name: `Edit ${title}`, exact: true });
  await editButton.click();
  const editor = workspace.getByRole("form", { name: "Edit action" });
  const principle = editor.getByLabel("Related principle (optional)");
  await expect(principle).toHaveValue(items[1].id);
  await expect(principle.locator("option:disabled:checked")).toHaveText("Find the Third (archived)");
  await expect(principle.getByRole("option", { name: "Create width" })).toHaveCount(0);
  await expect(principle.getByRole("option", { name: "Keep control through pressure" })).toHaveCount(1);
  await editor.getByRole("textbox", { name: "Detail", exact: true }).fill("Open the passing angle first.");
  const saveChanges = editor.getByRole("button", { name: "Save changes", exact: true });
  await saveChanges.click();
  await expect(editor).toBeHidden();
  expect(writes.at(-1).item).toMatchObject({ relatedPrincipleId: items[1].id, technicalSkillIds: ["first-time-set-pass"] });

  await editButton.click();
  await principle.selectOption("");
  await editor.getByText("Technical skills (optional)", { exact: true }).click();
  const checkbox = editor.getByRole("checkbox", { name: "First-Time Set Pass" });
  await expect(checkbox).toBeChecked();
  await checkbox.uncheck();
  await saveChanges.click();
  await expect(editor).toBeHidden();
  expect(writes.at(-1).item).toMatchObject({ relatedPrincipleId: null, technicalSkillIds: [] });
  await expect(action.getByText("Related principle", { exact: true })).toHaveCount(0);
  await expect(action.getByText("Technical Skills", { exact: true })).toHaveCount(0);
});

test("staff can manage principles from the tabs and each row", async ({ page }) => {
  await page.setViewportSize({ width: 1418, height: 764 });
  const { writes } = await mockCatalog(page);
  const workspace = await openGameModel(page);
  await chooseBuildUp(workspace);
  const tabs = workspace.getByRole("navigation", { name: "Game Model sections" });
  const addPrinciple = workspace.getByRole("button", { name: "Add principle", exact: true });
  const wideTabs = await tabs.boundingBox();
  const wideAdd = await addPrinciple.boundingBox();
  expect(wideAdd.x).toBeGreaterThan(wideTabs.x + wideTabs.width);
  expect(wideAdd.y).toBeLessThan(wideTabs.y + wideTabs.height);

  for (const [section, kind, title] of [
    ["Team Principles", "team-principle", "Create a free passing lane"],
    ["Mini-Game Principles", "mini-game-principle", "Move as the pass travels"],
  ]) {
    await workspace.getByRole("button", { name: section, exact: true }).click();
    await addPrinciple.click();
    const editor = workspace.getByRole("form", { name: "Add principle" });
    await editor.getByLabel("Principle", { exact: true }).fill(title);
    await editor.getByLabel("Detail", { exact: true }).fill("Make the next pass possible.");
    await editor.getByRole("button", { name: "Save principle", exact: true }).click();
    await expect(workspace.getByRole("heading", { name: title, exact: true })).toBeVisible();
    const created = writes.at(-1).item;
    expect(created).toMatchObject({ kind, title, subPhaseId: "build-up", positionIds: [], revision: 0 });

    await workspace.getByRole("button", { name: `Edit ${title}`, exact: true }).click();
    const edit = workspace.getByRole("form", { name: "Edit principle" });
    await edit.locator('[name="detail"]').fill("Show before the ball arrives.");
    await edit.getByRole("button", { name: "Save changes", exact: true }).click();
    await expect(workspace.getByText("Show before the ball arrives.", { exact: true })).toBeVisible();
    expect(writes.at(-1).item).toMatchObject({ id: created.id, kind, revision: 1, detail: "Show before the ball arrives." });
  }
  expect(writes).toHaveLength(4);

  const title = "Find the Third";
  const more = workspace.getByLabel(`More options for ${title}`, { exact: true });
  const archive = workspace.getByRole("button", { name: `Archive ${title}`, exact: true });
  await expect(workspace.getByRole("button", { name: `Edit ${title}`, exact: true })).toBeVisible();
  await expect(archive).toBeHidden();
  await more.press("Enter");
  await expect(archive).toBeVisible();
  await archive.press("Escape");
  await expect(archive).toBeHidden();
  await expect(more).toBeFocused();

  await more.press("Space");
  await archive.press("Enter");
  const confirmation = page.getByRole("dialog", { name: "Archive this item?" });
  await confirmation.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(more).toBeFocused();
  await expect(archive).toBeHidden();
  expect(writes).toHaveLength(4);

  await page.setViewportSize({ width: 390, height: 764 });
  const narrowTabs = await tabs.boundingBox();
  const narrowAdd = await addPrinciple.boundingBox();
  expect(narrowAdd.y).toBeGreaterThanOrEqual(narrowTabs.y + narrowTabs.height);
  await more.click();
  const narrowArchive = await archive.boundingBox();
  expect(narrowArchive.x).toBeGreaterThanOrEqual(0);
  expect(narrowArchive.x + narrowArchive.width).toBeLessThanOrEqual(390);
  await archive.click();
  await confirmation.getByRole("button", { name: "Archive", exact: true }).click();
  await expect(workspace.getByRole("heading", { name: title, exact: true })).toHaveCount(0);
  expect(writes.at(-1).item).toMatchObject({ id: "mini-build-up-third-player", archived: true });

  await workspace.getByRole("button", { name: "Show archived (1)", exact: true }).click();
  await workspace.getByRole("button", { name: `Restore ${title}`, exact: true }).click();
  await expect(workspace.getByRole("heading", { name: title, exact: true })).toBeVisible();
  expect(writes.at(-1).item).toMatchObject({ id: "mini-build-up-third-player", archived: false });
});

test("Game Model uses the available width and switches to a compact sub-phase selector", async ({ page }) => {
  await page.setViewportSize({ width: 1418, height: 764 });
  await mockCatalog(page);
  const workspace = await openGameModel(page);
  const phaseList = workspace.getByRole("navigation", { name: "Game Model sub-phases" });
  const phaseSelect = workspace.locator("[data-gm-subphase-select]");
  await expect(phaseList).toBeVisible();
  await expect(phaseList.getByRole("heading", { name: "In Possession", exact: true })).toBeVisible();
  await expect(phaseList.getByRole("heading", { name: /^(Offensive|Defensive) Transition$/ })).toHaveCount(0);
  for (const label of ["Offensive Transition", "Defensive Transition"]) {
    await phaseList.getByRole("button", { name: label, exact: true }).click();
    await expect(workspace.getByRole("heading", { name: label, exact: true })).toBeVisible();
  }
  await chooseBuildUp(workspace);
  await showActions(workspace);

  for (const width of [1418, 1920, 1024, 820, 390, 320]) {
    await page.setViewportSize({ width, height: 764 });
    const dimensions = await workspace.evaluate((view) => {
      const mount = view.querySelector("#gameModelWorkspace");
      const layout = mount.querySelector(".gm-layout");
      const main = mount.querySelector(".gm-main");
      return {
        available: view.clientWidth,
        mount: mount.clientWidth,
        layout: layout.clientWidth,
        main: main.clientWidth,
        overflow: Math.max(layout.scrollWidth - layout.clientWidth, main.scrollWidth - main.clientWidth),
      };
    });
    expect(Math.abs(dimensions.mount - dimensions.available), `width ${width}`).toBeLessThanOrEqual(1);
    expect(dimensions.overflow, `width ${width}`).toBeLessThanOrEqual(1);
    if (dimensions.mount <= 760) {
      await expect(phaseList).toBeHidden();
      await expect(phaseSelect).toHaveValue("build-up");
      expect(dimensions.main).toBe(dimensions.layout);
    } else {
      await expect(phaseList).toBeVisible();
      await expect(phaseSelect).toBeHidden();
      expect(dimensions.layout - dimensions.main).toBeGreaterThan(160);
    }
  }

  await expect(phaseSelect.locator('optgroup[label="In Possession"]')).toHaveCount(1);
  for (const label of ["Offensive Transition", "Defensive Transition"]) {
    await expect(phaseSelect.locator(":scope > option").filter({ hasText: label })).toHaveCount(1);
    await phaseSelect.selectOption({ label });
    await expect(workspace.locator("[data-gm-heading]")).toHaveText(label);
  }
  await expect(workspace.getByRole("combobox", { name: "Position", exact: true })).toBeVisible();
  await workspace.getByRole("button", { name: "Add action", exact: true }).click();
  const editor = workspace.getByRole("form", { name: "Add action" });
  await expect(editor.getByRole("button", { name: "Save action", exact: true })).toBeVisible();
  expect(await editor.evaluate((form) => form.scrollWidth - form.clientWidth)).toBeLessThanOrEqual(1);
  await editor.getByRole("button", { name: "Cancel", exact: true }).click();
});
