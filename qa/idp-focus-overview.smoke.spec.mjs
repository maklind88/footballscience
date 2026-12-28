import { expect, test } from "@playwright/test";

const focuses = [
  { id: "main-focus", rowVersion: 4, focusLevel: "main", category: "Tactical", status: "Active", title: "Threat and timing of runs into Zone #3", description: "Body shaping forward to threaten in behind. Time the run as the ball leaves the passer's foot, while staying available for a second movement." },
  { id: "support-focus", rowVersion: 7, focusLevel: "secondary", category: "Technical", status: "Active", title: "Receive under pressure", description: "First touch away from pressure. Scan before receiving and open the next passing lane." },
  { id: "personal-focus", rowVersion: 2, focusLevel: "personal", category: "Leadership", status: "Active", title: "Organise the first line of pressure", description: "Communicate the trigger and bring teammates into the press." },
];

async function mount(page, { rows = focuses, goals, evidence, clipBank = [], interventions, playerGoalAttempts = [], goalCheckins = [], canEdit = true, courageCoach = false, readSharing = () => [], feedbackStatus = () => false, readFeedback = () => [] } = {}) {
  const writes = [];
  const detail = {
    profile: { playerId: "p1", playerName: "Player One", position: "Forward" },
    focuses: structuredClone(rows),
    playerGoalAttempts, goalCheckins,
    goals: goals ?? [{ id: "g1", focusId: "support-focus", title: "Three controlled receptions", status: "active" }],
    evidence: evidence ?? [{ id: "e1", focusId: "support-focus", note: "Opened the passing lane", evidenceType: "Coach Note", createdAt: "2026-09-08T18:00:00Z" }],
    clipBank,
    interventions: interventions ?? [{ id: "i1", focusId: "support-focus", title: "Receive and turn", status: "active" }, { id: "i2", focusId: "", title: "Unlinked exercise", status: "active" }],
  };
  const initial = structuredClone(detail);
  await page.route("**/__idp-overview-test", (route) => route.fulfill({ contentType: "text/html", body: '<html><head><link rel="stylesheet" href="/styles.css"><link rel="stylesheet" href="/src/modules/idp/idp.css"></head><body style="margin:0"><main id="idpWorkspace"></main></body></html>' }));
  await page.route("**/api/idp**", async (route) => {
    const query = new URL(route.request().url()).searchParams;
    if (query.get("action") === "player-feedback-status") {
      return route.fulfill({ json: { ok: true, hasUnread: feedbackStatus(route.request()) } });
    }
    if (query.get("action") === "player-feedback-video") {
      return route.fulfill({ status: 403, json: { ok: false } });
    }
    if (route.request().method() !== "GET") {
      writes.push(route.request().postDataJSON());
      return route.fulfill({ status: 500, json: { error: "No writes expected" } });
    }
    if (query.get("action") === "player-feedback") {
      const feedback = await readFeedback(route.request());
      return feedback ? route.fulfill({ json: { feedback } }) : route.fulfill({ status: 503, json: {} });
    }
    if (query.get("action") === "player-sharing" && !query.has("kind")) {
      return route.fulfill({ json: { sharing: { items: await readSharing() } } });
    }
    return route.fulfill({ json: query.get("action") === "dashboard" ? { players: [{ profile: detail.profile, overallStatus: rows.some((row) => row.status === "Active") ? "On Track" : "No Active Focus" }] } : detail });
  });
  await page.goto("/__idp-overview-test");
  await page.evaluate(async ({ editable, courage }) => {
    const module = await import("/src/modules/idp/index.mjs");
    const root = document.getElementById("idpWorkspace");
    root.addEventListener("click", module.handleClick);
    root.addEventListener("input", module.handleInput);
    root.addEventListener("change", module.handleChange);
    root.addEventListener("submit", module.handleSubmit);
    module.render({ ui: { idpWorkspace: root }, win: window, canEdit: () => editable,
      ...(courage ? { teamName: "North Carolina Courage", currentUser: { role: "coach" } } : {}) });
  }, { editable: canEdit, courage: courageCoach });
  await page.locator('[data-idp-player="p1"]').click();
  await expect(page.locator(".idp-focus-overview")).toBeVisible();
  // The profile imports its styles on first paint, after the player data can be visible.
  await expect(page.locator(".idp-focus-overview")).toHaveCSS("container-name", "idp-focus");
  await page.evaluate(() => document.fonts.ready.then(() => true));
  return { writes, detail, initial };
}

async function expectEqualFocusColumns(overview) {
  const boxes = await overview.locator(".idp-focus-slot > :only-child").evaluateAll((cards) =>
    cards.map((card) => card.getBoundingClientRect().toJSON()));
  expect(boxes).toHaveLength(3);
  for (const [index, box] of boxes.entries()) {
    expect(box.width).toBeCloseTo(boxes[0].width, 1);
    expect(box.top).toBeCloseTo(boxes[0].top, 1);
    expect(box.bottom).toBeCloseTo(boxes[0].bottom, 1);
    if (index) expect(box.left).toBeGreaterThan(boxes[index - 1].right);
  }
  return boxes;
}

async function expectProfileObservations(page, { reflections = true } = {}) {
  await expect(page.getByRole("article", { name: "Next session" })).toHaveCount(0);
  const board = page.locator(".idp-workflow-board");
  const panel = board.locator(".idp-signal-stream-panel");
  await expect(panel).toBeVisible();
  await expect(panel.locator(".idp-observations-head + .idp-signal-stream")).toBeVisible();
  await expect(panel.locator("textarea, form")).toHaveCount(0);
  const bounds = await board.boundingBox();
  const observations = await panel.boundingBox();
  expect(observations.x).toBeCloseTo(bounds.x, 1);
  const right = board.getByRole("article", { name: "Player reflections" });
  if (!reflections) {
    await expect(right).toHaveCount(0);
    expect(observations.width).toBeCloseTo(bounds.width, 1);
    return;
  }
  await expect(right).toBeVisible();
  const player = await right.boundingBox();
  expect(player.width).toBeCloseTo(observations.width, 1);
  expect(player.x + player.width).toBeCloseTo(bounds.x + bounds.width, 1);
  if (page.viewportSize().width > 900) {
    expect(player.y).toBeCloseTo(observations.y, 1);
    expect(player.height).toBeCloseTo(observations.height, 1);
    expect(player.x).toBeGreaterThan(observations.x + observations.width);
  } else {
    expect(player.y).toBeGreaterThan(observations.y + observations.height);
    expect(player.width).toBeCloseTo(bounds.width, 1);
  }
}

test("long main focus, supporting focus and empty personal slot share one row at 1180px", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1180, height: 763 });
  const { writes } = await mount(page, { rows: [
    { ...focuses[0], title: "Appropriate save selection and execution based on ball-carrier/striker distance" },
    focuses[1],
  ], goals: [], evidence: [], courageCoach: true });
  await page.locator("#idpWorkspace").evaluate((root) => { root.style.marginLeft = "88px"; });
  const overview = page.locator(".idp-focus-overview");
  await expectEqualFocusColumns(overview);
  await expect(overview.locator(".idp-focus-week")).toHaveCount(0);
  await expect(page.locator(".idp-profile-all-goals")).toHaveCount(0);
  await expect(overview.getByRole("button", { name: "0 Goals", exact: true })).toHaveCount(2);
  await expect(overview.locator('[data-idp-focus-slot="main"]').getByRole("button", { name: "0 Goals", exact: true })).toBeVisible();
  await expectProfileObservations(page);
  await expect(page.getByText("No reflections from FS Player yet.")).toBeVisible();
  await expect(page.getByText("No observations yet.", { exact: true })).toBeVisible();
  await expect(overview.getByRole("button", { name: "Add focus (Personal focus)" })).toBeVisible();
  expect(await overview.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  await overview.screenshot({ path: testInfo.outputPath("focus-row-1180.png") });
  await page.screenshot({ path: testInfo.outputPath("profile-empty-1180.png"), fullPage: true });
  await overview.getByRole("button", { name: "0 Exercises", exact: true }).click();
  await expect(page.getByText("No exercises linked to this focus.")).toBeVisible();
  await page.getByRole("button", { name: "Show all exercises" }).click();
  await expect(page.locator("[data-idp-board-select]")).toHaveCount(2);
  expect(writes).toEqual([]);
});

for (const width of [1180, 390]) {
  test(`staff focus mode filters goals, observations and authorized reflections together at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 850 });
    const rows = focuses.map((focus, i) => ({ ...focus, title: ["Dribble 1v1", "First touch", "Communication"][i] }));
    const goals = rows.map((focus, i) => ({ id: `goal-${i}`, focusId: focus.id, status: "active",
      title: ["10 dribbles per week", "Receive on the half-turn", "Call the press"][i], playerTracksAttempts: true }));
    const video = { kind: "video", available: true, clipId: "published", sharedAt: "2026-12-14T09:00:00Z", offsetMs: 10000 };
    const entries = [
      ["I found space.", { ...video, clipInstanceId: "direct" }],
      ["I checked my shoulder.", { ...video, clipId: "other", clipInstanceId: "via-evidence" }],
      ["My teammates heard me.", { kind: "goal", available: true, goalId: "goal-2", title: goals[2].title }],
      ["Weekly reflection", { kind: "week", weekStart: "2026-12-14" }],
      ["Unlinked publication", { ...video, clipId: "direct" }],
      ["Withdrawn", { ...video, available: false, clipInstanceId: "direct" }],
    ].map(([message, context], i) => ({ id: `ref-${i}`, context, message, createdAt: `2026-12-1${8-i}T17:00:00Z` }));
    entries[2].replies = ["Well done.", "Keep it up."].map((message, i) => ({
      id: `reply-${i}`, author: "coach", message, createdAt: entries[2].createdAt,
    }));
    const receipts = [];
    const { writes } = await mount(page, {
      rows, goals, courageCoach: true, readFeedback: () => entries,
      feedbackStatus: req => { if (req.method() === "POST") receipts.push(req.postDataJSON()); return true; },
      playerGoalAttempts: goals.map((goal, i) => ({ goalId: goal.id, target: 10, total: 5 + i, weekStart: "2026-12-14", weekEnd: "2026-12-20" })),
      goalCheckins: [{ goalId: "goal-0", value: 2, checkinOn: "2026-12-15" }],
      clipBank: [
        { id: "a", clipInstanceId: "direct", linkedFocusId: rows[0].id, status: "New", startMs: 366000 },
        { id: "b", clipInstanceId: "via-evidence", status: "New" },
      ],
      evidence: rows.map((row, i) => ({ id: `obs-${i}`, focusId: row.id, createdAt: "2026-12-16",
        note: ["Great change of pace.", "Opened up early.", "Good timing."][i],
        evidenceType: i === 1 ? "Video Clip" : "Coach Note", clipBankItemId: i === 1 ? "b" : "" })),
    });
    const overview = page.locator('[data-idp-mode="overview"]');
    const mode = page.locator('[data-idp-mode="focus"]');
    const cards = page.locator('[data-idp-mode="card"]');
    const weeks = page.locator(".idp-week-goal");
    const notes = page.locator(".idp-signal-stream-panel");
    const reflections = page.locator(".idp-player-reflection");
    await expect(overview).toHaveAttribute("aria-pressed", "true");
    await expect(weeks).toHaveCount(3);
    await expect(reflections).toHaveCount(6);
    await expect(reflections.nth(2).locator("button.idp-reflection-context")).toHaveText("Goal · Call the press");
    await expect(page.locator(".idp-focus-shortcuts").first().locator("button")).toHaveText(["1 Goal", "1 Video", "0 Exercises"]);
    await expect(reflections.first()).toContainText("6:06");
    const firstRow = reflections.first();
    await expect(firstRow.locator(".idp-thread-composer summary")).toBeVisible();
    const layout = await firstRow.evaluate(row => {
      const bounds = selector => row.querySelector(selector).getBoundingClientRect();
      const message = bounds(".idp-reflection-body > p");
      const reply = bounds(".idp-thread-composer summary");
      return {
        fits: row.scrollWidth <= row.clientWidth,
        height: row.getBoundingClientRect().height,
        replyBesideMessage: reply.left >= message.right && reply.top < message.bottom && reply.bottom > message.top,
      };
    });
    expect(layout.fits).toBe(true);
    expect(layout.replyBesideMessage).toBe(true);
    if (width >= 1180) expect(layout.height).toBeLessThanOrEqual(68);
    await page.screenshot({ path: testInfo.outputPath(`linked-idp-${width}.png`), fullPage: true });
    for (const i of [1, 2, 0]) {
      await cards.nth(i).press("Enter");
      await expect(cards.nth(i)).toBeFocused();
      await expect(cards.nth(i)).toHaveAttribute("aria-pressed", "true");
      await expect(mode).toHaveAttribute("aria-pressed", "true");
      await expect(weeks).toHaveCount(1);
      await expect(weeks).toContainText(goals[i].title);
      await expect(weeks.getByRole("meter")).toHaveAttribute("aria-valuenow", String(5 + i));
      await expect(notes.locator(".idp-stream-item")).toHaveCount(1);
      await expect(notes).toContainText(rows[i].title);
      await expect(notes.locator('[data-idp-action="evidence"]')).toHaveAttribute("data-focus-id", rows[i].id);
      await expect(reflections).toHaveCount(1);
      await expect(reflections).toContainText(entries[i].message);
      await expect(reflections.locator("strong").first()).toHaveText(rows[i].title);
      if (i === 2) await expect(page.locator(".idp-coach-assist")).not.toContainText("Review clips");
      expect(await page.locator(".idp-player-profile").evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    }
    await cards.first().click();
    await expect(overview).toHaveAttribute("aria-pressed", "true");
    await expect(reflections).toHaveCount(6);
    await mode.click();
    await expect(weeks).toHaveCount(1);
    await expect(weeks.locator(".idp-week-checkin")).toContainText("2 attempts");
    await overview.click();
    await expect(weeks).toHaveCount(3);
    await expect(notes.locator(".idp-stream-item")).toHaveCount(3);
    await cards.nth(1).click();
    await overview.click();
    await mode.click();
    await expect(cards.nth(1)).toHaveAttribute("aria-pressed", "true");
    await expect(weeks).toContainText(goals[1].title);
    expect(receipts).toEqual([]);
    expect(writes).toEqual([]);
  });
}

test("supporting and personal shortcuts open only that card's goals, videos and exercises", async ({ page }) => {
  const { writes } = await mount(page, {
    goals: [{ id: "g1", focusId: "support-focus", title: "Support target" }, { id: "g2", focusId: "personal-focus", title: "Personal target" }],
    clipBank: [{ id: "first", linkedFocusId: "main-focus" }, { id: "second", linkedFocusId: "personal-focus" }],
  });
  const supporting = page.locator('[data-idp-focus-slot="secondary"]');
  const personal = page.locator('[data-idp-focus-slot="personal"]');
  const back = page.getByRole("button", { name: "IDP", exact: true });
  await supporting.getByRole("button", { name: "1 Goal" }).click();
  await expect(page.locator(".idp-goal-card")).toHaveCount(1);
  await expect(page.locator(".idp-goal-card")).toContainText("Support target");
  await back.click();
  await personal.getByRole("button", { name: "1 Video" }).click();
  await expect(page.locator(".idp-clip-bank-row")).toHaveCount(1);
  await expect(page.locator('[data-idp-clip-select="second"]')).toBeVisible();
  await back.click();
  await supporting.getByRole("button", { name: "1 Exercise" }).click();
  await expect(page.locator("[data-idp-board-select]")).toHaveCount(1);
  await expect(page.locator('[data-idp-board-select="i1"]')).toBeFocused();
  expect(writes).toEqual([]);
});

test("Editing an observation preserves the full multiline note and its type", async ({ page }) => {
  const note = "Opened up early.\n\n" + "First touch into space. ".repeat(48) + "Final line.";
  const original = { id: "e1", focusId: "support-focus", note, evidenceType: "Leadership Note" };
  const { writes } = await mount(page, { evidence: [original] });
  await page.route("**/api/idp", async (route) => {
    const body = route.request().postDataJSON();
    writes.push(body);
    await route.fulfill({ json: { evidence: body.evidence } });
  });
  const more = page.getByLabel("More observation actions", { exact: true });
  await more.click();
  await page.getByRole("button", { name: "Edit observation", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Edit observation" });
  const input = dialog.getByRole("textbox", { name: "Note", exact: true });
  await expect(input).toHaveValue(note);
  await expect(input).toHaveAttribute("maxlength", "1200");
  await expect(dialog.locator("#idp-note-remaining")).toHaveText(`${1200 - note.length} characters left`);
  await expect(dialog.locator(".idp-observation-more span")).toHaveText("Leadership Note");
  await dialog.getByRole("button", { name: "Save observation" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(more).toBeFocused();
  expect(writes).toEqual([{ action: "update-evidence", evidence: {
    id: "e1", playerId: "p1", note, evidenceType: "Leadership Note",
  } }]);
});

test("Observations shows the list directly and adds a Coach Note through the Add dialog", async ({ page }) => {
  const { detail, writes } = await mount(page, { courageCoach: true });
  await expectProfileObservations(page);
  const panel = page.locator(".idp-signal-stream-panel");
  await expect(panel.locator(".idp-stream-item")).toContainText("Opened the passing lane");
  await expect(page.locator(".idp-player-reflections").getByRole("button", { name: "Player feedback" })).toBeVisible();
  const add = panel.getByRole("button", { name: "Add observation" });
  await add.click();
  const dialog = page.getByRole("dialog", { name: "Add observation", exact: true });
  await expect(dialog).toBeVisible();
  await expect(dialog.locator("[name=focusId]")).toHaveValue("main-focus");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toHaveCount(0);
  expect(writes).toEqual([]);

  await page.route("**/api/idp", async (route) => {
    const body = route.request().postDataJSON();
    writes.push(body);
    const evidence = { ...body.evidence, id: "new-note", createdAt: "2026-12-18T12:00:00Z" };
    detail.evidence.unshift(evidence);
    await route.fulfill({ json: { evidence } });
  });
  await add.click();
  await dialog.getByRole("combobox", { name: "Change focus" }).selectOption("personal-focus");
  await expect(dialog.locator(".idp-observation-level")).toHaveText("Personal focus");
  await dialog.locator("textarea[name=note]").fill("Organised the press early.");
  await dialog.getByRole("button", { name: "Add observation" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(panel.locator(".idp-stream-item")).toHaveCount(2);
  await expect(panel.locator(".idp-stream-item").first()).toContainText(focuses[2].title);
  expect(writes).toEqual([{ action: "add-evidence", evidence: {
    playerId: "p1", focusId: "personal-focus", note: "Organised the press early.", evidenceType: "Coach Note", sourceModule: "idp",
  } }]);
});

for (const width of [1280, 390]) {
  test(`main focus shortcuts keep linked content isolated at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 850 });
    const main = { ...focuses[0], id: "4765b949-4f59-4303-9d91-1515353b0101", title: "Dribble 1v1",
      category: "Technical", description: "Drive diagonally and beat your opponent 1v1.", reviewDate: "2026-12-21" };
    const record = { focusId: main.id, playerId: "p1" };
    const goalId = "4765b949-4f59-4303-9d91-1515353b0111";
    const { writes } = await mount(page, {
      rows: [main], courageCoach: true,
      goals: [{ ...record, id: goalId, title: "Dribble 1v1 10 times in a week", playerTracksAttempts: true,
        metricType: "count", targetValue: 10, unit: "attempts" }, { id: "other", title: "Other goal" }],
      goalCheckins: [{ goalId, value: 2, checkinOn: "2026-12-06" }],
      playerGoalAttempts: [{ goalId, weekStart: "2026-12-14", weekEnd: "2026-12-20", total: 6, target: 10 }],
      clipBank: [{ id: "one", linkedFocusId: main.id }, { id: "two" }, { id: "other" }],
      evidence: [
        { ...record, id: "note", evidenceType: "Coach Note", note: "Strong change of pace.", createdAt: "2026-12-15" },
        { ...record, id: "clip", evidenceType: "Video Clip", note: "Beat the defender.", clipBankItemId: "two", createdAt: "2026-12-13" },
      ],
      interventions: [
        { id: "recent", title: "Unlinked exercise", updatedAt: "2026-12-17" },
        { ...record, id: "drive", title: "1v1 – Drive diagonally", objective: "Attack the defender, then accelerate into space.", updatedAt: "2026-12-15",
          boardState: { tacticalPitchMode: "full-wide", tacticalElements: [
            { id: "a", type: "blue-player", x: 35, y: 64 }, { id: "b", type: "red-player", x: 60, y: 49 },
          ] } },
        { ...record, id: "turn", title: "1v1 – Turn", updatedAt: "2026-12-10" },
      ],
    });
    const button = (name) => page.getByRole("button", { name, exact: true });
    const back = button("IDP");
    const weekly = page.locator(".idp-focus-week");
    await expect(weekly.getByRole("meter")).toHaveAttribute("aria-valuenow", "6");
    await expect(weekly.locator(".idp-week-checkin")).toContainText("2 attempts");
    if (width === 1280) {
      const boxes = await expectEqualFocusColumns(page.locator(".idp-focus-overview"));
      const week = await weekly.boundingBox();
      expect(week.y).toBeGreaterThan(boxes[0].bottom);
      expect(week.width).toBeCloseTo(boxes[2].right - boxes[0].left, 0);
    }
    await expectProfileObservations(page);
    await expect(page.locator(".idp-profile-all-goals, .idp-goals-board")).toHaveCount(0);
    expect(await page.locator(".idp-player-profile").evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    await page.screenshot({ path: testInfo.outputPath(`staff-profile-${width}.png`), fullPage: true });
    await weekly.locator(".idp-week-checkin").click();
    await expect(page.locator("[data-idp-add-goal-checkin]")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(weekly.locator(".idp-week-checkin")).toBeFocused();
    await button("1 Goal").press("Enter");
    await expect(page.locator(".idp-goal-card")).toHaveCount(1);
    await expect(page.locator(".idp-goal-card")).toContainText("Dribble 1v1");
    await expect(page.locator(".idp-development-slot-empty")).toHaveCount(0);
    await button("Show all goals").click();
    await expect(page.locator(".idp-goal-card")).toHaveCount(2);
    await button("Clip Bank").click();
    await page.locator('[data-idp-clip-select="other"]').check();
    await back.click();
    await button("2 Videos").click();
    await expect(page.locator(".idp-clip-bank-row")).toHaveCount(2);
    await expect(page.locator('[data-idp-clip-select="other"]')).toHaveCount(0);
    await page.locator('[data-idp-clip-select="one"]').check();
    await expect(button("Open selected (1)")).toBeVisible();
    await button("Show all clips").click();
    await expect(page.locator(".idp-clip-bank-row")).toHaveCount(3);
    await expect(page.locator("[data-idp-clip-play-selected]")).toHaveCount(0);
    await back.click();
    await button("2 Exercises").click();
    await expect(page.locator("[data-idp-board-select]")).toHaveCount(2);
    await expect(page.locator('[data-idp-board-select="drive"]')).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator('[data-idp-board-select="drive"]')).toBeFocused();
    await button("Show all exercises").click();
    await expect(page.locator("[data-idp-board-select]")).toHaveCount(3);
    await back.click();
    await button("Player Board").click();
    await expect(page.locator('[data-idp-board-select="drive"]')).toContainText("Drive diagonally");
    await back.click();
    await page.getByLabel("Filter observations").selectOption("Coach Note");
    await expect(page.locator(".idp-stream-item")).toHaveCount(1);
    await expect(page.locator(".idp-stream-item")).toContainText("Strong change of pace");
    await page.locator(".idp-observations-head [data-idp-action]").click();
    await expect(page.locator("[data-idp-add-evidence] [name=focusId]")).toHaveValue(main.id);
    await page.keyboard.press("Escape");
    await page.getByLabel("Open quick actions").click();
    await page.getByRole("menuitem", { name: "Complete Review", exact: true }).click();
    await expect(page.locator("[data-idp-complete-review] [name=focusId]")).toHaveValue(main.id);
    await page.keyboard.press("Escape");
    expect(writes).toEqual([]);
  });
}

for (const [width, canEdit] of [[1450, true], [390, false]]) {
  test(`Coach Assist prioritizes new clips at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 820 });
    const { detail, writes } = await mount(page, {
      evidence: [],
      canEdit,
      clipBank: [
        { id: "new-clip", status: "New", videoTitle: "Pending clip from training" },
        { id: "reviewed-clip", status: "Reviewed", eventType: "match", matchTitle: "Reviewed match clip" },
        { id: "linked-clip", status: "Linked To Focus", videoTitle: "Linked match clip" },
        { id: "archived-clip", status: "Archived", videoTitle: "Archived clip" },
      ],
    });
    const assist = page.getByLabel("Open Coach Assist", { exact: true });
    const panel = page.getByRole("group", { name: "Coach assistance", exact: true });
    await assist.click();
    await expect(panel).toBeInViewport({ ratio: 1 });
    const reviewClips = panel.getByRole("button", { name: "Review clips", exact: true });
    await expect(reviewClips).toHaveAccessibleDescription("1 new clip");
    await expect(panel.getByRole("button")).toHaveCount(1);
    await reviewClips.press("Enter");
    const clipBankTab = page.getByRole("button", { name: "Clip Bank", exact: true });
    await expect(clipBankTab).toHaveAttribute("aria-pressed", "true");
    await expect(clipBankTab).toBeFocused();
    await expect(panel).toBeHidden();
    const reviewedClip = page.getByRole("button", { name: /^Play clip:.*Reviewed match clip/ });
    await expect(reviewedClip).toBeVisible();
    const clipSearch = page.getByRole("searchbox", { name: "Search clips" });
    await clipSearch.fill("No matching clip");
    await expect(reviewedClip).toHaveCount(0);
    await page.getByRole("button", { name: "IDP", exact: true }).click();
    await assist.click();
    await reviewClips.click();
    await expect(clipSearch).toHaveValue("");
    await expect(reviewedClip).toBeVisible();

    detail.clipBank[0].status = "Reviewed";
    await page.getByRole("button", { name: "Squad", exact: true }).click();
    await page.getByRole("button", { name: "Player One", exact: true }).click();
    await expect(page.locator(".idp-current-focus-card")).toContainText(focuses[0].title);
    await assist.click();
    await expect(reviewClips).toHaveCount(0);
    const nextAction = panel.getByRole("button", { name: canEdit ? "Add observation" : "Open Clip Bank", exact: true });
    await expect(nextAction).toHaveAccessibleDescription("No observations yet");
    await nextAction.click();
    if (canEdit) {
      const observation = page.getByRole("dialog", { name: "Add observation", exact: true });
      await expect(observation).toBeVisible();
      await observation.getByRole("button", { name: "Cancel", exact: true }).click();
    } else {
      await expect(clipBankTab).toHaveAttribute("aria-pressed", "true");
    }
    expect(writes).toEqual([]);
  });
}

for (const [width, canEdit] of [[1450, true], [390, false]]) {
  test(`focus links reveal the exact saved record without writes at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 820 });
    const link = { focusId: "support-focus", playerId: "p1" };
    const { writes } = await mount(page, {
      canEdit,
      goals: [
        { id: "first", title: "First goal", createdAt: "2026-12-14" },
        { ...link, id: "linked", title: "Third man runs", createdAt: "2026-12-01" },
        { ...link, id: "archived", title: "Archived", status: "archived" },
        { ...link, id: "foreign", title: "Other player", playerId: "p2" },
      ],
      evidence: [
        ...Array.from({ length: 6 }, (_, i) => ({ id: `later-${i}`, note: "Later note", createdAt: "2026-12-12" })),
        { ...link, id: "note", note: "Scan <before> the pass & run", createdAt: "2026-12-01" },
        { ...link, id: "other", note: "Unrelated", focusId: "main-focus" },
      ],
      interventions: [
        ...Array.from({ length: 4 }, (_, i) => ({ id: `other-${i}`, title: "Unrelated exercise", updatedAt: "2026-12-12" })),
        { ...link, id: "run", title: "Receive and turn", updatedAt: "2026-12-01" },
        { ...link, id: "removed", title: "Hidden exercise", status: "deleted" },
      ],
    });
    await page.getByRole("button", { name: "Player Board", exact: true }).click();
    await page.locator('[data-idp-board-select="other-1"]').click();
    await page.getByRole("button", { name: "Search exercises" }).click();
    await page.getByRole("searchbox", { name: "Search exercises" }).fill("unrelated");
    await page.getByRole("button", { name: "IDP", exact: true }).click();
    await page.locator('[data-idp-select-focus="support-focus"]').press("Enter");
    const links = page.locator("#idp-focus-detail-support-focus");
    await expect(links.getByRole("button")).toHaveCount(3);
    expect(await links.getByRole("button").evaluateAll((buttons) =>
      buttons.every((button) => button.scrollWidth <= button.clientWidth && button.offsetHeight >= 40))).toBe(true);
    await links.screenshot({ path: testInfo.outputPath(`focus-links-${width}.png`) });
    for (const [label, key] of [["Third man runs", "goal:linked"], ["Scan <before> the pass & run", "observation:note"]]) {
      const target = page.locator(`[data-idp-focus-target="${key}"]`);
      await expect(target).toBeHidden();
      await links.getByRole("button", { name: label, exact: true }).press("Enter");
      await expect(target).toBeFocused();
      await expect(target).toContainText(label);
      await expect(target).toBeInViewport();
      if (key === "goal:linked") {
        await expect(page.getByRole("button", { name: "Goals", exact: true })).toHaveAttribute("aria-pressed", "true");
        await page.getByRole("button", { name: "IDP", exact: true }).click();
      }
    }
    await links.getByRole("button", { name: "Receive and turn", exact: true }).click();
    const exercise = page.locator('[data-idp-board-select="run"]');
    await expect(exercise).toHaveAttribute("aria-pressed", "true");
    await expect(exercise).toBeFocused();
    await expect(exercise).toBeInViewport();
    await expect(page.locator("[data-idp-board-title], [data-idp-form-dialog]")).toHaveCount(0);
    expect(writes).toEqual([]);
  });
}

test("focus clips use direct and observation links once each, independent of the bank selection", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 820 });
  const direct = { playerId: "p1", linkedFocusId: "support-focus", eventType: "match", matchDate: "2026-12-12" };
  const observation = { playerId: "p1", focusId: direct.linkedFocusId, evidenceType: "Video Clip" };
  const { writes } = await mount(page, {
    canEdit: false,
    evidence: [
      { ...observation, id: "one", clipBankItemId: "direct" },
      { ...observation, id: "two", clipBankItemId: "indirect" },
      { ...observation, id: "three", clipBankItemId: "indirect" },
      { ...observation, id: "wrong-focus", focusId: "main-focus", clipBankItemId: "other" },
    ],
    clipBank: [
      { ...direct, id: "direct", matchTitle: "Home", startMs: 75000 },
      { ...direct, id: "indirect", matchTitle: "Away", linkedFocusId: "", startMs: 90000 },
      { ...direct, id: "other", matchTitle: "Other", linkedFocusId: "" },
      { ...direct, id: "foreign", matchTitle: "Foreign", playerId: "p2" },
      { ...direct, id: "archived", matchTitle: "Archived", status: "Archived" },
      { ...direct, id: "hidden", matchTitle: "Hidden", status: "Hidden" },
    ],
  });
  const bank = page.getByRole("button", { name: "Clip Bank", exact: true });
  await bank.click();
  const preselected = page.locator('[data-idp-clip-select="other"]');
  await preselected.check();
  await page.getByRole("button", { name: "IDP", exact: true }).click();
  await page.locator('[data-idp-select-focus="support-focus"]').click();
  const links = page.locator('#idp-focus-detail-support-focus [data-idp-focus-link="clip"]');
  await expect(links).toHaveText(["Home · 2026-12-12 · 1:15", "Away · 2026-12-12 · 1:30"]);
  for (const title of ["Home", "Away"]) {
    const link = links.filter({ hasText: title });
    await link.press("Enter");
    const dialog = page.getByRole("dialog", { name: "Player Clip Bank review player" });
    await expect(dialog.locator(".idp-clip-preview-title")).toContainText(title);
    await expect(dialog.getByRole("button", { name: "Reconnect local file" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(link).toBeFocused();
  }
  await bank.click();
  await expect(preselected).toBeChecked();
  expect(writes).toEqual([]);
});

for (const width of [1450, 768, 390]) {
  test(`focus cards preserve data and stay readable at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 950 });
    const { writes, detail, initial } = await mount(page);
    const overview = page.locator(".idp-focus-overview");
    const cards = overview.locator(".idp-focus-card");
    await expect(cards).toHaveCount(3);
    await expect(overview.locator(".idp-focus-week")).toContainText("Three controlled receptions");
    await expect(overview.locator('[data-idp-action="new-focus"]')).toHaveCount(0);
    for (const focus of focuses) {
      await expect(overview.getByRole("heading", { name: focus.title, exact: true })).toHaveCount(1);
    }
    const boxes = await cards.evaluateAll((items) => items.map((item) => { const { x, y, width, height } = item.getBoundingClientRect(); return { x, y, width, height }; }));
    expect(boxes.every((box) => box.x >= 0 && box.x + box.width <= width)).toBe(true);
    if (width >= 768) {
      await expectEqualFocusColumns(overview);
    }
    if (width === 390) {
      expect(boxes[1].y).toBeGreaterThan(boxes[0].y + boxes[0].height);
      expect(boxes[2].y).toBeGreaterThan(boxes[1].y + boxes[1].height);
    }
    const observation = page.locator(".idp-stream-item");
    const heading = observation.locator(".idp-stream-heading");
    const date = heading.locator("time");
    await expect(date).toHaveText("8 Sept");
    await expect(date).toHaveAttribute("datetime", "2026-09-08");
    const noteBox = await observation.getByText("Opened the passing lane", { exact: true }).boundingBox();
    const rowBox = await observation.boundingBox();
    const dateBox = await date.boundingBox();
    const title = heading.getByText(focuses[1].title, { exact: true });
    await expect(title).toHaveAttribute("title", "Coach Note");
    const titleBox = await title.boundingBox();
    expect(noteBox.x).toBeCloseTo(rowBox.x);
    expect(noteBox.width).toBeCloseTo(rowBox.width);
    expect(dateBox.x + dateBox.width).toBeCloseTo(rowBox.x + rowBox.width);
    expect(dateBox.y).toBeGreaterThanOrEqual(titleBox.y);
    expect(dateBox.y + dateBox.height).toBeLessThanOrEqual(titleBox.y + titleBox.height);
    expect(dateBox.y + dateBox.height).toBeLessThanOrEqual(noteBox.y);
    const options = heading.getByLabel("More observation actions", { exact: true });
    const focusEdit = overview.locator("[data-idp-edit-focus]").first();
    const editBox = await options.boundingBox();
    expect(titleBox.x + titleBox.width).toBeLessThan(editBox.x);
    expect(editBox.x + editBox.width).toBeLessThan(dateBox.x);
    expect(editBox.width).toBeCloseTo((await focusEdit.boundingBox()).width);
    expect(editBox.height).toBeCloseTo((await focusEdit.boundingBox()).height);
    await expect(options).toHaveCSS("opacity", "1");
    const edit = heading.getByRole("button", { name: "Edit observation", exact: true });
    await expect(edit).toBeHidden();
    await options.click();
    await expect(edit).toBeVisible();
    await expect(heading.getByRole("button", { name: "Delete observation", exact: true })).toBeInViewport({ ratio: 1 });
    await title.click();
    await expect(edit).toBeHidden();
    await testInfo.attach(`focus-cards-light-${width}.png`, { body: await overview.screenshot({ path: testInfo.outputPath(`focus-cards-light-${width}.png`) }), contentType: "image/png" });
    await page.locator('[data-idp-select-focus="support-focus"]').press("Enter");
    const selected = page.locator('[data-idp-select-focus="support-focus"]');
    await expect(selected).toHaveAttribute("aria-expanded", "true");
    await expect(selected).toBeFocused();
    const linked = page.locator("#idp-focus-detail-support-focus");
    await expect(linked).toContainText("Three controlled receptions");
    await expect(linked).toContainText("Opened the passing lane");
    await expect(linked).toContainText("Receive and turn");
    await expect(linked).not.toContainText("Unlinked exercise");
    await selected.press("Enter");
    await expect(linked).toBeHidden();
    await page.locator('[data-idp-edit-focus="personal-focus"]').click();
    await expect(page.locator('[data-idp-create-focus] [name="focusId"]')).toHaveValue("personal-focus");
    await expect(page.locator('[data-idp-create-focus] [name="title"]')).toHaveValue(focuses[2].title);
    await page.locator("[data-idp-close-action]").first().click();
    await page.evaluate(() => document.body.classList.add("is-dark-mode"));
    await testInfo.attach(`focus-cards-dark-${width}.png`, { body: await overview.screenshot({ path: testInfo.outputPath(`focus-cards-dark-${width}.png`) }), contentType: "image/png" });
    await expect(page.locator(".idp-profile-all-goals, .idp-goals-board")).toHaveCount(0);
    await expectProfileObservations(page, { reflections: false });
    const toolbar = page.locator(".idp-profile-toolbar");
    const menu = toolbar.getByRole("navigation", { name: "Player profile navigation" });
    const selectedTab = menu.locator('button[aria-pressed="true"]');
    const styleOf = (button) => button.evaluate((node) => {
      const { backgroundColor, color, borderBottomColor, minHeight, padding } = getComputedStyle(node);
      return { backgroundColor, color, borderBottomColor, minHeight, padding };
    });
    const squad = toolbar.getByRole("button", { name: "Squad", exact: true });
    const goalsTab = menu.getByRole("button", { name: "Goals", exact: true });
    await page.mouse.move(0, 0);
    await expect(selectedTab).toHaveText("IDP");
    expect(await styleOf(squad)).toEqual(await styleOf(goalsTab));
    const activeStyle = await styleOf(selectedTab);
    expect(activeStyle.borderBottomColor).not.toBe((await styleOf(goalsTab)).borderBottomColor);
    await goalsTab.click();
    const goalsPanel = page.locator(".idp-profile-goals-page");
    const slots = goalsPanel.locator("[data-idp-goal-slot]");
    await expect(slots).toHaveCount(3);
    await expect(goalsPanel.locator(".idp-development-slot-empty h3")).toHaveText(["Primary goal", "Leadership goal"]);
    await expect(goalsPanel.getByRole("region", { name: "Supporting goal" })).toContainText("Three controlled receptions");
    const slotBoxes = await slots.evaluateAll((items) => items.map((item) => item.getBoundingClientRect().toJSON()));
    for (const slot of slotBoxes) {
      expect(slot.width).toBeCloseTo(slotBoxes[0].width, 1);
      expect(slot.right).toBeLessThanOrEqual(width);
    }
    await expect(selectedTab).toHaveText("Goals");
    await page.mouse.move(0, 0);
    await expect.poll(() => styleOf(selectedTab)).toEqual(activeStyle);
    await expect(squad).toBeVisible();
    await squad.press("Enter");
    await expect(page.getByRole("table", { name: "Player development overview" })).toBeVisible();
    expect(writes).toEqual([]);
    expect(detail).toEqual(initial);
  });
}

test("single and read-only focus overviews do not invent or lose focuses", async ({ page }) => {
  const { writes } = await mount(page, { rows: [focuses[0]], canEdit: false });
  await expect(page.locator(".idp-signal-stream-panel").getByRole("button", { name: "Add observation" })).toHaveCount(0);
  const note = page.locator(".idp-stream-item");
  await expect(note.locator(".idp-stream-actions")).toHaveCount(0);
  expect(await note.evaluate(el => el.getBoundingClientRect().right - el.querySelector("time").getBoundingClientRect().right)).toBeCloseTo(0);
  const overview = page.getByRole("region", { name: "Development focuses" });
  await expect(overview.getByRole("heading", { name: /^Development focuses/ })).toHaveCount(0);
  await expect(overview.locator(":scope > :first-child")).toHaveClass("idp-focus-card-grid");
  await expect(page.locator(".idp-focus-card")).toHaveCount(1);
  await expect(overview.locator(".idp-development-slot-empty h3")).toHaveText(["Supporting focus", "Personal focus"]);
  await expect(page.getByRole("button", { name: /^Add goal/ })).toHaveCount(0);
  await expect(page.locator("[data-idp-edit-focus]")).toHaveCount(0);
  await expect(page.locator('[data-idp-action="new-focus"]')).toHaveCount(0);
  await page.locator('[data-idp-select-focus="main-focus"]').click();
  await expect(page.locator("#idp-focus-detail-main-focus")).toBeVisible();
  expect(writes).toEqual([]);
});

test("previous focuses remain accessible without filling empty active slots", async ({ page }) => {
  const { writes } = await mount(page, { rows: [{ ...focuses[0], status: "Completed" }] });
  await expect(page.locator("[data-idp-profile-linked]")).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Development focuses" }).locator(".idp-development-slot-empty h3")).toHaveText(["Main focus", "Supporting focus", "Personal focus"]);
  await expect(page.getByRole("button", { name: "Add focus (Main focus)" })).toBeVisible();
  await page.getByText("Previous focuses (1)", { exact: true }).click();
  await page.locator('[data-idp-select-focus="main-focus"]').click();
  await expect(page.locator("#idp-focus-detail-main-focus")).toBeVisible();
  expect(writes).toEqual([]);
});

test("Add focus stays at the top right of each empty focus card", async ({ page }) => {
  await mount(page, { rows: [focuses[0]] });
  const slots = page.locator(".idp-focus-slot > .idp-development-slot-empty");
  await expect(slots).toHaveCount(2);
  for (const width of [1180, 768, 390]) {
    await page.setViewportSize({ width, height: 763 });
    for (const slot of await slots.all()) {
      const card = await slot.boundingBox();
      const title = await slot.getByRole("heading").boundingBox();
      const button = await slot.getByRole("button").boundingBox();
      expect(button.y - card.y).toBeLessThan(20);
      expect(button.x).toBeGreaterThan(title.x + title.width);
      expect(button.y + button.height / 2).toBeCloseTo(title.y + title.height / 2, 0);
      const rightInset = card.x + card.width - button.x - button.width;
      expect(rightInset).toBeGreaterThan(0);
      expect(rightInset).toBeLessThan(20);
    }
  }
});

test("each empty slot opens a blank focus form with the right priority", async ({ page }) => {
  const { writes, detail, initial } = await mount(page, { rows: [] });
  await expect(page.locator(".idp-focus-card")).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Development focuses" }).locator(".idp-development-slot-empty h3")).toHaveText(["Main focus", "Supporting focus", "Personal focus"]);
  for (const [label, level] of [["Personal focus", "personal"], ["Supporting focus", "secondary"], ["Main focus", "main"]]) {
    await page.getByRole("button", { name: `Add focus (${label})`, exact: true }).click();
    const dialog = page.getByRole("dialog", { name: `Add ${label.toLowerCase()}`, exact: true });
    await expect(dialog.getByLabel("Priority")).toHaveValue(level);
    await expect(dialog.locator('input[name="title"]')).toHaveValue("");
    await dialog.getByRole("button", { name: "Close", exact: true }).click();
  }
  expect(writes).toEqual([]);
  expect(detail).toEqual(initial);
});

test("a draft stays in its slot alongside an active focus of the same type", async ({ page }) => {
  await mount(page, { rows: [focuses[0], { ...focuses[0], id: "draft-focus", status: "Draft" }, { ...focuses[1], status: "Draft" }] });
  const main = page.locator('[data-idp-focus-slot="main"]');
  await expect(main.locator('[data-idp-select-focus="main-focus"]')).toBeVisible();
  await expect(main.locator('[data-idp-select-focus="draft-focus"]')).toBeVisible();
  await expect(page.getByRole("region", { name: "Development focuses" }).locator(".idp-development-slot-empty")).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Add focus (Personal focus)" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Add focus", exact: true })).toBeVisible();
  await expect(page.locator(".idp-focus-history")).toHaveCount(0);
});

test("all three saved active focuses open their own player-sharing preview", async ({ page }) => {
  const rows = focuses.map((focus, index) => ({
    ...focus, id: `4765b949-4f59-4303-9d91-1515353b010${index + 1}`,
  }));
  await mount(page, { courageCoach: true, rows });
  const loaded = [];
  await page.route("**/api/idp?action=player-sharing&playerId=p1**", (route) => {
    expect(route.request().method()).toBe("GET");
    const id = new URL(route.request().url()).searchParams.get("id");
    if (!id) return route.fallback();
    const focus = rows.find((row) => row.id === id);
    loaded.push(id);
    return route.fulfill({ json: { sharing: { item: {
      ...focus, kind: "focus", revision: 0, sourceVersion: focus.rowVersion,
    } } } });
  });
  const triggers = page.getByRole("button", { name: "Share focus with player", exact: true });
  await expect(triggers).toHaveCount(rows.length);
  for (const focus of rows) {
    await page.locator(`[data-idp-share-kind="focus"][data-idp-share-id="${focus.id}"]`).click();
    const dialog = page.getByRole("dialog", { name: "Share focus", exact: true });
    await expect(dialog.getByText(focus.title, { exact: true })).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Share with player", exact: true })).toBeEnabled();
    await dialog.getByRole("button", { name: "Close", exact: true }).click();
  }
  expect(loaded).toEqual(rows.map(({ id }) => id));
});

test("focus and observation share icons have a tooltip and open the existing preview", async ({ page }) => {
  const focus = { ...focuses[0], id: "4765b949-4f59-4303-9d91-1515353b0101" };
  const note = { id: "4765b949-4f59-4303-9d91-1515353b0102", note: "Opened the passing lane", evidenceType: "Coach Note" };
  const goal = { id: "4765b949-4f59-4303-9d91-1515353b0103", title: "Three controlled receptions", status: "active" };
  const { writes } = await mount(page, { rows: [focus], evidence: [note], goals: [goal], courageCoach: true });
  await page.route("**/api/idp?action=player-sharing&playerId=p1**", (route) => {
    expect(route.request().method()).toBe("GET");
    if (!new URL(route.request().url()).searchParams.has("kind")) return route.fallback();
    return route.fulfill({ json: { sharing: { item: {
      id: note.id, kind: "observation", title: note.evidenceType, description: note.note, revision: 0, sourceVersion: 1,
    } } } });
  });

  const focusShare = page.getByRole("button", { name: "Share focus with player", exact: true });
  const actions = page.getByRole("group", { name: "Observation actions", exact: true });
  const observationShare = actions.getByRole("button", { name: "Share observation with player", exact: true });
  const observationOptions = actions.getByLabel("More observation actions", { exact: true });
  const observationEdit = actions.getByRole("button", { name: "Edit observation", exact: true });
  const observationDelete = actions.getByRole("button", { name: "Delete observation", exact: true });
  await expect(focusShare.locator("svg")).toBeVisible();
  await expect(observationShare.locator("svg")).toBeVisible();
  await page.getByRole("button", { name: "Goals", exact: true }).click();
  await expect(page.getByRole("button", { name: "Share goal with player", exact: true }).locator("svg")).toBeVisible();
  await page.getByRole("button", { name: "IDP", exact: true }).click();

  const focusTip = focusShare.locator(".idp-share-tooltip");
  await expect(focusShare).toHaveAttribute("data-idp-share-status", "unshared");
  await expect(focusTip).toBeHidden();
  await focusShare.hover();
  await expect(focusTip).toBeVisible();
  await expect(focusTip).toHaveText("Share with player");
  await page.mouse.move(0, 0);
  await expect(focusTip).toBeHidden();

  expect(await actions.evaluate((group) => {
    const header = group.closest(".idp-stream-heading");
    const date = header.querySelector("time").getBoundingClientRect();
    const rightEdge = Math.abs(header.getBoundingClientRect().right - date.right) < 1;
    const message = header.parentElement.querySelector(":scope > span");
    const actions = group.getBoundingClientRect();
    return rightEdge && actions.right < date.left && actions.bottom <= message.getBoundingClientRect().top;
  })).toBe(true);
  await observationShare.press("Tab");
  await expect(observationOptions).toBeFocused();
  await observationOptions.press("Enter");
  await observationOptions.press("Tab");
  await expect(observationEdit).toBeFocused();
  await observationEdit.press("Tab");
  await expect(observationDelete).toBeFocused();
  await observationDelete.press("Enter");
  const confirmDelete = page.getByRole("alertdialog", { name: "Delete observation?", exact: true });
  await expect(confirmDelete).toBeVisible();
  await confirmDelete.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(confirmDelete).toHaveCount(0);
  await observationEdit.press("Shift+Tab");
  await expect(observationOptions).toBeFocused();
  await observationOptions.press("Enter");
  await observationOptions.press("Shift+Tab");
  await expect(observationShare).toBeFocused();
  await expect(observationShare.locator(".idp-share-tooltip")).toBeVisible();
  await observationShare.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Share observation", exact: true });
  await expect(dialog.getByText(note.note)).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Share with player", exact: true })).toBeEnabled();
  expect(writes).toEqual([]);
});

test("sharing icons reflect player visibility after a focus is withdrawn", async ({ page }) => {
  const focus = { ...focuses[0], id: "4765b949-4f59-4303-9d91-1515353b0101" };
  const note = { id: "4765b949-4f59-4303-9d91-1515353b0102", focusId: focus.id, note: "Opened the passing lane", evidenceType: "Coach Note", row_version: 1 };
  let shared = { ...focus, kind: "focus", published: true, visible: true, revision: 1, sourceVersion: 4 };
  let available = true;
  let publishedNoteVersion = 1;
  const noteSharing = () => ({
    ...note, kind: "observation", title: note.evidenceType, published: true, visible: shared.visible,
    revision: 1, sourceVersion: 1, publishedSourceVersion: publishedNoteVersion, playerSeenAt: "2026-12-01T14:30:00Z",
  });
  const readSharing = () => available ? [shared, noteSharing()] : null;
  await page.clock.install();
  await mount(page, { rows: [focus], evidence: [note], courageCoach: true, readSharing });
  let confirmWithdraw;
  const pendingWithdraw = new Promise((resolve) => { confirmWithdraw = resolve; });
  await page.route("**/api/idp?action=player-sharing&playerId=p1**", async (route) => {
    if (route.request().method() === "POST") {
      expect(route.request().postDataJSON()).toMatchObject({ id: focus.id, operation: "withdraw", revision: 1 });
      await pendingWithdraw;
      shared = { ...shared, published: false, visible: false, revision: 2 };
    } else {
      const kind = new URL(route.request().url()).searchParams.get("kind");
      if (!kind) return route.fallback();
      if (kind === "observation") return route.fulfill({ json: { sharing: { item: noteSharing() } } });
    }
    return route.fulfill({ json: { sharing: { item: shared } } });
  });
  const focusShare = page.getByRole("button", { name: "Share focus with player", exact: true });
  const noteShare = page.getByRole("button", { name: "Share observation with player", exact: true });
  const noteMark = noteShare.locator("[data-idp-share-seen-mark]");
  await expect(focusShare).toHaveAttribute("data-idp-share-status", "visible");
  await expect(focusShare.locator("[data-idp-share-seen-mark]")).toBeHidden();
  await expect(noteShare).toHaveAttribute("data-idp-share-status", "visible");
  await expect(noteMark).toBeVisible();
  await expect(noteShare).toHaveAccessibleDescription("Seen by player · 1 Dec 2026, 09:30. Visible to the player. Open sharing options.");
  await expect(noteShare.locator(".idp-share-slash")).toBeHidden();
  const receipt = page.locator("[data-idp-player-seen]");
  await expect(receipt).toBeVisible();
  await expect(receipt).toHaveText("Seen by player · 1 Dec 2026, 09:30");
  await noteShare.click();
  const observationDialog = page.getByRole("dialog", { name: "Share observation", exact: true });
  await expect(observationDialog.getByText("Seen by player · 1 Dec 2026, 09:30")).toBeVisible();
  await observationDialog.getByRole("button", { name: "Close", exact: true }).click();
  await focusShare.click();
  const dialog = page.getByRole("dialog", { name: "Share focus", exact: true });
  await dialog.getByRole("button", { name: "Remove from player view" }).click();
  await expect(dialog.getByRole("status")).toHaveText("Removing from player view…");
  await expect(noteShare).toHaveAttribute("data-idp-share-status", "visible");
  await dialog.getByRole("button", { name: "Close" }).click();
  confirmWithdraw();
  await expect(focusShare).toHaveAttribute("data-idp-share-status", "unshared");
  await expect(focusShare).toBeFocused();
  await expect(noteShare).toHaveAttribute("data-idp-share-status", "hidden");
  await expect(noteMark).toBeHidden();
  await expect(receipt).toBeHidden();
  await expect(noteShare.locator(".idp-share-tooltip")).toHaveText("Shared, hidden from player");
  await expect(noteShare.locator(".idp-share-slash")).toBeVisible();

  shared = { ...shared, published: true, visible: true, revision: 3 };
  await page.clock.fastForward(30000);
  await expect(noteShare).toHaveAttribute("data-idp-share-status", "visible");
  await expect(receipt).toBeVisible();
  await expect(noteMark).toBeVisible();
  await expect(noteShare.locator(".idp-share-tooltip")).toHaveText("Seen by player · 1 Dec 2026, 09:30");
  publishedNoteVersion = 2;
  await page.clock.fastForward(30000);
  await expect(noteMark).toBeHidden();
  await expect(receipt).toBeHidden();
  await expect(noteShare.locator(".idp-share-tooltip")).toHaveText("Shared with player");
  available = false;
  await page.clock.fastForward(30000);
  await expect(noteShare).toHaveAttribute("data-idp-share-status", "unavailable");
  await expect(receipt).toBeHidden();
  await expect(noteShare.locator(".idp-share-slash")).toBeHidden();
});

for (const kind of ["goal", "focus"]) {
  test(`Share ${kind} has a visible confirmation button even in a short dialog`, async ({ page }) => {
    const isFocus = kind === "focus";
    await page.setViewportSize(isFocus ? { width: 390, height: 480 } : { width: 1180, height: 756 });
    const record = {
      id: "4765b949-4f59-4303-9d91-1515353b0107",
      title: isFocus ? "Receive under pressure" : "Three controlled receptions",
      description: isFocus ? "Scan before the pass arrives. Open the next passing lane. ".repeat(30) : "",
    };
    const fixture = isFocus
      ? { rows: [{ ...focuses[0], ...record }] }
      : { goals: [{ ...record, focusId: "main-focus", status: "active" }] };
    let item = { ...record, kind, visible: false, published: false, revision: 0, sourceVersion: 4, nextStep: "" };
    await mount(page, { courageCoach: true, ...fixture, readSharing: () => [item] });
    await expect(page.getByRole("article", { name: "Legacy player view" })).toHaveCount(0);
    if (isFocus) await page.evaluate(() => document.body.classList.add("is-dark-mode"));

    const changes = [];
    await page.route("**/api/idp?action=player-sharing&playerId=p1**", (route) => {
      if (route.request().method() === "POST") {
        const change = route.request().postDataJSON();
        changes.push(change);
        const published = change.operation === "publish";
        item = { ...item, visible: published, published, revision: item.revision + 1, nextStep: change.nextStep ?? item.nextStep };
      } else if (!new URL(route.request().url()).searchParams.has("kind")) {
        return route.fallback();
      }
      return route.fulfill({ json: { sharing: { item } } });
    });
    if (kind === "goal") await page.getByRole("button", { name: "Goals", exact: true }).click();
    const trigger = page.getByRole("button", { name: `Share ${kind} with player`, exact: true });
    await expect(trigger).toHaveAttribute("data-idp-share-status", "unshared");
    await expect(trigger.locator(".idp-share-slash")).toBeVisible();
    await trigger.click();
    const dialog = page.getByRole("dialog", { name: `Share ${kind}`, exact: true });
    const sharedBadge = dialog.locator(".idp-share-dialog-badge");
    const close = dialog.getByRole("button", { name: "Close", exact: true });
    await expect(dialog.getByText(record.title, { exact: true })).toBeVisible();
    const confirmedShare = dialog.getByRole("button", { name: "Share with player", exact: true });
    await expect(confirmedShare).toBeInViewport({ ratio: 1 });
    await page.mouse.move(0, 0);
    await expect(confirmedShare).toHaveCSS("background-color", "rgb(15, 118, 110)");
    await expect(confirmedShare).toHaveCSS("color", "rgb(255, 255, 255)");
    expect(changes).toEqual([]);
    if (isFocus) {
      expect(await dialog.locator(".idp-share-form-body").evaluate((body) => body.scrollHeight > body.clientHeight)).toBe(true);
      await dialog.getByRole("textbox", { name: /Next step for the player/ }).fill("Scan both shoulders.");
      await expect(confirmedShare).toBeInViewport({ ratio: 1 });
    }
    await confirmedShare.click();
    const feedback = dialog.getByRole("status");
    await expect(feedback).toHaveText("Shared with Player One.");
    await expect(feedback).toHaveCSS("clip-path", "inset(50%)");
    await expect(sharedBadge).toHaveText("Shared");
    await expect(sharedBadge).toBeInViewport({ ratio: 1 });
    await expect(close).toBeFocused();
    const badgeBox = await sharedBadge.boundingBox();
    const closeBox = await close.boundingBox();
    expect(badgeBox.x + badgeBox.width).toBeLessThan(closeBox.x);
    expect(badgeBox.y + badgeBox.height / 2).toBeCloseTo(closeBox.y + closeBox.height / 2, 0);
    await expect(trigger).toHaveAttribute("data-idp-share-status", "visible");
    expect(changes).toEqual([{
      id: record.id, kind, operation: "publish", revision: 0, sourceVersion: 4,
      ...(isFocus ? { nextStep: "Scan both shoulders." } : {}),
    }]);
    await expect(dialog.getByRole("button", { name: "Update shared preview" })).toBeInViewport({ ratio: 1 });
    await dialog.getByRole("button", { name: "Remove from player view" }).click();
    await expect(dialog.getByRole("status")).toHaveText("Removed from player view.");
    expect(changes[1]).toEqual({ id: record.id, kind, operation: "withdraw", revision: 1 });
    await dialog.getByRole("button", { name: "Close" }).click();
    await expect(trigger).toBeFocused();
    await expect(trigger).toHaveAttribute("data-idp-share-status", "unshared");
    await expect(trigger.locator(".idp-share-slash")).toBeVisible();
  });
}

test("sharing confirms a goal view only for the current published revision", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 850 });
  await page.clock.install();
  const goal = {
    id: "4765b949-4f59-4303-9d91-1515353b0108",
    title: "Open the first passing lane", status: "active", rowVersion: 4,
  };
  let item = {
    ...goal, kind: "goal", published: true, visible: true, revision: 1,
    sourceVersion: goal.rowVersion, publishedSourceVersion: goal.rowVersion,
  };
  let available = true;
  const { writes } = await mount(page, { courageCoach: true, goals: [goal], readSharing: () => available ? [item] : null });
  await page.route("**/api/idp?action=player-sharing&playerId=p1**", (route) => {
    const request = route.request();
    if (request.method() === "POST") {
      const mutation = request.postDataJSON();
      writes.push(mutation);
      item = { ...item, revision: 2, publishedSourceVersion: mutation.sourceVersion, playerSeenAt: null };
    } else if (!new URL(request.url()).searchParams.has("kind")) {
      return route.fallback();
    }
    return route.fulfill({ json: { sharing: { item } } });
  });
  await page.getByRole("button", { name: "Goals", exact: true }).click();
  const trigger = page.getByRole("button", { name: "Share goal with player", exact: true });
  const checkMark = trigger.locator("[data-idp-share-seen-mark]");
  const tooltip = trigger.locator(".idp-share-tooltip");
  await expect(trigger).toHaveAttribute("data-idp-share-status", "visible");
  await expect(checkMark).toBeHidden();
  await expect(tooltip).toHaveText("Shared with player");
  await expect(trigger).toHaveAccessibleDescription("Visible to the player. Open sharing options.");

  item = { ...item, playerSeenAt: "2026-12-01T14:30:00Z" };
  await page.clock.fastForward(30000);
  await expect(trigger).toHaveAttribute("data-idp-share-status", "visible");
  await expect(checkMark).toBeVisible();
  await expect(checkMark).toHaveCSS("width", "12px");
  expect((await trigger.boundingBox()).width).toBeGreaterThanOrEqual(34);
  await expect(trigger).toHaveAccessibleDescription("Seen by player · 1 Dec 2026, 09:30. Visible to the player. Open sharing options.");
  await trigger.hover();
  await expect(tooltip).toHaveText("Seen by player · 1 Dec 2026, 09:30");
  await expect(tooltip).toBeInViewport({ ratio: 1 });
  await trigger.click();
  const dialog = page.getByRole("dialog", { name: "Share goal", exact: true });
  await expect(dialog.getByText("Seen by player · 1 Dec 2026, 09:30", { exact: true })).toBeVisible();
  await dialog.getByRole("button", { name: "Close" }).click();

  item = { ...item, sourceVersion: 5 };
  await page.clock.fastForward(30000);
  await expect(checkMark).toBeVisible();
  await expect(trigger).toHaveAttribute("data-idp-share-status", "visible");
  await trigger.click();
  await expect(dialog.getByText(/The player sees the previously shared version/)).toBeVisible();
  await expect(dialog.getByText("Seen by player · 1 Dec 2026, 09:30", { exact: true })).toBeVisible();
  await dialog.getByRole("button", { name: "Update shared preview" }).click();
  await expect(dialog.getByRole("status")).toHaveText("Shared with Player One.");
  await expect(checkMark).toBeHidden();
  expect(writes).toEqual([{ id: goal.id, kind: "goal", operation: "publish", revision: 1, sourceVersion: 5 }]);
  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(trigger).toHaveAttribute("data-idp-share-status", "visible");
  await expect(tooltip).toHaveText("Not seen by the player yet");

  available = false;
  await page.clock.fastForward(30000);
  await expect(trigger).toHaveAttribute("data-idp-share-status", "unavailable");
  await expect(checkMark).toBeHidden();
  await expect(trigger.locator(".idp-share-slash")).toBeHidden();
  await expect(trigger).toHaveAccessibleDescription("Sharing status could not be confirmed. Open sharing options.");
});

test("Observations and Player reflections share compact rows even when either message wraps", async ({ page }, testInfo) => {
  const dates = Array.from({ length: 8 }, (_, i) => `2026-12-0${8 - i}T14:00:00Z`);
  const evidence = dates.map((createdAt, i) => ({
    createdAt, id: `4765b949-4f59-4303-9d91-1515353b010${i}`, evidenceType: "Coach Note",
    note: i === 1 || i === 5 ? "Kept the ball under pressure. ".repeat(6) : "Great change of pace.",
  }));
  const feedback = dates.map((createdAt, i) => ({
    createdAt, id: `ref-${i}`, message: i === 2 ? "I looked up before turning. ".repeat(6) : "I found space.",
    context: { kind: "video", available: true, offsetMs: 6000, clipId: `clip-${i}`, title: "NCC - Denver · 6:06" },
  }));
  const { writes } = await mount(page, { evidence, courageCoach: true, readFeedback: () => feedback });
  const board = page.locator(".idp-workflow-board");
  const notes = board.locator(".idp-stream-item:visible");
  const reflections = board.locator(".idp-player-reflection:visible");
  await expect(reflections).toHaveCount(5);
  const bounds = rows => rows.evaluateAll(items => items.map(item => {
    const { top, bottom, height } = item.getBoundingClientRect();
    return { top, bottom, height };
  }));
  for (const width of [1470, 1180, 390]) {
    await page.setViewportSize({ width, height: 763 });
    await expectProfileObservations(page);
    const left = await bounds(notes);
    const right = await bounds(reflections);
    expect(left[0].height).toBeLessThanOrEqual(68);
    expect(left[1].height).toBeGreaterThan(left[0].height);
    expect(right[2].height).toBeGreaterThan(right[0].height);
    if (width > 900) {
      expect(left).toEqual(right);
      const dates = rows => bounds(rows.locator(".idp-stream-heading time"));
      expect(await dates(notes)).toEqual(await dates(reflections));
    } else expect(left[2].height).toBeLessThan(right[2].height);
    await board.screenshot({ path: testInfo.outputPath(`paired-streams-${width}.png`) });
  }
  await page.setViewportSize({ width: 1180, height: 763 });
  await board.locator(".idp-signal-stream-panel").getByText("Show more").click();
  await expect(notes).toHaveCount(8);
  await expect(reflections).toHaveCount(5);
  await board.locator(".idp-player-reflections").getByText("Show more").click();
  await expect(reflections).toHaveCount(8);
  await board.screenshot({ path: testInfo.outputPath("paired-streams-expanded.png") });
  expect(await bounds(notes)).toEqual(await bounds(reflections));
  await reflections.first().getByText("Reply", { exact: true }).click();
  await expect(reflections.first().getByRole("textbox")).toBeVisible();
  expect(await bounds(notes)).toEqual(await bounds(reflections));
  expect(writes).toEqual([]);
});

test("a refresh warning does not overlap cached reflections or Show more", async ({ page }) => {
  const entries = Array.from({ length: 6 }, (_, i) => ({
    id: `ref-${i}`, message: `Message ${i}`, createdAt: `2026-12-0${6 - i}T14:00:00Z`,
  }));
  await page.clock.install();
  let fail = false;
  await mount(page, { courageCoach: true, readFeedback: () => fail ? null : entries });
  const panel = page.locator(".idp-player-reflections");
  const rows = panel.locator(".idp-player-reflection:visible");
  await expect(rows).toHaveCount(5);
  fail = true;
  await page.clock.fastForward(31_000);
  await expect(panel.getByRole("status")).toContainText("Could not load");
  await expect(rows).toHaveCount(5);
  const last = await rows.last().boundingBox();
  const more = await panel.getByText("Show more").boundingBox();
  expect(more.y).toBeGreaterThanOrEqual(last.y + last.height);
});

test("submitted FS Player reflections stay separate from staff notes without triggering receipts", async ({ page }, testInfo) => {
  const feedback = [
    { id: "r1", createdAt: "2026-12-01T17:00:00Z", message: "Can we practise turning under pressure?" },
    { id: "r2", createdAt: "2026-12-02T00:19:00Z", message: "I checked my shoulder before receiving.\nI had time to turn." },
  ];
  const receipts = [];
  const { writes } = await mount(page, {
    courageCoach: true,
    evidence: [{ id: "e1", focusId: "main-focus", evidenceType: "Player Reflection", note: "Staff recorded this during training.", createdAt: "2026-12-01T17:00:00Z" }],
    readFeedback: (request) => {
      expect(new URL(request.url()).searchParams.get("playerId")).toBe("p1");
      return [...feedback, feedback[0]];
    },
    feedbackStatus: (request) => {
      if (request.method() === "POST") receipts.push(request.postDataJSON());
      return true;
    },
  });
  const board = page.locator(".idp-workflow-board");
  const left = board.locator(".idp-signal-stream-panel");
  const right = board.getByRole("article", { name: "Player reflections" });
  await expect(left).toContainText("Staff recorded this during training.");
  await expect(left).not.toContainText(feedback[0].message);
  await expect(right).not.toContainText("Staff recorded");
  await expect(right.locator("h3")).toHaveText("Player reflections 2");
  await expect(right.locator("p")).toHaveText([feedback[1].message, feedback[0].message]);
  await expect(right.locator("time").first()).toHaveText("1 Dec (19:19)");
  await expect(right.locator("p").first()).toHaveCSS("white-space", "pre-wrap");
  await expect(right.getByRole("button", { name: "Player feedback" })).toHaveCount(1);
  for (const width of [1180, 390]) {
    await page.setViewportSize({ width, height: 763 });
    await expectProfileObservations(page);
    expect(await board.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
    await board.screenshot({ path: testInfo.outputPath(`reflections-${width}.png`) });
  }
  await expect(right.getByRole("button", { name: "Player feedback" })).toHaveAttribute("data-idp-feedback-unread", "true");
  expect(receipts).toEqual([]);
  expect(writes).toEqual([]);
});

test("a delayed player reflection leaves an open observation draft untouched", async ({ page }) => {
  let resolveFeedback;
  const pending = new Promise((resolve) => { resolveFeedback = resolve; });
  const { writes } = await mount(page, { courageCoach: true, readFeedback: () => pending });
  const right = page.locator(".idp-player-reflections");
  await expect(right.getByRole("status")).toHaveText("Loading reflections…");
  await page.getByRole("button", { name: "Add observation" }).click();
  const dialog = page.getByRole("dialog", { name: "Add observation" });
  const note = dialog.locator("textarea[name=note]");
  await dialog.getByRole("combobox", { name: "Change focus" }).selectOption("personal-focus");
  await note.fill("Keep this unsaved note.");
  resolveFeedback([{ id: "r1", createdAt: "2026-12-02T00:19:00Z", message: "New player reflection" }]);
  await expect(right).toContainText("New player reflection");
  await expect(note).toHaveValue("Keep this unsaved note.");
  await expect(note).toBeFocused();
  await expect(dialog.locator("[name=focusId]")).toHaveValue("personal-focus");
  expect(writes).toEqual([]);
});

test("without a focus or current goals, empty goal slots appear only on Goals", async ({ page }) => {
  await page.setViewportSize({ width: 1470, height: 763 });
  const { writes } = await mount(page, { courageCoach: true, rows: [], goals: [] });
  await expectProfileObservations(page);
  await expect(page.locator(".idp-goals-board, [data-idp-goal-slot]")).toHaveCount(0);
  await page.getByRole("button", { name: "Goals", exact: true }).click();
  await expect(page.getByRole("button", { name: /^Add goal/ })).toHaveCount(3);
  await page.getByRole("button", { name: "IDP", exact: true }).click();
  await expect(page.locator(".idp-workflow-board > article")).toHaveCount(2);
  expect(writes).toEqual([]);
});

test("reflections can retry independently and show earlier messages without a main focus", async ({ page }) => {
  let reads = 0;
  const entries = Array.from({ length: 6 }, (_, i) => ({
    id: `r${i}`, message: `<em>Day ${i + 1}</em> ${"x".repeat(120)}`, createdAt: `2026-12-0${i + 1}T14:00:00Z`,
  }));
  const { writes } = await mount(page, { courageCoach: true, rows: [], readFeedback: () => ++reads === 1 ? null : entries });
  const right = page.getByRole("article", { name: "Player reflections" });
  await expect(right.getByRole("status")).toContainText("Could not load reflections.");
  await right.getByRole("button", { name: "Try again" }).click();
  await expect(right.locator(".idp-player-reflection:visible")).toHaveCount(5);
  await expect(right.locator("em")).toHaveCount(0);
  await right.getByText("Show more").click();
  await expect(right.locator("p").last()).toHaveText(entries[0].message);
  await expect(right.locator("p").last()).toBeVisible();
  await expectProfileObservations(page);
  const panel = page.getByRole("article", { name: "Development goals" });
  await expect(panel.locator("[data-idp-goal-slot]")).toHaveCount(1);
  await expect(panel).toContainText("Three controlled receptions");
  const goals = await panel.boundingBox();
  const player = await right.boundingBox();
  expect(goals.y).toBeGreaterThanOrEqual(player.y + player.height);
  expect(goals.width).toBeGreaterThan(player.width);
  expect(await right.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
  expect(reads).toBe(2);
  expect(writes).toEqual([]);
});

test("a Courage coach reads only the selected player’s submitted feedback and can retry", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const first = { id: "4765b949-4f59-4303-9d91-1515353b0107", message: "Saw space <after the first touch>.", createdAt: "2026-12-01T14:30:00Z" };
  const second = { id: "4765b949-4f59-4303-9d91-1515353b0108", message: "Can we practise that again?", createdAt: "2026-12-01T15:30:00Z" };
  const acknowledgements = [];
  const { writes } = await mount(page, { courageCoach: true, feedbackStatus: (request) => {
    expect(new URL(request.url()).searchParams.get("playerId")).toBe("p1");
    if (request.method() === "POST") acknowledgements.push(request.postDataJSON());
    return acknowledgements.length < 2;
  } });
  let reads = 0;
  await page.route("**/api/idp?action=player-feedback&playerId=p1", (route) => {
    expect(route.request().method()).toBe("GET");
    reads += 1;
    if (reads === 1) return route.fulfill({ status: 503, json: { ok: false } });
    return route.fulfill({ json: { ok: true, feedback: reads === 2 ? [first] : [second, first] } });
  });
  const trigger = page.getByRole("button", { name: "Player feedback", exact: true });
  await expect(trigger.locator("svg")).toBeVisible();
  await expect(trigger).toHaveAttribute("data-idp-feedback-unread", "true");
  await expect(trigger).toHaveAttribute("aria-description", "Unread player feedback.");
  expect(await trigger.evaluate((node) => getComputedStyle(node, "::after").backgroundColor)).toBe("rgb(36, 87, 166)");
  expect(reads).toBe(0);
  await trigger.click();
  const dialog = page.getByRole("dialog", { name: "Player feedback" });
  await expect(dialog.getByText("Player One")).toBeVisible();
  await expect(dialog.getByRole("status")).toHaveText("Could not load player feedback.");
  expect(acknowledgements).toEqual([]);
  await dialog.getByRole("button", { name: "Try again" }).click();
  await expect(dialog.getByText(first.message, { exact: true })).toBeVisible();
  await expect(dialog.getByText("1 Dec 2026")).toBeVisible();
  await expect.poll(() => acknowledgements).toEqual([{ seenIds: [first.id], cardVisible: true }]);
  await expect(trigger).toHaveAttribute("data-idp-feedback-unread", "true");
  await dialog.getByRole("button", { name: "Close" }).click();
  await trigger.press("Enter");
  await expect(dialog.getByText(second.message, { exact: true })).toBeVisible();
  await expect(trigger).toHaveAttribute("data-idp-feedback-unread", "false");
  await expect(trigger).not.toHaveAttribute("aria-description");
  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(trigger).toBeFocused();
  expect(reads).toBe(3);
  expect(acknowledgements).toEqual([{ seenIds: [first.id], cardVisible: true }, { seenIds: [second.id, first.id], cardVisible: true }]);
  expect(writes).toEqual([]);
});

test("each Staff receipt follows the visibility of its own card", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 500 });
  const feedback = Array.from({ length: 12 }, (_, index) => ({
    id: `4765b949-4f59-4303-9d91-${String(index).padStart(12, "0")}`,
    message: `Reflection ${index + 1}. ${"I checked over my shoulder before receiving the ball. ".repeat(4)}`,
    createdAt: "2026-12-01T14:30:00Z",
  }));
  const acknowledged = new Set();
  await mount(page, { courageCoach: true, feedbackStatus: (request) => {
    if (request.method() === "POST") {
      const { seenIds, cardVisible } = request.postDataJSON();
      expect(cardVisible).toBe(true);
      seenIds.forEach((id) => acknowledged.add(id));
    }
    return true;
  } });
  await page.route("**/api/idp?action=player-feedback&playerId=p1", (route) =>
    route.fulfill({ json: { ok: true, feedback } }));
  await page.getByRole("button", { name: "Player feedback", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Player feedback" });
  await expect.poll(() => acknowledged.has(feedback[0].id)).toBe(true);
  expect(acknowledged.has(feedback.at(-1).id)).toBe(false);
  await dialog.getByRole("listitem").last().scrollIntoViewIfNeeded();
  await expect.poll(() => acknowledged.has(feedback.at(-1).id)).toBe(true);
});
