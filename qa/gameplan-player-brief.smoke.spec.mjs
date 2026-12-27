import { expect, test } from "@playwright/test";

async function dismissDashboardModal(page) {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const isOpen = await page.evaluate(() => {
      const modalRoot = document.getElementById("dashboardModalRoot");
      return Boolean(modalRoot && !modalRoot.hidden);
    });

    if (!isOpen) {
      return;
    }

    const closeButton = page
      .locator(
        "button[data-dashboard-news-dismiss], button[data-dashboard-tutorial-never], button[data-dashboard-tutorial-save], button[data-dashboard-modal-close]"
      )
      .first();

    if ((await closeButton.count()) > 0) {
      await closeButton.click({ force: true });
    }

    await page.waitForTimeout(150);
  }
}

async function bootApp(page) {
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await expect(page.locator("#hubShell")).toBeVisible();
  await expect(page.locator("#loginScreen")).toBeHidden();
  await page.waitForFunction(() => Boolean(window.footballScienceDataSafety), null, { timeout: 15_000 });
  await dismissDashboardModal(page);
}

async function openWorkspace(page, workspaceId, viewId = workspaceId) {
  await dismissDashboardModal(page);
  await page.evaluate((targetWorkspaceId) => {
    window.dispatchEvent(new CustomEvent("platform:open-workspace", { detail: { workspaceId: targetWorkspaceId } }));
  }, workspaceId);
  await expect(page.locator(`[data-workspace-view="${viewId}"].is-active`)).toBeVisible();
}

async function seedGameplanEvidenceSources(page, hasSavedPlan = false, savedPlanFields = {}) {
  await page.addInitScript(({ savedPlan, fields }) => {
    if (!localStorage.getItem("football-gameplan-v1")) {
      localStorage.setItem("football-gameplan-v1", JSON.stringify({
        activeGameplanId: "qa-past-plan",
        gameplans: [
          { id: "qa-past-plan", date: "2026-05-09", title: "Past Opponent" },
          ...(savedPlan ? [{ id: "qa-saved-plan", matchEventId: "qa-gameplan-match", date: "2026-06-03", title: "Rivals FC", ...fields }] : []),
        ],
      }));
    }
    window.localStorage.setItem(
      "football-schedule-v1",
      JSON.stringify({
        importVersion: "ncc-2026-numbers-v1",
        selectedYear: 2026,
        selectedMonthIndex: 5,
        selectedDate: "2026-06-03",
        viewMode: "month",
        overviewSpan: 6,
        events: [
          { id: "qa-previous-match", date: "2026-05-28", type: "match", title: "Previous Match" },
          {
            id: "qa-gameplan-match",
            date: "2026-06-03",
            time: "19:00",
            type: "match",
            title: "Rivals FC",
            location: "Home Stadium",
            competition: "League",
          },
        ],
      })
    );
    window.localStorage.setItem(
      "football-player-profiles-v1",
      JSON.stringify({
        players: [
          { id: "qa-player-1", name: "QA Captain", number: "6", position: "Midfielder", rosterOrder: 1 },
          { id: "qa-player-2", name: "QA Forward", number: "9", position: "Forward", rosterOrder: 2 },
          { id: "qa-player-3", name: "QA Keeper", number: "1", position: "Goalkeeper", rosterOrder: 3 },
        ],
      })
    );
    window.localStorage.setItem(
      "football-session-planner-v3",
      JSON.stringify({
        selectedDate: "2026-05-30",
        sessions: {
          "2026-05-31": {
            date: "2026-05-31",
            blocks: [{ id: "qa-follow-up", phase: "In Possession", principles: "QA previous match session review" }],
          },
          "2026-05-30": {
            id: "session-2026-05-30",
            date: "2026-05-30",
            title: "Training Session",
            theme: "Build and press",
            selectedBlockId: "qa-build",
            blocks: [
              {
                id: "qa-build",
                title: "Build-up Rhythm",
                focus: "Create angles and find the third player",
                phase: "In Possession",
                subPhase: "Build Up",
                principles: "Create width, scan early, play away from pressure.",
              },
              {
                id: "qa-press",
                title: "Pressing Game",
                focus: "Mini-game constraint",
                phase: "Out of Possession",
                subPhase: "High Press",
                principles: "Jump on backwards pass, protect central lane.",
              },
              {
                id: "qa-recover",
                phase: "Defensive Transition",
                principles: "Protect the middle after a turnover.",
              },
              {
                id: "qa-regain",
                phase: "Offensive Transition",
                principles: "Play forward after the regain.",
              },
            ],
          },
        },
      })
    );
    window.localStorage.setItem(
      "football-periodization-v2",
      JSON.stringify({
        selectedYear: 2026,
        selectedMonthIndex: 4,
        selectedDate: "2026-05-30",
        days: {
          "2026-05-31": {
            matchDay: "Match Day +3",
            matchPhases: ["In Possession"],
            teamPrinciples: ["QA previous match periodization review"],
          },
          "2026-05-30": {
            daySchedule: "Training",
            matchDay: "Match Day -4",
            matchPhases: ["In Possession", "Out of Possession"],
            subPhases: ["Build Up", "High Press"],
            teamPrinciples: ["Create width", "Protect central lane"],
            miniGamePrinciples: ["FT3 (Find the Third)", "Counterpress five seconds"],
          },
        },
      })
    );
    window.localStorage.setItem(
      "football-dashboard-presentation-mode-v1",
      JSON.stringify({
        decks: {
          "2026-05-30": {
            updatedAt: "2026-06-01T12:00:00.000Z",
            infoSlides: [
              { layout: "match-squad", matchSquadPlayerIds: ["qa-player-1", "qa-player-2", "qa-player-3", "qa-no-longer-in-roster"] },
              {
                layout: "starting-xi",
                formation: "4-3-3",
                lineup: { gk: "qa-player-3", cm: "qa-player-1" },
              },
            ],
          },
        },
      })
    );
    window.localStorage.setItem(
      "football-analysis-room-v1",
      JSON.stringify({
        clips: [
          {
            id: "qa-analysis-clip-1",
            title: "Opponent build-up clip",
            note: "Their left centre-back receives free before the press cue.",
            clipUrl: "https://example.com/opponent-build-up.mp4",
            confidence: "high",
          },
        ],
      })
    );
    window.localStorage.setItem(
      "football-scouting-v1",
      JSON.stringify({
        reports: [
          {
            id: "qa-opposition-report-1",
            type: "opposition",
            title: "Opposition memo: left-side build",
            summary: "Scouting report links the clip to opponent build-up behaviour.",
            confidence: 4,
            createdAt: "2026-05-20T12:00:00.000Z",
          },
        ],
        targets: [
          {
            id: "qa-target-1",
            name: "Rivals FC winger",
            position: "LW",
            priority: "high",
            notes: "Back-post threat from early crosses.",
          },
        ],
      })
    );
  }, { savedPlan: hasSavedPlan, fields: savedPlanFields });
}

test("Gameplan preview keeps the create action with the fixture and groups unset selections", async ({ page }, testInfo) => {
  await page.clock.setFixedTime(new Date("2026-12-04T12:00:00Z"));
  await page.addInitScript(() => {
    localStorage.setItem("football-schedule-v1", JSON.stringify({
      importVersion: "ncc-2026-numbers-v1",
      events: [
        { id: "qa-fixture-preview", date: "2026-12-06", type: "match", title: "Riverside FC" },
        { id: "qa-fixture-long", date: "2026-12-10", type: "match", title: "A Longer Opponent Name in the Invitational Cup" },
      ],
    }));
  });
  await bootApp(page);
  await openWorkspace(page, "gameplan");

  const view = page.locator("#gameplanWorkspace");
  const fixture = view.locator(".gp-command-fixture");
  const create = fixture.getByRole("button", { name: "Create plan", exact: true });
  const matchSelection = view.getByRole("region", { name: "Match selection", exact: true });
  const picker = view.getByRole("combobox", { name: "Select match plan" });
  await expect(fixture.getByRole("heading", { name: "Riverside FC", exact: true })).toBeVisible();
  await expect(create).toHaveAttribute("data-gameplan-create-match", "qa-fixture-preview");
  await expect(view.getByRole("region", { name: "Match focus" })).toContainText("No training focus available.");
  await expect(matchSelection).toContainText("Not selected");
  await expect(matchSelection).toContainText("Match squad not set");
  await expect(matchSelection.getByRole("button", { name: "Presentation", exact: true })).toBeVisible();
  await expect(matchSelection.locator(".gp-command-pitch")).toHaveCount(0);
  await page.screenshot({ path: testInfo.outputPath("gameplan-preview-desktop.png") });

  await page.setViewportSize({ width: 390, height: 844 });
  const longFixture = picker.getByRole("option", { name: /A Longer Opponent Name/ });
  await picker.selectOption(await longFixture.getAttribute("value"));
  await expect(create).toHaveAttribute("data-gameplan-create-match", "qa-fixture-long");
  expect(await fixture.evaluate((element) => {
    const title = element.querySelector("h2").getBoundingClientRect();
    const action = element.querySelector("button").getBoundingClientRect();
    const bounds = element.getBoundingClientRect();
    return action.right <= bounds.right + 1 && (action.left >= title.right - 1 || action.top >= title.bottom - 1);
  })).toBe(true);
  expect(await view.evaluate((element) => element.scrollWidth <= element.clientWidth + 1)).toBe(true);
  await page.screenshot({ path: testInfo.outputPath("gameplan-preview-mobile.png"), fullPage: true });
  await view.getByRole("button", { name: "Go to next match", exact: true }).click();
  await create.click();
  await expect(create).toHaveCount(0);
  await expect(view.getByRole("navigation", { name: "Gameplan sections" })).toBeVisible();
});

test("Gameplan keeps one clear current section and separates plan actions", async ({ page }, testInfo) => {
  await page.clock.setFixedTime(new Date("2026-06-03T12:00:00Z"));
  await seedGameplanEvidenceSources(page, true);
  await page.setViewportSize({ width: 1418, height: 756 });
  await bootApp(page);
  await openWorkspace(page, "gameplan");

  const toolbar = page.locator("#gameplanWorkspace .gp-command-toolbar");
  const nav = toolbar.getByRole("navigation", { name: "Gameplan sections" });
  const tabs = nav.getByRole("button");
  const current = nav.locator('[aria-current="page"]');
  const actions = toolbar.getByRole("group", { name: "Plan actions" });
  const edit = actions.getByRole("button", { name: "Edit plan", exact: true });
  const done = actions.getByRole("button", { name: "Done", exact: true });
  await expect(tabs).toHaveText(["Plan", "Staff", "Player Brief", "Matchday"]);
  await expect(current).toHaveText("Plan");
  await expect(actions.getByRole("button")).toHaveCount(1);
  await edit.press("Enter");
  await expect(done).toBeFocused();
  await expect(page.getByRole("textbox", { name: "Match intention", exact: true })).toBeVisible();
  await done.press("Enter");
  await expect(edit).toBeFocused();
  await expect(page.getByRole("textbox", { name: "Match intention", exact: true })).toHaveCount(0);

  for (const name of ["Staff", "Player Brief", "Matchday"]) {
    await nav.getByRole("button", { name, exact: true }).press("Enter");
    await expect(current).toHaveText(name);
    await expect(current).toBeFocused();
    await expect(actions).toHaveCount(0);
  }
  expect(await current.evaluate((button) => getComputedStyle(button).backgroundColor))
    .not.toBe(await tabs.first().evaluate((button) => getComputedStyle(button).backgroundColor));
  await toolbar.screenshot({ path: testInfo.outputPath("gameplan-navigation-desktop.png") });

  await page.setViewportSize({ width: 320, height: 760 });
  await expect(current).toBeVisible();
  expect(await nav.evaluate((element) => {
    const bounds = element.getBoundingClientRect();
    return Array.from(element.querySelectorAll("button"), (button) => {
      const rect = button.getBoundingClientRect();
      const label = document.createRange();
      label.selectNodeContents(button);
      return rect.height >= 44 && rect.left >= bounds.left && rect.right <= bounds.right + 1 &&
        Math.abs(rect.top - bounds.top) < 1 && label.getClientRects().length === 1;
    }).every(Boolean);
  })).toBe(true);
  await toolbar.screenshot({ path: testInfo.outputPath("gameplan-navigation-mobile.png") });
});

test("Gameplan Matchday reads first, opens editing on demand and shows saved priorities", async ({ page }, testInfo) => {
  await page.clock.setFixedTime(new Date("2026-06-03T12:00:00Z"));
  await page.setViewportSize({ width: 1418, height: 756 });
  await seedGameplanEvidenceSources(page, true);
  await bootApp(page);
  await openWorkspace(page, "gameplan");
  const view = page.locator("#gameplanWorkspace");
  const matchday = view.getByRole("button", { name: "Matchday", exact: true });
  const edit = view.getByRole("button", { name: "Edit matchday", exact: true });
  const done = view.getByRole("button", { name: "Done", exact: true });
  const read = view.getByRole("region", { name: "Matchday briefing" });
  const editor = view.getByRole("region", { name: "Edit matchday" });
  await matchday.click();
  await expect(read).toHaveText("Nothing planned for matchday yet.");
  await expect(editor).toHaveCount(0);
  const snapshot = () => page.evaluate(() => localStorage.getItem("football-gameplan-v1"));
  const beforeEdit = await snapshot();
  await edit.press("Enter");
  await expect(done).toBeFocused();
  await editor.getByRole("button", { name: "Add observation" }).click();
  const observation = editor.getByRole("textbox", { name: "Observation", exact: true });
  await expect(observation).toBeFocused();
  expect(await snapshot()).toBe(beforeEdit);
  await observation.fill("Rivals switch to a back three");
  await editor.getByRole("textbox", { name: "Halftime message" }).fill("Stay connected when we press");
  await editor.getByRole("button", { name: "Add trigger" }).click();
  await editor.getByRole("textbox", { name: "Decision trigger title" }).fill("Switch the press");
  await editor.getByRole("textbox", { name: "If", exact: true }).fill("Rivals build with three");
  await editor.getByRole("textbox", { name: "Then", exact: true }).fill("Move the winger inside");
  await editor.getByRole("button", { name: "Add item", exact: true }).click();
  await editor.getByRole("textbox", { name: "Checklist item", exact: true }).fill("Confirm the press with staff");
  await editor.getByRole("checkbox").check();
  await editor.getByRole("textbox", { name: "Lessons", exact: true }).fill("Train the winger cue");
  await done.press("Enter");
  await expect(edit).toBeFocused();
  await expect(read.locator("input, textarea, select")).toHaveCount(0);
  await expect(read.getByRole("heading", { level: 2 })).toHaveText([
    "Halftime", "Decision triggers", "Matchday checklist", "Observations", "After action",
  ]);
  await expect(read).toContainText("Stay connected when we press");
  await expect(read).toContainText("Move the winger inside");
  await expect(read).toContainText("1/1 complete");
  await expect(read.getByText("Risks", { exact: true })).toHaveCount(0);
  await expect(read.getByText("Rivals switch to a back three")).toBeHidden();
  await read.getByText("Observations", { exact: true }).click();
  await expect(read.getByText("Rivals switch to a back three")).toBeVisible();
  await expect(read.getByText("Train the winger cue")).toBeHidden();
  await read.getByText("After action", { exact: true }).click();
  await expect(read.getByText("Train the winger cue")).toBeVisible();
  await read.screenshot({ path: testInfo.outputPath("gameplan-matchday-desktop.png") });

  await page.setViewportSize({ width: 390, height: 844 });
  expect(await view.evaluate((element) => element.scrollWidth <= element.clientWidth + 1)).toBe(true);
  await read.screenshot({ path: testInfo.outputPath("gameplan-matchday-mobile.png") });
  await edit.click();
  await view.getByRole("button", { name: "Plan", exact: true }).click();
  await expect(view.getByRole("button", { name: "Edit plan", exact: true })).toBeVisible();
  await matchday.click();
  await expect(editor).toHaveCount(0);
  await page.reload({ waitUntil: "domcontentloaded" });
  await openWorkspace(page, "gameplan");
  await matchday.click();
  await expect(read).toContainText("Stay connected when we press");
  await expect(editor).toHaveCount(0);
});

test("Gameplan locked sections remain read-only", async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-06-03T12:00:00Z"));
  await seedGameplanEvidenceSources(page, true, { status: "locked", live: { halftime: { keyMessage: "Locked halftime cue" } } });
  await bootApp(page);
  await openWorkspace(page, "gameplan");
  await page.getByRole("button", { name: "Matchday", exact: true }).click();
  await expect(page.getByRole("region", { name: "Matchday briefing" })).toContainText("Locked halftime cue");
  await expect(page.getByRole("button", { name: "Edit matchday", exact: true })).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Edit matchday" })).toHaveCount(0);
  const view = page.locator("#gameplanWorkspace");
  for (const name of ["Staff", "Player Brief"]) {
    await view.getByRole("button", { name, exact: true }).click();
    await expect(view.getByRole("button", { name: /^Edit / })).toHaveCount(0);
    await expect(view.locator(".gp-command-content").locator("textarea, input, [data-gameplan-publish-player-brief], [data-gameplan-approve-meeting]")).toHaveCount(0);
  }
});

test("Gameplan Staff and Player Brief open for reading and preserve scoped changes", async ({ page }, testInfo) => {
  await page.clock.setFixedTime(new Date("2026-06-03T12:00:00Z"));
  await seedGameplanEvidenceSources(page, true);
  await page.setViewportSize({ width: 1180, height: 763 });
  await bootApp(page);
  await openWorkspace(page, "gameplan");
  const view = page.locator("#gameplanWorkspace");
  const button = (name) => view.getByRole("button", { name, exact: true });
  const stored = () => page.evaluate(() => localStorage.getItem("football-gameplan-v1"));
  const initial = await stored();
  const brief = view.getByRole("region", { name: "Player brief overview" });
  const staff = view.getByRole("region", { name: "Staff briefing" });
  await button("Player Brief").click();
  await expect(brief).toHaveText("No player brief yet.");
  await expect(brief.locator("textarea, input")).toHaveCount(0);
  await button("Edit brief").press("Enter");
  await expect(button("Done")).toBeFocused();
  await button("Staff").click();
  await expect(staff).toHaveText("No staff assignments or meeting notes yet.");
  await button("Edit staff").press("Enter");
  await expect(button("Done")).toBeFocused();
  expect(await stored()).toBe(initial);
  await button("Add role").click();
  const owner = await page.evaluate(() => window.platformAuthStore.getCurrentUser().id);
  await view.getByRole("combobox", { name: "Owner" }).selectOption(owner);
  await view.getByRole("textbox", { name: "Role", exact: true }).fill("Assistant coach");
  await view.getByRole("textbox", { name: "Area", exact: true }).fill("Right channel");
  await view.getByRole("textbox", { name: "Watch for" }).fill("Their fullback stepping in");
  await view.getByRole("textbox", { name: "Decision trigger" }).fill("Switch the press");
  await view.getByRole("textbox", { name: "Halftime report" }).fill("Count overloads");
  await view.getByRole("textbox", { name: "Decisions locked" }).fill("Cover the return pass");
  await button("Done").click();
  await expect(button("Edit staff")).toBeFocused();
  await expect(staff.getByRole("heading", { name: "My responsibilities" })).toBeVisible();
  for (const text of ["Right channel", "Their fullback stepping in", "Switch the press", "Count overloads", "Cover the return pass"]) {
    await expect(staff.getByText(text, { exact: true })).toHaveCount(1);
  }
  await expect(staff.locator("textarea, input")).toHaveCount(0);
  await button("Player Brief").click();
  await expect(brief).toBeVisible();
  await button("Edit brief").click();
  await button("Match squad").click();
  await expect(view.locator("[data-gameplan-player-audience]:checked")).toHaveCount(3);
  await button("None").click();
  await view.getByRole("textbox", { name: "Headline" }).fill("Win the second ball");
  await view.getByRole("textbox", { name: "Message" }).fill("Stay together <inside> & cover");
  await button("Done").click();
  await expect(button("Publish brief")).toHaveCount(0);
  await expect(brief).toContainText("No players selected.");
  await button("Edit brief").click();
  const keeper = view.locator('[data-gameplan-player-audience="qa-player-3"]');
  await keeper.press("Space");
  await expect(keeper).toBeFocused();
  await view.getByText("Individual notes", { exact: true }).click();
  await view.locator("summary").filter({ hasText: "QA Keeper" }).click();
  await view.getByRole("textbox", { name: "Player note" }).fill("Start high");
  const forward = view.locator('[data-gameplan-player-audience="qa-player-2"]');
  await forward.check();
  await expect(view.getByRole("textbox", { name: "Player note" })).toHaveValue("Start high");
  await forward.uncheck();
  await view.screenshot({ path: testInfo.outputPath("brief-editor.png") });
  await button("Done").click();
  await expect(button("Edit brief")).toBeFocused();
  await expect(brief).toContainText("Stay together <inside> & cover");
  await expect(brief).not.toContainText("Count overloads");
  await expect(brief).not.toContainText("QA Forward");
  await expect(brief.getByText("Start high")).toBeHidden();
  await brief.getByText("Recipients (1)").click();
  await expect(brief.getByText("Start high")).toBeVisible();
  await expect(brief.getByRole("button", { name: "Publish brief" })).toBeVisible();
  await expect(view.locator("[data-gameplan-player-brief-link]")).toHaveCount(0);
  await view.screenshot({ path: testInfo.outputPath("brief-overview.png") });
  await button("Staff").click();
  await expect(staff).toContainText("Keeper brief");
  await expect(staff).toContainText("Start high");
  await view.screenshot({ path: testInfo.outputPath("staff-overview.png") });
  await button("Player Brief").click();
  await button("Edit brief").click();
  await page.reload({ waitUntil: "domcontentloaded" });
  await openWorkspace(page, "gameplan");
  await button("Player Brief").click();
  await expect(brief).toContainText("Draft");
  await expect(brief).toContainText("Win the second ball");
  await expect(brief).toContainText("Start high");
  await page.setViewportSize({ width: 320, height: 760 });
  for (const [tab, edit] of [["Player Brief", "Edit brief"], ["Staff", "Edit staff"]]) {
    await button(tab).click();
    await button(edit).click();
    expect(await view.evaluate((element) => element.scrollWidth <= element.clientWidth + 1)).toBe(true);
    await page.screenshot({ path: testInfo.outputPath(`${tab}-editor-mobile.png`) });
    await button("Done").click();
    expect(await view.evaluate((element) => element.scrollWidth <= element.clientWidth + 1)).toBe(true);
    await page.screenshot({ path: testInfo.outputPath(`${tab}-overview-mobile.png`) });
  }
});

test("Gameplan Player Brief portal is audience-gated and records player receipts", async ({ context, page }) => {
  const pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));

  await page.clock.setFixedTime(new Date("2026-06-03T12:00:00Z"));
  await seedGameplanEvidenceSources(page);
  await bootApp(page);
  await openWorkspace(page, "gameplan");
  await expect(page.locator("#gameplanWorkspace .gameplan-shell")).toBeVisible();
  await expect(page.locator("#gameplanWorkspace .workspace-top-card h1")).toHaveText("Gameplan");
  await expect(page.locator("#gameplanWorkspace .gp-command-identity h2")).toHaveText("Rivals FC");
  const preparation = page.getByRole("region", { name: "Training this week" });
  const focusPanel = page.getByRole("region", { name: "Match focus" });
  await expect(focusPanel.locator(".is-suggestion")).toHaveCount(3);
  await expect(preparation.locator(".gp-command-candidate").first()).toBeHidden();
  await preparation.getByText("Training sources", { exact: true }).click();
  await expect(preparation).toContainText("Create width");
  await expect(preparation).not.toContainText(/QA previous match/);
  await expect(page.locator(".gp-command-lineup")).toContainText("QA Captain");
  await expect(page.getByRole("heading", { name: "Bench 1", exact: true })).toBeVisible();
  await expect(page.locator(".gp-command-bench-list article")).toHaveCount(1);
  await page.locator("[data-gameplan-open-select]").selectOption("qa-past-plan");
  await expect(page.locator(".gp-command-identity")).toContainText("Past match");
  await page.getByRole("button", { name: "Go to next match" }).click();
  await page.getByRole("button", { name: "Create plan" }).click();
  await expect(focusPanel.locator(".gp-command-focus-item")).toHaveCount(3);
  await expect(focusPanel.getByText("Draft", { exact: true })).toHaveCount(3);
  await expect(page.locator("#gameplanWorkspace [data-gameplan-tab]")).toHaveCount(4);
  await expect(page.getByRole("button", { name: "Edit plan", exact: true })).toBeVisible();
  await expect(page.locator('[data-gameplan-field="summary.objective"]')).toHaveCount(0);
  await page.locator('[data-gameplan-plan-mode="edit"]').click();
  await expect(preparation).not.toContainText(/QA previous match/);
  await expect(page.locator('[data-gameplan-field="summary.objective"]')).toBeVisible();
  await expect(page.locator(".gameplan-lineup-editor")).toHaveCount(0);
  await expect(page.locator(".gp-command-lineup")).toContainText("QA Captain");
  await expect(page.locator(".gp-command-lineup")).toContainText("QA Forward");
  const selectedLineupPlayerId = "qa-player-1";
  const removeFocus = focusPanel.getByRole("button", { name: "Remove focus", exact: true });
  for (let index = 0; index < 3; index += 1) await removeFocus.first().click();
  await expect(focusPanel.locator(".gp-command-focus-item")).toHaveCount(0);
  await preparation.getByText("Training sources", { exact: true }).click();
  const focusCandidate = page.locator(".gp-command-candidate").filter({ hasText: "Create width" }).first();
  await expect(focusCandidate).toBeVisible();
  await focusCandidate.locator("[data-gameplan-add-focus-candidate]").click();
  await page.locator('[data-gameplan-focus-field="targetType"]').selectOption("players");
  await page.locator("[data-gameplan-add-focus-player]").selectOption(selectedLineupPlayerId);
  await expect(page.locator(`[data-gameplan-remove-focus-player][data-gameplan-focus-player-id="${selectedLineupPlayerId}"]`)).toBeVisible();
  await page.locator(`[data-gameplan-remove-focus-player][data-gameplan-focus-player-id="${selectedLineupPlayerId}"]`).click();
  await page.locator('[data-gameplan-focus-field="targetType"]').selectOption("team");
  await page.locator("[data-gameplan-focus-approved]").check();
  const miniCandidate = page.locator("[data-gameplan-add-mini-candidate]").filter({ hasText: "Find the Third" });
  await expect(miniCandidate).toBeVisible();
  await miniCandidate.click();
  await page.locator('[data-gameplan-mini-field="targetType"]').selectOption("players");
  await page.locator("[data-gameplan-add-mini-player]").selectOption(selectedLineupPlayerId);
  await page.locator("[data-gameplan-add-mini-player]").selectOption("qa-player-2");
  await expect(page.locator('[data-gameplan-remove-mini-player][data-gameplan-mini-player-id="qa-player-1"]')).toBeVisible();
  await page.locator('[data-gameplan-remove-mini-player][data-gameplan-mini-player-id="qa-player-2"]').click();
  await expect(page.locator('[data-gameplan-remove-mini-player][data-gameplan-mini-player-id="qa-player-2"]')).toHaveCount(0);
  await page.locator("[data-gameplan-add-mini-principle]").click();
  const manualMini = page.locator(".gp-command-mini-list > article").last();
  await manualMini.locator('[data-gameplan-mini-field="principle"]').fill("Recover inside before the second action");
  await manualMini.locator('[data-gameplan-mini-field="phaseKey"]').selectOption("defensiveTransition");
  await expect(manualMini.locator('[data-gameplan-mini-field="principle"]')).toHaveValue("Recover inside before the second action");
  await manualMini.locator("[data-gameplan-remove-mini-principle]").click();
  await expect(page.locator(".gp-command-mini-list")).not.toContainText("Recover inside before the second action");
  await page.locator('[data-gameplan-field="summary.objective"]').fill("Win territory early and keep the game connected.");
  await page.locator(".gp-command-evidence-details > summary").click();
  await expect(page.locator(".gameplan-evidence-source-panel")).toBeVisible();
  await expect(page.locator(".gameplan-evidence-source-panel")).toContainText("Opponent build-up clip");
  await page.locator(".gameplan-evidence-source-row").filter({ hasText: "Opponent build-up clip" }).locator("[data-gameplan-link-evidence]").click();
  await expect(page.locator(".gameplan-evidence-chips")).toContainText("Opponent build-up clip");
  await page.locator('[data-gameplan-plan-mode="briefing"]').click();
  await expect(page.locator(".gp-command-lineup")).toContainText("2/11 selected");
  await expect(page.locator(".gp-command-lineup")).toContainText("Bench");
  await expect(page.locator(".gp-command-mini")).toContainText("Find the Third");
  await expect(page.locator("#gameplanWorkspace")).toContainText("Win territory early");
  await expect(page.locator("#gameplanWorkspace")).toContainText("Opponent build-up clip");
  await expect(page.locator('[data-gameplan-field="summary.objective"]')).toHaveCount(0);
  await page.locator('[data-gameplan-tab="staff"]').click();
  const staff = page.getByRole("region", { name: "Staff briefing" });
  await expect(staff).toBeVisible();
  await expect(staff.locator("textarea")).toHaveCount(0);
  await staff.getByText(/Analyst evidence/).click();
  await expect(staff.getByText("Opponent build-up clip", { exact: true })).toBeVisible();
  await page.locator('[data-gameplan-tab="matchday"]').click();
  await page.getByRole("button", { name: "Edit matchday", exact: true }).click();
  await expect(page.locator("#gameplanWorkspace")).toContainText("Halftime");
  await expect(page.locator("#gameplanWorkspace")).toContainText("Decision Triggers");
  await page.locator("[data-gameplan-add-scenario]").click();
  await expect(page.locator("[data-gameplan-scenario]").first()).toBeVisible();
  await page.locator("[data-gameplan-remove-scenario]").click();
  await expect(page.locator("[data-gameplan-scenario]")).toHaveCount(0);

  await page.locator('[data-gameplan-tab="player-brief"]').click();
  await expect(page.getByRole("region", { name: "Player brief overview" })).toContainText("Approved match focus");
  await page.getByRole("button", { name: "Edit brief", exact: true }).click();
  await page.locator("[data-gameplan-build-player-brief]").click();
  await page.locator('[data-gameplan-audience="none"]').click();

  const playerInputs = page.locator('[data-gameplan-player-audience]');
  await expect(playerInputs.first()).toBeVisible();
  const selectedPlayerId = selectedLineupPlayerId || (await playerInputs.first().getAttribute("data-gameplan-player-audience"));
  const blockedPlayerId = await playerInputs.evaluateAll((inputs, selectedId) => {
    const ids = inputs.map((input) => input.getAttribute("data-gameplan-player-audience")).filter(Boolean);
    return ids.find((id) => id !== selectedId) || "";
  }, selectedPlayerId);
  expect(selectedPlayerId).toBeTruthy();
  expect(blockedPlayerId).toBeTruthy();

  await page.locator(`[data-gameplan-player-audience="${selectedPlayerId}"]`).check();
  await page.locator('[data-gameplan-field="playerBrief.headline"]').fill("Press together, finish the first action");
  await page.locator('[data-gameplan-field="playerBrief.message"]').fill("Player-facing only. Keep the distances compact.");
  await page.locator('[data-gameplan-field="playerBrief.focus"]').fill("Win second balls and protect the rest defence.");
  await page.locator("[data-gameplan-build-player-brief]").click();
  const replace = page.locator(".platform-confirm-dialog");
  await expect(replace).toContainText("Replace team focus and phase notes?");
  await replace.getByRole("button", { name: "Cancel" }).click();
  await expect(page.locator('[data-gameplan-field="playerBrief.focus"]')).toHaveValue("Win second balls and protect the rest defence.");
  await page.locator('[data-gp-disclosure="individual"] > summary').click();
  await page.locator('[data-gp-disclosure^="note:"] > summary').first().click();
  await page.locator('[data-gameplan-field^="playerBrief.individualNotes."]').first().fill("Your first scan opens the six.");
  await page.locator('#gameplanWorkspace .gp-command-tools').getByRole("button", { name: "Done" }).click();
  await expect(page.getByRole("region", { name: "Player brief overview" })).toContainText("Find the Third");
  await page.locator('[data-gameplan-publish-player-brief]').click();
  await page.locator(".gp-delivery > summary").click();

  const linkInput = page.locator('[data-gameplan-player-brief-link]').first();
  await expect(linkInput).toBeVisible();
  const playerBriefUrl = await linkInput.inputValue();
  expect(playerBriefUrl).toContain("workspace=gameplan");
  expect(playerBriefUrl).toContain(`player=${selectedPlayerId}`);

  const portal = await context.newPage();
  const portalErrors = [];
  portal.on("pageerror", (error) => portalErrors.push(error.message));
  await portal.goto(playerBriefUrl, { waitUntil: "domcontentloaded" });
  await expect(portal.locator(".gameplan-player-portal-card")).toBeVisible();
  await expect(portal.locator(".gameplan-player-portal-card")).toContainText("Press together, finish the first action");
  await expect(portal.locator(".gameplan-player-portal-card")).toContainText("Player-facing only");
  await expect(portal.locator(".gameplan-player-portal-card")).toContainText("Find the Third");
  await expect(portal.locator(".gameplan-player-portal-card")).toContainText("Your first scan opens the six.");
  await expect(portal.locator(".gameplan-player-portal-card")).not.toContainText(/Staff Responsibilities|Halftime report|Decision trigger|Opponent Plan/i);

  await portal.locator("[data-gameplan-ack-player-brief]").click();
  await expect(portal.locator("[data-gameplan-ack-player-brief]")).toBeDisabled();

  const receipt = await portal.evaluate((playerId) => {
    const state = JSON.parse(window.localStorage.getItem("football-gameplan-v1") || "{}");
    const plan = state.gameplans?.find((candidate) => candidate.id === state.activeGameplanId) || state.gameplans?.[0];
    return plan?.playerBrief?.readReceipts?.[playerId] || null;
  }, selectedPlayerId);
  expect(receipt?.firstOpenedAt).toBeTruthy();
  expect(receipt?.lastOpenedAt).toBeTruthy();
  expect(receipt?.acknowledgedAt).toBeTruthy();
  expect(receipt?.openCount).toBeGreaterThanOrEqual(1);

  const blockedUrl = new URL(playerBriefUrl);
  blockedUrl.searchParams.set("player", blockedPlayerId);
  const blockedPortal = await context.newPage();
  await blockedPortal.goto(blockedUrl.toString(), { waitUntil: "domcontentloaded" });
  await expect(blockedPortal.locator(".gameplan-player-portal-card")).toContainText("Brief unavailable");
  await expect(blockedPortal.locator(".gameplan-player-portal-card")).toContainText("not assigned");
  await expect(blockedPortal.locator(".gameplan-player-portal-card")).not.toContainText("Press together, finish the first action");
  await blockedPortal.close();
  await portal.close();

  await page.reload({ waitUntil: "domcontentloaded" });
  await openWorkspace(page, "gameplan");
  await page.setViewportSize({ width: 390, height: 844 });
  const workspace = page.locator("#gameplanWorkspace");
  await workspace.locator('[data-gameplan-tab="plan"]').click();
  await expect(workspace.locator(".gp-command-pitch")).toBeVisible();
  expect(await workspace.evaluate((element) => element.scrollWidth <= element.clientWidth + 1)).toBe(true);
  await page.locator('[data-gameplan-tab="player-brief"]').click();
  await expect(page.locator(".gp-delivery > summary")).toContainText("1/1 acknowledged");
  await page.locator(".gp-delivery > summary").click();
  await expect(page.locator(".gameplan-delivery-list")).toContainText("Acknowledged");
  expect(await workspace.evaluate((element) => element.scrollWidth <= element.clientWidth + 1)).toBe(true);

  expect(pageErrors).toEqual([]);
  expect(portalErrors).toEqual([]);
});

test("existing plans can use, edit and clear training suggestions", async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-06-03T12:00:00Z"));
  await seedGameplanEvidenceSources(page, true);
  await bootApp(page);
  await openWorkspace(page, "gameplan");

  const focusPanel = page.getByRole("region", { name: "Match focus" });
  await expect(focusPanel.locator(".is-suggestion")).toHaveCount(3);
  await focusPanel.getByRole("button", { name: "Use suggestions" }).click();
  await expect(focusPanel.getByRole("textbox", { name: "Principle", exact: true })).toHaveCount(3);
  await expect(focusPanel.getByRole("button", { name: "Add focus", exact: true })).toHaveCount(0);
  const remove = focusPanel.getByRole("button", { name: "Remove focus", exact: true });
  await remove.first().click();
  await focusPanel.getByRole("button", { name: "Add focus", exact: true }).click();
  const principleField = focusPanel.getByRole("textbox", { name: "Principle", exact: true }).last();
  await expect(principleField).toBeFocused();
  await principleField.fill("Keep the first pass simple");
  await page.getByRole("button", { name: "Done", exact: true }).click();
  await expect(focusPanel).toContainText("Keep the first pass simple");
  await page.getByRole("button", { name: "Edit plan", exact: true }).click();
  for (let index = 0; index < 3; index += 1) await remove.first().click();
  await page.reload({ waitUntil: "domcontentloaded" });
  await openWorkspace(page, "gameplan");
  await expect(focusPanel).toContainText("No match focus selected");
  await expect(focusPanel.locator(".gp-command-focus-item")).toHaveCount(0);
});

test("Gameplan deletion is confirmed, archived, and keeps the next plan stable", async ({ page }) => {
  const pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await page.clock.setFixedTime(new Date("2026-08-30T12:00:00Z"));
  await page.addInitScript(() => {
    window.localStorage.setItem(
      "football-schedule-v1",
      JSON.stringify({
        importVersion: "ncc-2026-numbers-v1",
        selectedYear: 2026,
        selectedMonthIndex: 7,
        selectedDate: "2026-08-22",
        viewMode: "month",
        overviewSpan: 6,
        events: [
          { id: "delete-match-1", date: "2026-08-22", type: "match", title: "First Opponent" },
          { id: "delete-match-2", date: "2026-08-29", type: "match", title: "Next Opponent" },
        ],
      })
    );
    window.localStorage.setItem(
      "football-gameplan-v1",
      JSON.stringify({
        schemaVersion: 6,
        activeGameplanId: "delete-plan-1",
        activeTab: "plan",
        planMode: "briefing",
        gameplans: [
          { id: "delete-plan-1", matchEventId: "delete-match-1", date: "2026-08-22", title: "First Opponent", status: "draft" },
          { id: "delete-plan-2", matchEventId: "delete-match-2", date: "2026-08-29", title: "Next Opponent", status: "draft" },
        ],
      })
    );
  });

  await bootApp(page);
  const ownerId = await page.evaluate(() => window.platformAuthStore.getCurrentUser()?.id);
  expect(ownerId).toBeTruthy();
  await openWorkspace(page, "gameplan");
  await expect(page.locator("[data-gameplan-open-select] option")).toHaveCount(2);
  await page.getByRole("button", { name: "Edit plan" }).click();
  await expect(page.locator("[data-gameplan-delete]")).toBeVisible();

  await page.locator("[data-gameplan-delete]").click();
  await expect(page.locator(".platform-confirm-dialog")).toContainText('Delete "First Opponent"?');
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(page.locator("[data-gameplan-open-select] option")).toHaveCount(2);

  await page.locator("[data-gameplan-delete]").click();
  await page.getByRole("button", { name: "Delete gameplan" }).click();
  await expect(page.locator("[data-gameplan-open-select] option")).toHaveCount(1);
  await expect(page.locator("#gameplanWorkspace .gp-command-identity h2")).toHaveText("Next Opponent");

  const firstDeleteState = await page.evaluate(() => JSON.parse(window.localStorage.getItem("football-gameplan-v1") || "{}"));
  expect(firstDeleteState.activeGameplanId).toBe("delete-plan-2");
  expect(firstDeleteState.gameplans.find((plan) => plan.id === "delete-plan-1")?.archivedAt).toBeTruthy();
  expect(firstDeleteState.gameplans.find((plan) => plan.id === "delete-plan-1")?.archivedBy).toBe(ownerId);

  await page.getByRole("button", { name: "Edit plan" }).click();
  await page.locator("[data-gameplan-delete]").click();
  await page.getByRole("button", { name: "Delete gameplan" }).click();
  await expect(page.locator("[data-gameplan-open-select]")).toHaveCount(0);
  await expect(page.locator("#gameplanWorkspace")).toContainText("No upcoming fixtures or saved plans.");
  await expect(page.locator("[data-gameplan-delete]")).toHaveCount(0);

  const archivedState = await page.evaluate(() => JSON.parse(window.localStorage.getItem("football-gameplan-v1") || "{}"));
  expect(archivedState.gameplans).toHaveLength(2);
  expect(archivedState.gameplans.every((plan) => Boolean(plan.archivedAt))).toBe(true);

  expect(pageErrors).toEqual([]);
});
