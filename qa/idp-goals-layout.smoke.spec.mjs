import { expect, test } from "@playwright/test";

test.use({ timezoneId: "America/New_York" });

for (const width of [1450, 390]) {
  test(`IDP goals remain readable with one or multiple goals at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 850 });
    await page.clock.setFixedTime(new Date("2026-12-07T01:00:00Z"));
    const profile = { playerId: "p1", playerName: "Carly Wickenheiser" };
    const focus = { id: "main-focus", focusLevel: "main", status: "Active", title: "Drive ball in Zone 2, change corridor and time blindside runs into the box while keeping the far-side passing lane available" };
    const goal = {
      id: "4765b949-4f59-4303-9d91-1515353b0103", playerId: "p1", title: "Playing slower with more touches on the ball under pressure",
      description: "Recognise the available space before receiving and choose the next action with composure.",
      goalRole: "supporting", category: "Psychological", status: "active",
      metricLabel: "Player observations of composed decisions under pressure", metricType: "count",
      baselineValue: 2, currentValue: 3, targetValue: 10, cadence: "weekly",
    };
    let focuses = [focus];
    let goals = [goal, { ...goal, id: "archived-goal", goalRole: "primary", status: "archived", title: "Archived goal" }];
    const note = "Looked up before receiving and found the forward pass. Repeat this in the next training session, including when the first option is blocked.";
    const playerCheckinNote = "A player log has its own session history";
    const goalCheckins = [
      { id: "check-1", goalId: goal.id, checkinOn: "2026-09-23", value: 3, note },
      { id: "session-2", goal_id: goal.id, entry_source: "player_attempts", checkin_on: "2026-12-02", value: 20, note: playerCheckinNote },
      { id: "losses-old", goalId: "goal-4", checkinOn: "2026-11-28", value: 6 },
      { id: "losses-now", goalId: "goal-4", checkinOn: "2026-12-12", value: 4, note: "Received on the back foot." },
      { id: "losses-mid", goalId: "goal-4", checkinOn: "2026-12-05", value: 5 },
    ];
    const checkinWrites = [];
    const goalWrites = [];
    const playerGoalAttempts = [{
      goalId: goal.id, target: 10, total: 5, weekStart: "2026-11-30", weekEnd: "2026-12-06",
      entries: [{ id: "session-2", sessionDate: "2026-12-02", attempts: 2, revision: 1 },
        { id: "session-1", sessionDate: "2026-12-01", attempts: 3, revision: 1 }],
    }];
    await page.route("**/__idp-goals-test", (route) => route.fulfill({
      contentType: "text/html",
      body: '<html><head><link rel="stylesheet" href="/styles.css"><link rel="stylesheet" href="/src/modules/idp/idp.css"></head><body style="margin:0"><main id="idpWorkspace"></main></body></html>',
    }));
    await page.route("**/api/idp**", (route) => {
      const request = route.request();
      if (request.method() === "POST") {
        const { action, checkin, goal: savedGoal } = request.postDataJSON();
        if (action === "create-goal" || action === "update-goal") {
          goalWrites.push(savedGoal);
          const { playerTracksAttempts, ...fields } = savedGoal;
          const row = { ...fields, id: savedGoal.id || "125e055b-df04-4ec5-9db2-6c126882d43b",
            player_tracks_attempts: playerTracksAttempts, rowVersion: goalWrites.length };
          goals = [...goals.filter((item) => item.id !== row.id), row];
          return route.fulfill({ json: { goal: row } });
        }
        expect(action).toBe("add-goal-checkin");
        checkinWrites.push(checkin);
        if (checkinWrites.length === 1) return route.fulfill({ status: 503, json: { reason: "Could not save right now." } });
        const saved = { id: "saved-checkin", ...checkin };
        goals = goals.map((item) => item.id === checkin.goalId ? { ...item, currentValue: Number(checkin.value) } : item);
        goalCheckins.unshift(saved);
        return route.fulfill({ json: { checkin: saved } });
      }
      expect(request.method()).toBe("GET");
      const params = new URL(request.url()).searchParams;
      const action = params.get("action");
      if (action === "player-sharing") {
        if (!params.has("kind")) return route.fulfill({ json: { sharing: { items: [] } } });
        expect(params.get("kind")).toBe("goal");
        expect(params.get("id")).toBe(goal.id);
        return route.fulfill({ json: { sharing: { item: {
          id: goal.id, kind: "goal", title: goal.title, revision: 0, sourceVersion: 1,
        } } } });
      }
      return route.fulfill({ json: action === "dashboard" ? { players: [{ profile }] } : {
        profile, focuses, goals, playerGoalAttempts, goalCheckins,
      } });
    });
    async function openGoals(teamName = "North Carolina Courage") {
      await page.goto("/__idp-goals-test");
      await page.evaluate(async (teamName) => {
        const module = await import("/src/modules/idp/index.mjs");
        const root = document.getElementById("idpWorkspace");
        root.addEventListener("click", module.handleClick);
        root.addEventListener("input", module.handleInput);
        root.addEventListener("submit", module.handleSubmit);
        module.render({
          ui: { idpWorkspace: root }, win: window, canEdit: () => true,
          teamName, currentUser: { role: "coach" },
        });
      }, teamName);
      await page.locator('[data-idp-player="p1"]').click();
      await page.locator('.idp-profile-menu [data-idp-profile-view="goals"]').click();
    }
    async function assertReadable() {
      const overflows = await page.locator(".idp-goals-board .idp-goal-card").evaluateAll((cards) => cards.flatMap((card) => {
        return [...card.querySelectorAll("strong, p, small, button")].filter((el) => el.scrollWidth > el.clientWidth + 1).map((el) => el.textContent);
      }));
      expect(overflows).toEqual([]);
      for (const card of await page.locator(".idp-goals-board .idp-goal-card").all()) {
        const box = await card.boundingBox();
        expect(box.x + box.width).toBeLessThanOrEqual(width);
        await expect(card.getByRole("button", { name: "Check-in", exact: true })).toBeVisible();
        await expect(card.getByRole("button", { name: "Edit", exact: true })).toBeVisible();
        await expect(card.getByRole("button", { name: "Archive", exact: true })).toBeVisible();
      }
    }
    await openGoals();
    const card = page.locator(".idp-goals-board .idp-goal-card");
    const statusBadges = card.locator(".idp-goal-status");
    await expect(card).toHaveCount(1);
    await expect(statusBadges).toHaveCount(0);
    const actions = card.locator("header").getByRole("group", { name: "Goal actions" });
    await expect(actions.getByRole("button")).toHaveCount(4);
    await expect(actions.locator('svg[aria-hidden="true"]')).toHaveCount(4);
    await expect(card.locator(".idp-goal-footer button")).toHaveCount(0);
    const actionsBox = await actions.boundingBox();
    const headerBox = await card.locator("header").boundingBox();
    expect(headerBox.x + headerBox.width - actionsBox.x - actionsBox.width).toBeLessThan(1);
    expect((await card.locator("header > strong").boundingBox()).y).toBeGreaterThanOrEqual(actionsBox.y + actionsBox.height);
    await actions.getByRole("button", { name: "Share goal with player" }).locator("svg").click();
    const sharing = page.getByRole("dialog", { name: "Share goal" });
    await expect(sharing.getByText(goal.title, { exact: true })).toBeVisible();
    await sharing.getByRole("button", { name: "Close", exact: true }).click();
    if (width === 390) await page.setViewportSize({ width, height: 640 });
    const checkinTrigger = actions.getByRole("button", { name: "Check-in", exact: true });
    await checkinTrigger.locator("svg").click();
    const checkin = page.getByRole("dialog", { name: "Goal check-in" });
    await expect(checkin.getByRole("heading", { name: "Goal check-in", exact: true })).toBeFocused();
    await expect(checkin.getByRole("heading", { name: goal.title, exact: true })).toBeVisible();
    await expect(checkin.getByText(goal.metricLabel, { exact: true })).toBeVisible();
    await expect(checkin.locator('[name="goalId"]')).toHaveValue(goal.id);
    await expect(checkin.getByRole("spinbutton", { name: "Current value", exact: true })).toHaveValue("3");
    await expect(checkin.locator(".idp-checkin-baseline")).toHaveText("Baseline 2");
    await expect(checkin.locator(".idp-checkin-target")).toHaveText("Target 10");
    await expect(checkin.getByLabel("Date", { exact: true })).toHaveValue("2026-12-06");
    const checkinBox = await checkin.boundingBox();
    expect(Math.abs(checkinBox.x + checkinBox.width / 2 - width / 2)).toBeLessThan(2);
    await expect(checkin.getByRole("button", { name: "Save check-in", exact: true })).toBeInViewport({ ratio: 1 });
    const checkinScreenshot = testInfo.outputPath(`goal-checkin-${width}.png`);
    await checkin.screenshot({ path: checkinScreenshot });
    await testInfo.attach(`goal-checkin-${width}.png`, { path: checkinScreenshot, contentType: "image/png" });
    await page.keyboard.press("Escape");
    await expect(checkin).toHaveCount(0);
    await expect(checkinTrigger).toBeFocused();
    expect(checkinWrites).toEqual([]);

    const editTrigger = actions.getByRole("button", { name: "Edit", exact: true });
    await editTrigger.press("Enter");
    const editor = page.getByRole("dialog", { name: "Edit development goal", exact: true });
    await expect(editor.getByRole("heading", { name: "Edit development goal", exact: true })).toBeFocused();
    const goalTitle = editor.getByRole("textbox", { name: "Goal", exact: true });
    await expect(goalTitle).toHaveValue(goal.title);
    const description = editor.getByRole("textbox", { name: "Why it matters", exact: true });
    await expect(description).toHaveValue(goal.description);
    await expect(editor.getByRole("textbox", { name: "Metric", exact: true })).toHaveValue(goal.metricLabel);
    await expect(editor.getByRole("spinbutton", { name: "Target", exact: true })).toHaveValue("10");
    const titleBox = await goalTitle.boundingBox();
    const descriptionBox = await description.boundingBox();
    const tracking = await editor.getByRole("region", { name: "Tracking", exact: true }).boundingBox();
    expect(titleBox.width).toBeGreaterThan((await editor.boundingBox()).width * .85);
    expect(tracking.y).toBeGreaterThan(titleBox.y + titleBox.height);
    if (width === 1450) {
      expect(tracking.x).toBeGreaterThan(descriptionBox.x + descriptionBox.width);
    } else {
      expect(tracking.x).toBeCloseTo(descriptionBox.x);
      expect(tracking.y).toBeGreaterThan(descriptionBox.y + descriptionBox.height);
    }
    await expect(editor.locator('[name="currentValue"]')).toBeHidden();
    await expect(editor.getByRole("button", { name: "Save goal", exact: true })).toBeInViewport({ ratio: 1 });
    const editScreenshot = testInfo.outputPath(`edit-goal-${width}.png`);
    await editor.screenshot({ path: editScreenshot });
    await testInfo.attach(`edit-goal-${width}.png`, { path: editScreenshot, contentType: "image/png" });
    await page.keyboard.press("Escape");
    await expect(editor).toHaveCount(0);
    await expect(editTrigger).toBeFocused();

    if (width === 390) await page.setViewportSize({ width, height: 850 });
    await actions.getByRole("button", { name: "Archive", exact: true }).locator("svg").click();
    const archive = page.getByRole("alertdialog", { name: "Archive goal?" });
    await expect(archive.getByRole("button", { name: "Archive", exact: true })).toBeVisible();
    await archive.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(page.getByText("Archived goal", { exact: true })).toHaveCount(0);
    await expect(card).toContainText(goal.metricLabel);
    await expect(card.locator(".idp-goal-footer")).toContainText(note);
    await expect(card.locator(".idp-goal-footer")).not.toContainText(playerCheckinNote);
    await expect(card.locator(".idp-goal-metrics strong")).toHaveText([goal.metricLabel, "2", "3", "10"]);
    await expect(card.getByRole("meter", { name: "Goal progress" })).toHaveAttribute("aria-valuenow", "13");
    await expect(card.locator(".idp-goal-footer")).not.toContainText("20 →");
    const playerAttempts = card.getByRole("region", { name: "Player-reported attempts" });
    await expect(playerAttempts).toContainText("5 of 10 attempts");
    await expect(playerAttempts).toContainText("Week of 30 Nov 2026");
    await playerAttempts.getByText("Session history", { exact: true }).click();
    await expect(playerAttempts.getByRole("listitem")).toHaveText(["2 Dec 2026 2 attempts", "1 Dec 2026 3 attempts"]);
    await expect(card.locator(".idp-goal-metrics strong").first()).toHaveCSS("white-space", "normal");
    const cardBox = await card.boundingBox();
    const gridBox = await page.getByRole("region", { name: "Supporting goal", exact: true }).boundingBox();
    expect(Math.abs(cardBox.width - gridBox.width)).toBeLessThan(2);
    const slots = page.locator("[data-idp-goal-slot]");
    const placeholders = slots.locator(".idp-development-slot-empty");
    await expect(placeholders.locator("h3")).toHaveText(["Primary goal", "Leadership goal"]);
    await expect(placeholders.first()).toHaveCSS("border-top-style", "dashed");
    const positions = await slots.evaluateAll((items) => items.map((item) => {
      const { x, y } = item.getBoundingClientRect();
      return { x, y };
    }));
    if (width === 1450) expect(new Set(positions.map(({ y }) => y)).size).toBe(1);
    if (width === 390) expect(new Set(positions.map(({ x }) => x)).size).toBe(1);

    if (width === 390) await page.setViewportSize({ width, height: 640 });
    await page.getByRole("button", { name: "Add goal (Primary goal)", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Create development goal" });
    await expect(dialog.getByRole("heading", { name: "Create development goal" })).toBeFocused();
    await expect(dialog.getByLabel("Goal type")).toHaveValue("primary");
    await expect(dialog.getByRole("combobox", { name: "Category", exact: true })).toBeVisible();
    const goalInput = dialog.getByLabel("Goal", { exact: true });
    const focusSelect = dialog.getByLabel("Focus (optional)");
    const metric = dialog.getByRole("textbox", { name: "Metric", exact: true });
    await expect(goalInput).toHaveValue("");
    await expect(focusSelect).toHaveValue(focus.id);
    await expect(metric).toHaveValue("Coach observations");
    await expect(dialog.getByRole("spinbutton", { name: "Target", exact: true })).toBeVisible();
    await expect(dialog.getByRole("combobox", { name: "Cadence", exact: true })).toBeVisible();
    const advanced = dialog.locator(".idp-goal-more");
    await expect(advanced.locator("summary")).toHaveText("More options");
    await expect(advanced.locator('[name="metricType"]')).toBeHidden();
    const dialogBox = await dialog.boundingBox();
    const focusBox = await focusSelect.boundingBox();
    expect(Math.abs(dialogBox.x + dialogBox.width / 2 - width / 2)).toBeLessThan(2);
    expect(focusBox.x + focusBox.width).toBeLessThan(dialogBox.x + dialogBox.width);
    expect((await goalInput.boundingBox()).y).toBeLessThan(focusBox.y);
    expect((await goalInput.boundingBox()).width).toBeGreaterThan(dialogBox.width * .85);
    const save = dialog.getByRole("button", { name: "Save goal", exact: true });
    await expect(save).toBeInViewport({ ratio: 1 });
    await expect(dialog.getByRole("button", { name: "Close", exact: true })).toBeInViewport({ ratio: 1 });
    await testInfo.attach(`goal-form-${width}.png`, { body: await dialog.screenshot(), contentType: "image/png" });
    await advanced.locator("summary").click();
    await expect(advanced.getByRole("combobox", { name: "Metric type", exact: true })).toBeVisible();
    const fields = dialog.locator(".idp-goal-dialog-body");
    if (width === 390) {
      expect(await fields.evaluate((node) => node.scrollHeight)).toBeGreaterThan(await fields.evaluate((node) => node.clientHeight));
      await fields.evaluate((node) => { node.scrollTop = node.scrollHeight; });
      await expect(save).toBeInViewport({ ratio: 1 });
    }
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    if (width === 390) await page.setViewportSize({ width, height: 850 });
    await expect(page.getByRole("button", { name: "Add goal (Leadership goal)", exact: true })).toHaveAttribute("data-idp-action", "leadership-goal");
    await assertReadable();
    await testInfo.attach(`goal-single-${width}.png`, { body: await page.locator(".idp-goals-board").screenshot(), contentType: "image/png" });
    goals = [
      { ...goal, description: "" },
      { ...goal, id: "goal-2", title: "First touch into space", category: "Technical", createdAt: "2026-12-01T18:00:00Z" },
      { ...goal, id: "goal-3", category: "Leadership", title: "Organise the midfield before restarting and call the next action when the first option is blocked", metricLabel: "Leadership moments", targetValue: null },
      { ...goal, id: "goal-4", goalRole: "primary", status: "paused", title: "Reduce ball losses on the wing", description: "",
        metricLabel: "Ball losses per match", baselineValue: 6, currentValue: 4, targetValue: 2 },
    ];
    await openGoals();
    await expect(page.locator(".idp-goals-board .idp-goal-card")).toHaveCount(4);
    await expect(page.locator(".idp-profile-goals-page").getByRole("button", { name: /^new goal$/i })).toHaveCount(0);
    await expect(statusBadges).toHaveText(["paused"]);
    await expect(placeholders).toHaveCount(0);
    await page.getByLabel("Open quick actions").click();
    await page.getByRole("menuitem", { name: "New Goal", exact: true }).click();
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(page.getByRole("region", { name: "Supporting goal", exact: true }).locator(".idp-goal-card")).toHaveCount(2);
    const leadership = page.getByRole("region", { name: "Leadership goal", exact: true });
    await expect(leadership.getByRole("meter")).toHaveCount(0);
    await expect(leadership.getByText("No numeric target")).toBeVisible();
    const primary = page.getByRole("region", { name: "Primary goal", exact: true });
    await expect(primary.getByRole("meter", { name: "Goal progress" })).toHaveAttribute("aria-valuenow", "50");
    await expect(primary.getByText("50% progress", { exact: true })).toBeVisible();
    await expect(primary.locator(".idp-goal-metrics strong")).toHaveText(["Ball losses per match", "6", "4", "2"]);
    await expect(primary.locator(".idp-goal-checkin-line").first()).toContainText("5 → 4");
    await expect(primary.locator(".idp-goal-checkin-line").first()).toContainText("12 Dec 2026");
    await primary.getByText("Previous check-ins", { exact: true }).press("Enter");
    await expect(primary.getByRole("listitem")).toHaveText(["5 Dec 2026 5", "28 Nov 2026 6"]);
    await expect(leadership).toContainText("Organise the midfield before restarting");
    await expect(leadership.locator(".idp-goal-card header > div > span")).toHaveText("Leadership");
    await leadership.getByRole("button", { name: "Edit", exact: true }).click();
    const editLeadership = page.getByRole("dialog", { name: "Edit development goal" });
    await expect(editLeadership.getByLabel("Goal type")).toHaveValue("leadership");
    await expect(editLeadership.locator(".idp-goal-logging")).toBeHidden();
    await expect(editLeadership.locator('[name="category"]')).toBeHidden();
    await expect(editLeadership.getByRole("spinbutton", { name: "Target", exact: true })).toHaveValue("");
    await editLeadership.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(page.getByRole("region", { name: "Player-reported attempts" })).toHaveCount(1);
    await assertReadable();
    const board = page.locator(".idp-profile-goals-page > .idp-goals-board");
    const firstCards = board.locator("[data-idp-goal-slot] > .idp-goals-grid > .idp-goal-card");
    const supporting = board.getByRole("region", { name: "Supporting goal", exact: true });
    const secondGoal = supporting.locator(".idp-goals-additional > .idp-goal-card");
    await expect(firstCards).toHaveCount(3);
    await expect(secondGoal).toHaveCount(1);
    if (width === 1450) {
      async function assertSameRows() {
        const rows = await firstCards.evaluateAll((cards) => cards.map((card) => {
          const anchors = ["header", "header > strong", ".idp-goal-focus-label", ".idp-goal-progress", ".idp-goal-metrics > span:first-child", ".idp-goal-metrics > span:nth-child(2)", ".idp-goal-footer"];
          return [...anchors.map((anchor) => card.querySelector(anchor).getBoundingClientRect().top), card.getBoundingClientRect().bottom];
        }));
        for (const [index, top] of rows[0].entries()) {
          for (const positions of rows.slice(1)) expect(positions[index]).toBeCloseTo(top);
        }
        expect((await secondGoal.boundingBox()).y).toBeGreaterThan(rows[0].at(-1));
      }
      await assertSameRows();
      const sessions = supporting.getByText("Session history", { exact: true });
      await sessions.click();
      await expect(supporting.getByRole("listitem")).toHaveCount(2);
      await assertSameRows();
      await sessions.click();
      await page.setViewportSize({ width: 850, height: 850 });
      const firstBoxes = await firstCards.evaluateAll((cards) => cards.map((item) => item.getBoundingClientRect().x));
      expect(new Set(firstBoxes).size).toBe(1);
      await page.setViewportSize({ width, height: 850 });
    } else {
      const firstGoal = supporting.locator(":scope > .idp-goals-grid > .idp-goal-card");
      const firstBox = await firstGoal.boundingBox();
      expect((await secondGoal.boundingBox()).y).toBeCloseTo(firstBox.y + firstBox.height + 12);
    }
    const goalsScreenshot = testInfo.outputPath(`goals-multiple-${width}.png`);
    await board.screenshot({ path: goalsScreenshot });
    await testInfo.attach(`goals-multiple-${width}.png`, { path: goalsScreenshot, contentType: "image/png" });
    await page.getByRole("button", { name: "Player Profile", exact: true }).click();
    await expect(page.locator(".idp-profile-all-goals, .idp-goals-board")).toHaveCount(0);
    // Profiles without a main focus still show the original inline goal panel.
    focuses = [];
    await openGoals();
    await page.getByRole("button", { name: "Player Profile", exact: true }).click();
    await expect(statusBadges).toHaveText(["paused"]);
    await expect(leadership.locator(".idp-goal-card header > div > span")).toHaveText("Leadership");
    const preview = page.getByRole("article", { name: "Development goals" }).getByRole("region", { name: "Supporting goal" });
    await expect(preview.getByText("First touch into space", { exact: true })).toBeVisible();
    await expect(preview.getByText(goal.title, { exact: true })).toBeHidden();
    await preview.getByText("Show more", { exact: true }).click();
    await expect(preview.getByText(goal.title, { exact: true })).toBeVisible();
    focuses = [focus];
    await openGoals();

    if (width === 1450) {
      const editedCard = page.locator(".idp-goal-card").filter({ hasText: goal.title });
      const editedTrigger = editedCard.getByRole("button", { name: "Check-in", exact: true });
      await editedTrigger.press("Enter");
      const value = checkin.getByRole("spinbutton", { name: "Current value", exact: true });
      const newNote = "Repeated the target action in the final training game.";
      await value.fill("7");
      await checkin.getByLabel("Note", { exact: true }).fill(newNote);
      await checkin.getByLabel("Date", { exact: true }).fill("2026-12-05");
      await checkin.getByRole("combobox", { name: "Status", exact: true }).selectOption("paused");
      await checkin.getByLabel("Confidence (1–5)").fill("4");
      const saveCheckin = checkin.getByRole("button", { name: "Save check-in", exact: true });
      await saveCheckin.click();
      const error = checkin.getByRole("alert");
      await expect(error).toHaveText("Could not save right now.");
      await expect(error).toBeFocused();
      await expect(value).toHaveValue("7");
      await expect(checkin.getByLabel("Note", { exact: true })).toHaveValue(newNote);
      await saveCheckin.click();
      await expect(checkin).toHaveCount(0);
      await expect(editedCard.locator(".idp-goal-footer")).toContainText(newNote);
      await expect(editedCard.locator(".idp-goal-metrics strong")).toHaveText([goal.metricLabel, "2", "7", "10"]);
      await expect(editedCard.getByRole("meter")).toHaveAttribute("aria-valuenow", "63");
      await expect(editedCard.getByText("3 → 7", { exact: true })).toBeVisible();
      await expect(editedCard.locator(".idp-goal-footer")).toContainText("Confidence 4/5");
      await expect(editedTrigger).toBeFocused();
      const checkinId = checkinWrites[0].checkinId;
      expect(checkinId).toMatch(/^[a-f0-9-]{36}$/);
      const expected = { playerId: "p1", goalId: goal.id, rowVersion: 1, checkinId, value: "7", confidence: "4", note: newNote, statusSnapshot: "paused", checkinOn: "2026-12-05" };
      expect(checkinWrites).toEqual([expected, expected]);
    }

    await page.locator('.idp-profile-menu [data-idp-profile-view="goals"]').click();
    await page.getByLabel("Open quick actions").click();
    await page.getByRole("menuitem", { name: "New Goal", exact: true }).click();
    const loggingLabel = "Let the player log weekly attempts";
    const toggle = dialog.getByRole("checkbox", { name: loggingLabel });
    await expect(toggle).not.toBeChecked();
    await goalInput.fill("Try ten runs");
    await dialog.getByLabel("Cadence").selectOption("monthly");
    await toggle.check();
    await expect(dialog.getByLabel("Cadence")).toHaveValue("weekly");
    await expect(dialog.locator('[name="metricType"]')).toHaveValue("count");
    await expect(toggle).toHaveAccessibleDescription(/share the focus first, then share the saved goal/i);
    await toggle.uncheck();
    await expect(dialog.getByLabel("Cadence")).toHaveValue("monthly");
    await expect(dialog.locator('[name="metricType"]')).toHaveValue("observation");
    await toggle.check();
    await dialog.getByLabel("Target").fill("1.5");
    await save.click();
    await expect(dialog.getByRole("alert")).toContainText("whole target");
    expect(goalWrites).toHaveLength(0);
    await dialog.getByLabel("Target").fill("10");
    await save.click();
    await expect(dialog).toHaveCount(0);
    expect(goalWrites[0]).toMatchObject({ playerTracksAttempts: true, targetValue: "10",
      metricType: "count", cadence: "weekly", focusId: focus.id });
    const loggedGoal = card.filter({ hasText: "Try ten runs" });
    await loggedGoal.getByRole("button", { name: "Edit", exact: true }).click();
    const enabled = editor.getByRole("checkbox", { name: loggingLabel });
    await expect(enabled).toBeChecked();
    await enabled.uncheck();
    await editor.getByRole("button", { name: "Save goal" }).click();
    await expect(editor).toHaveCount(0);
    expect(goalWrites[1]).toMatchObject({ playerTracksAttempts: false, rowVersion: "1" });
    await openGoals("Another team");
    await loggedGoal.getByRole("button", { name: "Edit", exact: true }).click();
    await expect(editor).toBeVisible();
    await expect(editor.locator('[name="playerTracksAttempts"]')).toHaveCount(0);
    await editor.getByRole("button", { name: "Save goal" }).click();
    await expect(editor).toHaveCount(0);
    expect(goalWrites[2]).not.toHaveProperty("playerTracksAttempts");
  });
}
