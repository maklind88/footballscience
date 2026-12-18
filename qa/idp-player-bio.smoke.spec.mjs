import { test, expect } from "@playwright/test";

const player = { id: "p1", name: "Sam Park", position: "Defender", number: "21", birthDate: "2001-12-20",
  age: 18, primaryRole: "LB", secondaryRoles: ["CB", "RB"], preferredSide: "left", coachNotes: "Unrelated Squad notes" };
const profileId = "6a133574-b346-4616-a756-076e8ec02020";
const response = (notes = "", rowVersion = 0) => ({ ok: true, playerId: "p1", notes, profileId: rowVersion ? profileId : "", rowVersion });
const tab = (page, name) => page.locator(".idp-profile-menu").getByRole("button", { name, exact: true });

async function mount(page, { canEdit = true, getNotes, onSave, squadPlayer = player } = {}) {
  const reads = [], writes = [];
  let saved = response();
  await page.route("**/__idp-profile", (route) => route.fulfill({
    contentType: "text/html",
    body: '<!doctype html><html><head><link rel="stylesheet" href="/styles.css"><link rel="stylesheet" href="/src/modules/idp/idp.css"></head><body><main id="idpWorkspace"></main></body></html>',
  }));
  await page.route("**/api/idp**", async (route) => {
    const request = route.request();
    const query = new URL(request.url()).searchParams;
    const playerId = query.get("playerId");
    const action = query.get("action");
    const profile = { playerId: "p1", playerName: player.name, position: "Old position" };
    if (request.method() !== "GET") {
      const body = request.postDataJSON();
      writes.push({ action, playerId, body });
      if (onSave) return onSave(route);
      if (body.meeting) {
        const entry = { ...body.meeting, createdAt: "2026-12-18T19:15:00.000Z", coachName: "Alex" };
        saved = { ...response(saved.notes, body.rowVersion + 1), meetings: [entry, ...saved.meetings || []] };
      } else {
        saved = { ...saved, ...response(body.notes, body.rowVersion + 1) };
      }
      return route.fulfill({ json: saved });
    }
    if (action === "profile-conversation") {
      reads.push(playerId);
      return getNotes ? getNotes(route, reads.length) : route.fulfill({ json: saved });
    }
    if (action === "dashboard") return route.fulfill({ json: { players: [{ profile }] } });
    if (action === "player") return route.fulfill({ json: { profile } });
    return route.fulfill({ json: { feedback: [], hasUnread: false, sharing: { items: [] } } });
  });
  await page.goto("/__idp-profile");
  await page.clock.setFixedTime(new Date("2026-12-19T12:00:00Z"));
  await page.evaluate(async ({ player, canEdit }) => {
    const module = await import("/src/modules/idp/index.mjs");
    const root = document.getElementById("idpWorkspace");
    root.addEventListener("click", module.handleClick);
    root.addEventListener("submit", module.handleSubmit);
    const namesake = { ...player, id: "p2", number: "42", birthDate: "1985-01-01" };
    module.render({ ui: { idpWorkspace: root }, win: window, canEdit: () => canEdit,
      teamName: "North Carolina Courage", currentUser: { id: "coach", role: "coach", status: "active" },
      getPlayerProfilesState: () => ({ players: [namesake, player] }) });
  }, { player: squadPlayer, canEdit });
  await page.locator('[data-idp-player="p1"]').click();
  await expect(tab(page, "IDP")).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".idp-focus-overview")).toBeVisible();
  expect(reads).toEqual([]);
  await tab(page, "Player Profile").press("Enter");
  await expect(tab(page, "Player Profile")).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".idp-player-bio")).toHaveCSS("display", "grid");
  await expect(page.locator(".idp-workflow-board, .idp-focus-overview")).toHaveCount(0);
  return { reads, writes };
}

for (const width of [1180, 390]) {
  test(`Player Profile shows Squad facts and saves a staff conversation without an active focus at ${width}px`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 763 });
    const { reads, writes } = await mount(page);
    const bio = page.locator(".idp-player-bio");
    await expect(page.locator(".idp-profile-header-meta > span").first()).toHaveText("Defender / LB");
    await expect(page.locator(".idp-profile-menu button")).toHaveText(["Player Profile", "IDP", "Goals", "Clip Bank", "Player Board", "History"]);
    await expect(bio.locator(".idp-bio-facts dd")).toHaveText(["LB", "CB, RB", "24", "21", "Left", "—"]);
    await expect(bio.locator(".idp-bio-pin:not(.is-secondary)")).toHaveText("LB");
    await expect(bio.locator(".idp-bio-pin.is-secondary")).toHaveText(["CB", "RB"]);
    await expect(bio.locator(".idp-bio-facts > header")).toHaveCount(0);
    const pitch = bio.getByRole("img", { name: "Primary position LB. Also plays CB, RB" });
    await expect(pitch).toHaveCSS("background-color", "rgb(255, 255, 255)");
    await expect(pitch.locator('image[href="assets/set-pieces/pitch-goal-reference.png"]')).toHaveCount(2);
    const legend = await bio.locator(".idp-bio-role-key dt").evaluateAll((labels) =>
      labels.map((label) => getComputedStyle(label, "::before").backgroundColor));
    expect(legend[0]).not.toBe(legend[1]);
    await expect(pitch.locator('[data-role="LB"]')).toHaveCSS("background-color", legend[0]);
    await expect(pitch.locator('[data-role="CB"]')).toHaveCSS("background-color", legend[1]);
    await expect(bio).not.toContainText("Unrelated Squad notes");
    await expect(bio.getByText("Getting to know Sam")).toBeVisible();
    await expect(bio.getByRole("button", { name: "Add notes" })).toBeVisible();
    expect(await bio.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    await page.screenshot({ path: info.outputPath(`profile-bio-${width}.png`), fullPage: true });
    await bio.getByRole("button", { name: "Add notes" }).click();
    const dialog = page.getByRole("dialog", { name: "Conversation notes" });
    const field = dialog.getByRole("textbox", { name: "Conversation summary" });
    await expect(field).toBeFocused();
    await expect(field).toHaveAttribute("maxlength", "1200");
    await dialog.getByText("Conversation starters").click();
    await expect(dialog.getByText("How do you like to receive feedback?")).toBeVisible();
    const notes = "Short feedback after training.\n<em>One cue at a time.</em>";
    await field.fill(notes);
    await dialog.screenshot({ path: info.outputPath(`profile-dialog-${width}.png`) });
    await dialog.getByRole("button", { name: "Save notes" }).click();
    await expect(dialog).toHaveCount(0);
    const summary = bio.locator(".idp-bio-notes");
    await expect(summary).toHaveText(notes);
    await expect(summary.locator("em")).toHaveCount(0);
    await expect(bio.getByRole("button", { name: "Edit notes" })).toBeFocused();
    await expect(summary).toBeHidden();
    await bio.getByText("Show notes").click();
    await expect(summary).toBeVisible();
    await tab(page, "IDP").click();
    await expect(page.locator(".idp-focus-overview")).toBeVisible();
    await expect(page.locator("#idpWorkspace")).not.toContainText("One cue");
    await tab(page, "Player Profile").click();
    await expect(summary).toHaveText(notes);
    await bio.getByRole("button", { name: "Edit notes" }).click();
    await expect(field).toHaveValue(notes);
    await field.fill("Do not save this draft.");
    await field.press("Escape");
    await expect(summary).toHaveText(notes);
    expect(reads).toEqual(["p1", "p1"]);
    expect(writes).toEqual([{ action: "profile-conversation", playerId: "p1", body: { profileId: "", rowVersion: 0, notes } }]);
  });
}

test("the compact profile pitch keeps adjacent roles and both goals separated", async ({ page }, info) => {
  await page.setViewportSize({ width: 390, height: 763 });
  const roles = ["GK", "LB", "CB", "RB", "LWB", "RWB", "6", "8", "10", "LW", "ST", "RW"];
  await mount(page, { squadPlayer: { ...player, primaryRole: "8", secondaryRoles: roles } });
  const pitch = page.locator(".idp-bio-pitch");
  await expect(pitch.locator(".idp-bio-pin")).toHaveCount(roles.length);
  const overlaps = await pitch.locator(".idp-bio-pin, image").evaluateAll((elements) => {
    const boxes = elements.map((el) => el.getBoundingClientRect());
    return boxes.some((a, index) => boxes.slice(index + 1).some((b) =>
      a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top));
  });
  expect(overlaps).toBe(false);
  await pitch.screenshot({ path: info.outputPath("profile-all-roles.png") });
});

for (const width of [1180, 390]) {
  test(`Coach and player review steps together without revealing staff notes at ${width}px`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 763 });
    const { writes } = await mount(page);
    const button = (name) => page.getByRole("button", { name, exact: true });
    const dialog = page.getByRole("dialog", { name: "Start conversation" });
    await button("Add notes").click();
    await page.getByRole("textbox", { name: "Conversation summary" }).fill("Confidential");
    await button("Save notes").click();
    await page.getByText("Show notes").click();
    await button("Start conversation").click();
    await expect(dialog).toBeVisible();
    await expect(page.locator("#idpWorkspace")).not.toContainText("Confidential");
    await expect(dialog.getByText(/Nothing is sent/)).toBeVisible();
    await button("Review together").click();
    await expect(dialog.locator('[name="playerStep"]')).toBeFocused();
    const meeting = { identity: "I like playing forward.", strength: "Finding space", feedback: "<em>Show a clip</em>",
      life: "", strongFoot: "Right", playerStep: "Offer a passing option.", coachStep: "Prepare a video." };
    await dialog.locator('[name="identity"]').fill(meeting.identity);
    await button("Next question").click();
    await dialog.locator('[name="strength"]').fill(meeting.strength);
    await button("Next question").click();
    await dialog.locator('[name="feedback"]').fill(meeting.feedback);
    await button("Previous question").click();
    await expect(dialog.locator('[name="strength"]')).toHaveValue(meeting.strength);
    await dialog.getByLabel("Strong foot").selectOption(meeting.strongFoot);
    await dialog.locator('[name="playerStep"]').fill(meeting.playerStep);
    await dialog.locator('[name="coachStep"]').fill("Draft");
    await page.keyboard.press("Escape");
    await button("Keep editing").click();
    await dialog.screenshot({ path: info.outputPath(`conversation-${width}.png`) });
    await button("Review together").click();
    await expect(dialog.locator("[data-meeting-summary]")).toContainText(meeting.feedback);
    await expect(dialog.locator("em")).toHaveCount(0);
    expect(writes.length).toBe(1);
    await button("Edit").click();
    await dialog.locator('[name="coachStep"]').fill(meeting.coachStep);
    await button("Review together").click();
    await expect(dialog.locator("[data-meeting-summary]")).toContainText(meeting.coachStep);
    expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    await dialog.screenshot({ path: info.outputPath(`review-${width}.png`) });
    await button("Save conversation").click();
    await expect(dialog).toHaveCount(0);
    expect(writes[1]).toEqual({ action: "profile-conversation", playerId: "p1", body: { profileId, rowVersion: 1, meeting } });
    await expect(button("Start conversation")).toBeFocused();
    await tab(page, "IDP").click();
    await tab(page, "Player Profile").click();
    await expect(page.locator(".idp-bio-voice")).toContainText("In Sam’s words");
    await expect(page.locator(".idp-bio-notes")).toHaveText("Confidential");
    await expect(page.locator(".idp-bio-notes")).toBeHidden();
    await expect(page.locator(".idp-bio-attributes dd")).toHaveText(["24", "21", "Left", "Right"]);
    await page.screenshot({ path: info.outputPath(`profile-saved-${width}.png`), fullPage: true });
    await page.getByText("Conversation history (1)").click();
    await page.getByText("18 Dec 2026, 14:15 · Alex").click();
    await expect(page.locator(".idp-bio-history .idp-meeting-pair")).toContainText(meeting.playerStep);
    await button("Start conversation").click();
    await expect(dialog.locator('[name="identity"]')).toHaveValue(meeting.identity);
    await expect(dialog.locator('[name="playerStep"]')).toHaveValue("");
    await dialog.locator('[name="playerStep"]').fill("Discard me");
    await button("Cancel").click();
    await button("Discard").click();
    await expect(dialog).toHaveCount(0);
    expect(writes).toHaveLength(2);
  });
}

test("a concurrent conversation keeps both next steps available and reloads history on discard", async ({ page }) => {
  const entry = { playerStep: "Get wide", coachStep: "Find examples", createdAt: "2026-12-18T20:00:00.000Z", coachName: "Coach" };
  const { writes } = await mount(page, {
    getNotes: (route, count) => route.fulfill({ json: count === 1 ? response() : { ...response("", 1), meetings: [entry] } }),
    onSave: (route) => route.fulfill({ status: 409, json: {} }),
  });
  const button = (name) => page.getByRole("button", { name, exact: true });
  await button("Start conversation").click();
  const playerStep = page.locator('[name="playerStep"]');
  const coachStep = page.locator('[name="coachStep"]');
  await playerStep.fill("First draft");
  await coachStep.fill("Second draft");
  await button("Review together").click();
  await button("Save conversation").click();
  await expect(page.getByRole("alert")).toContainText("profile changed");
  await button("Edit").click();
  await expect(playerStep).toHaveValue("First draft");
  await expect(coachStep).toHaveValue("Second draft");
  await button("Cancel").click();
  await button("Discard").click();
  await expect(page.locator(".idp-bio-agreements > .idp-meeting-pair")).toContainText(entry.playerStep);
  expect(writes).toHaveLength(1);
});

test("read-only access shows the conversation guide without requesting notes", async ({ page }) => {
  const { reads, writes } = await mount(page, { canEdit: false });
  await expect(page.getByText("Conversation starters")).toBeVisible();
  await expect(page.locator(".idp-player-bio button")).toHaveCount(0);
  expect({ reads, writes }).toEqual({ reads: [], writes: [] });
});

test("failed reads can be retried and conflicts preserve drafts without overwriting another coach", async ({ page }) => {
  const { writes } = await mount(page, {
    getNotes: (route, count) => count === 1 ? route.fulfill({ status: 503, json: {} })
      : route.fulfill({ json: count === 2 ? response("First note", 1) : response("Newer note", 2) }),
    onSave: (route) => route.fulfill({ status: 409, json: {} }),
  });
  await page.getByRole("button", { name: "Try again" }).click();
  await page.getByRole("button", { name: "Edit notes" }).click();
  const input = page.getByRole("textbox", { name: "Conversation summary" });
  await expect(input).toHaveValue("First note");
  await input.fill("Keep my draft");
  await page.getByRole("button", { name: "Save notes" }).click();
  await expect(page.getByRole("alert")).toContainText("profile changed");
  await expect(input).toHaveValue("Keep my draft");
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(page.locator(".idp-bio-notes")).toHaveText("Newer note");
  expect(writes).toEqual([{ action: "profile-conversation", playerId: "p1", body: { profileId, rowVersion: 1, notes: "Keep my draft" } }]);
});
