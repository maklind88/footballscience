import { test, expect } from "@playwright/test";

const player = { id: "p1", name: "Sam Park", position: "Defender", number: "21", birthDate: "2001-12-20",
  age: 18, primaryRole: "LB", secondaryRoles: ["CB", "RB"], preferredSide: "left", coachNotes: "Unrelated Squad notes" };
const profileId = "6a133574-b346-4616-a756-076e8ec02020";
const profileIds = { p1: profileId, p2: "6a133574-b346-4616-a756-076e8ec02021" };
const response = (notes = "", rowVersion = 0, playerId = "p1") =>
  ({ ok: true, playerId, notes, profileId: rowVersion ? profileIds[playerId] : "", rowVersion });
const tab = (page, name) => page.locator(".idp-profile-menu").getByRole("button", { name, exact: true });
const visiblePins = (page) => page.locator(".idp-bio-pitch button.idp-bio-pin:visible");
const firstAnswers = {
  identity: "I like playing forward.", strength: "Finding space", feedback: "<em>Show a clip</em>", life: "",
  strongFoot: "Right", playerStep: "Offer a passing option.", coachStep: "Prepare a video.",
};
const firstMeeting = { ...firstAnswers, createdAt: "2026-12-18T19:15:00.000Z", coachName: "Alex" };

function appendFollowUp(profile, followUp) {
  const history = profile.followUps || [];
  const latest = history[0]?.createdAt >= profile.meetings[0].createdAt ? history[0] : profile.meetings[0];
  const entry = { ...followUp, coachName: "Alex", createdAt: new Date(Date.UTC(2026, 11, 19, 12, history.length)).toISOString() };
  for (const person of ["player", "coach"]) {
    const action = followUp[person + "Decision"];
    if (action === "keep") entry[person + "Step"] = latest[person + "Step"];
    if (action === "close") entry[person + "Step"] = "";
  }
  profile.followUps = [entry, ...history];
  profile.nextConversationDate = entry.nextConversationDate;
}

async function mount(page, { canEdit = true, getNotes, onSave, squadPlayer = player, initialProfile = response() } = {}) {
  const reads = [], writes = [];
  const profiles = new Map([["p1", initialProfile], ["p2", response("", 0, "p2")]]);
  await page.route("**/__idp-profile", (route) => route.fulfill({
    contentType: "text/html",
    body: '<!doctype html><html><head><link rel="stylesheet" href="/styles.css"><link rel="stylesheet" href="/src/modules/idp/idp.css"></head><body><main id="idpWorkspace"></main></body></html>',
  }));
  await page.route("**/api/idp**", async (route) => {
    const request = route.request();
    const query = new URL(request.url()).searchParams;
    const playerId = query.get("playerId");
    const action = query.get("action");
    const profile = (id) => ({ playerId: id, playerName: player.name, position: "Old position" });
    const saved = profiles.get(playerId);
    if (request.method() !== "GET") {
      const body = request.postDataJSON();
      writes.push({ action, playerId, body });
      if (onSave) return onSave(route);
      const next = { ...saved, ...response(saved.notes, body.rowVersion + 1, playerId) };
      if (body.positionRating) {
        const { role, rating } = body.positionRating;
        next.positionRatings = { ...saved.positionRatings, [role]: rating };
        if (rating === null) delete next.positionRatings[role];
        if (!Object.keys(next.positionRatings).length) delete next.positionRatings;
      } else if (body.meeting) {
        const entry = { ...body.meeting, createdAt: firstMeeting.createdAt, coachName: firstMeeting.coachName };
        next.meetings = [entry, ...saved.meetings || []];
      } else if (body.followUp) {
        appendFollowUp(next, body.followUp);
      } else if (body.nextConversationDate) {
        next.nextConversationDate = body.nextConversationDate;
      } else {
        next.notes = body.notes;
      }
      profiles.set(playerId, next);
      return route.fulfill({ json: next });
    }
    if (action === "profile-conversation") {
      reads.push(playerId);
      return getNotes ? getNotes(route, reads.length) : route.fulfill({ json: saved });
    }
    if (action === "dashboard") return route.fulfill({ json: { players: [...profiles.keys()].map((id) => ({ profile: profile(id) })) } });
    if (action === "player") return route.fulfill({ json: { profile: profile(playerId) } });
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
    await expect(bio.locator(".idp-bio-facts > header")).toHaveCount(0);
    const pitch = bio.locator(".idp-bio-pitch");
    await expect(pitch).toHaveAttribute("role", "group");
    await expect(visiblePins(page)).toHaveText(["LB", "CB", "RB"]);
    await expect(pitch.locator(".idp-bio-pin.is-primary")).toHaveText("LB");
    await expect(pitch.locator(".idp-bio-pin.is-secondary")).toHaveText(["CB", "RB"]);
    await expect(pitch).toHaveCSS("background-color", "rgb(255, 255, 255)");
    await expect(pitch.locator('image[href="assets/set-pieces/pitch-goal-reference.png"]')).toHaveCount(2);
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

test("a single-position player shows only ST and staff can rate it directly", async ({ page }, info) => {
  await page.setViewportSize({ width: 1180, height: 763 });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const { writes } = await mount(page, { squadPlayer: { ...player, position: "Forward", primaryRole: "ST", secondaryRoles: [] } });
  const pins = visiblePins(page);
  await expect(pins).toHaveText(["ST"]);
  await page.screenshot({ path: info.outputPath("profile-striker.png"), fullPage: true });
  const beforeHover = await pins.boundingBox();
  await pins.hover();
  await expect(pins).toHaveCSS("outline-style", "solid");
  await expect(pins).toHaveCSS("animation-name", "none");
  expect(await pins.evaluate((pin) => pin.getAnimations().some((a) => a.transitionProperty === "transform"))).toBe(false);
  expect(await pins.boundingBox()).toEqual(beforeHover);
  await expect(page.getByRole("button", { name: "Show all positions" })).toHaveCount(0);
  await pins.press("Enter");
  await expect(ratingControls(page).dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(pins).toBeFocused();
  await expect(pins).toHaveText(["ST"]);
  expect(writes).toEqual([]);
});

async function expectAlignedProfileCards(page) {
  const pitchCard = await page.locator(".idp-bio-facts").boundingBox();
  const staffNotes = await page.locator(".idp-bio-private").boundingBox();
  expect(Math.abs(pitchCard.y + pitchCard.height - (staffNotes.y + staffNotes.height))).toBeLessThan(1);
}

test("the profile pitch grows on desktop while keeping the goalkeeper aligned and facts visible", async ({ page }, info) => {
  await page.setViewportSize({ width: 1470, height: 763 });
  await mount(page, { squadPlayer: { ...player, position: "Goalkeeper", primaryRole: "GK", secondaryRoles: [] } });
  const pitch = page.getByRole("group", { name: "Rate positions" });
  const keeper = visiblePins(page);
  await expect(keeper).toHaveText(["GK"]);
  const field = await pitch.boundingBox();
  const pin = await keeper.boundingBox();
  expect(field.width).toBeGreaterThan(335);
  expect(field.height / field.width).toBeCloseTo(410 / 300, 2);
  expect(pin.x + pin.width / 2).toBeCloseTo(field.x + field.width / 2, 0);
  expect((pin.y + pin.height / 2 - field.y) / field.height).toBeCloseTo(.86, 2);
  await expect(page.locator(".idp-bio-attributes")).toBeInViewport({ ratio: 1 });
  await expectAlignedProfileCards(page);
  await page.screenshot({ path: info.outputPath("profile-goalkeeper.png"), fullPage: true });
  await page.setViewportSize({ width: 1470, height: 960 });
  expect((await pitch.boundingBox()).width).toBeGreaterThan(field.width);
  await expectAlignedProfileCards(page);
});

test("staff notes and the pitch stay aligned as notes expand and stack on mobile", async ({ page }) => {
  await page.setViewportSize({ width: 1180, height: 763 });
  await mount(page, { initialProfile: response("Focus on quick distribution.\n".repeat(12), 1) });
  const notes = page.getByText("Show notes");
  await notes.click();
  await expect(page.locator(".idp-bio-notes")).toBeVisible();
  await expectAlignedProfileCards(page);
  await notes.click();
  await expectAlignedProfileCards(page);
  await page.setViewportSize({ width: 390, height: 763 });
  const card = await page.locator(".idp-bio-facts").boundingBox();
  const conversation = await page.locator(".idp-bio-conversation").boundingBox();
  expect(conversation.y).toBeGreaterThan(card.y + card.height);
});

test("the compact profile pitch keeps adjacent roles and both goals separated", async ({ page }, info) => {
  await page.setViewportSize({ width: 390, height: 763 });
  const roles = ["GK", "LB", "CB", "RB", "LWB", "RWB", "6", "8", "10", "LW", "ST", "RW"];
  await mount(page, { squadPlayer: { ...player, primaryRole: "8", secondaryRoles: roles } });
  const pitch = page.locator(".idp-bio-pitch");
  await expect(visiblePins(page)).toHaveCount(roles.length);
  await expect(page.getByRole("button", { name: "Show all positions" })).toHaveCount(0);
  const overlaps = await pitch.locator(".idp-bio-pin, image").evaluateAll((elements) => {
    const boxes = elements.map((el) => el.getBoundingClientRect());
    return boxes.some((a, index) => boxes.slice(index + 1).some((b) =>
      a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top));
  });
  expect(overlaps).toBe(false);
  await pitch.screenshot({ path: info.outputPath("profile-all-roles.png") });
});

function ratingControls(page) {
  const dialog = page.locator("[data-idp-form-dialog]");
  return {
    dialog,
    pin: (role) => page.locator(`.idp-bio-pitch button.idp-bio-pin[data-role="${role}"]`),
    choice: (name) => dialog.getByRole("radio", { name, exact: true }),
    save: dialog.getByRole("button", { name: "Save rating" }),
  };
}

const ratingWrite = (rowVersion, role, rating) => ({
  action: "profile-conversation", playerId: "p1",
  body: { profileId: rowVersion ? profileId : "", rowVersion, positionRating: { role, rating } },
});

for (const width of [1180, 390]) {
  test(`Coaches can rate assigned and previously rated positions at ${width}px`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 763 });
    const { writes } = await mount(page, { initialProfile: { ...response("", 1), positionRatings: { "10": 2 } } });
    const { dialog, pin, choice, save } = ratingControls(page);
    await pin("LB").press("Enter");
    await expect(dialog.getByRole("heading")).toHaveText("Left back (LB)");
    await expect(dialog.getByRole("radio")).toHaveCount(5);
    await expect(save).toBeDisabled();
    await choice("Natural").press("Space");
    await expect(choice("Natural")).toBeChecked();
    expect(writes).toEqual([]);
    expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    await dialog.screenshot({ path: info.outputPath(`position-dialog-${width}.png`) });
    await save.press("Enter");
    await expect(pin("LB")).toHaveAttribute("data-rating", "5");
    await expect(pin("LB")).toBeFocused();
    await expect(page.getByRole("button", { name: "Show all positions" })).toHaveCount(0);
    await expect(pin("10")).toHaveAttribute("data-rating", "2");
    await pin("10").click();
    await expect(dialog.getByRole("heading")).toHaveText("Attacking midfielder (10)");
    await choice("Competent").check();
    await save.click();
    await expect(pin("10")).toHaveAttribute("data-rating", "3");
    await tab(page, "IDP").click();
    await tab(page, "Player Profile").click();
    await expect(visiblePins(page)).toHaveText(["10", "LB", "CB", "RB"]);
    await expect(pin("LB")).toHaveAccessibleName(/Primary position.*Natural/);
    await expect(pin("10")).not.toHaveCSS("background-color", await pin("LB").evaluate((el) => getComputedStyle(el).backgroundColor));
    await expect(page.locator(".idp-bio-role-key dd")).toHaveText(["LB", "CB, RB"]);
    await expect(page.locator(".idp-pitch-ratings dd")).toHaveText(["LB", "10"]);
    expect(writes).toEqual([ratingWrite(1, "LB", 5), ratingWrite(2, "10", 3)]);
    await page.screenshot({ path: info.outputPath(`profile-ratings-${width}.png`), fullPage: true });
  });
}

test("Removing a previously rated extra position returns focus to a remaining marker", async ({ page }) => {
  await mount(page, { initialProfile: { ...response("", 1), positionRatings: { "10": 3 } } });
  const { pin, choice, save } = ratingControls(page);
  await pin("10").press("Enter");
  await choice("Remove rating").check();
  await save.press("Enter");
  await expect(visiblePins(page)).toHaveText(["LB", "CB", "RB"]);
  await expect(pin("LB")).toBeFocused();
});

test("Position edits, cancellation and removal stay scoped to one player and one role", async ({ page }) => {
  const initialProfile = { ...response("Private note", 2), positionRatings: { LB: 5, CB: 3 },
    meetings: [firstMeeting] };
  const { reads, writes } = await mount(page, { initialProfile });
  const { dialog, pin, choice, save } = ratingControls(page);
  const switchPlayer = async (id) => {
    await page.locator("[data-idp-back-overview]").click();
    await page.locator(`[data-idp-player="${id}"]`).click();
    await tab(page, "Player Profile").click();
    await expect(visiblePins(page)).toHaveText(["LB", "CB", "RB"]);
  };
  await pin("LB").click();
  await expect(choice("Natural")).toBeChecked();
  await expect(save).toBeDisabled();
  await choice("Accomplished").check();
  await save.click();
  await expect(pin("LB")).toHaveAttribute("data-rating", "4");
  await switchPlayer("p2");
  await expect(page.locator(".idp-bio-pin[data-rating], .idp-pitch-ratings, .idp-bio-notes")).toHaveCount(0);
  await switchPlayer("p1");
  await expect(pin("LB")).toHaveAttribute("data-rating", "4");
  await pin("LB").click();
  await choice("Unfamiliar").check();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(pin("LB")).toBeFocused();
  await pin("LB").click();
  await expect(choice("Accomplished")).toBeChecked();
  await choice("Remove rating").check();
  await save.click();
  await expect(pin("LB")).toHaveAccessibleName(/Primary position.*Not rated/);
  await expect(pin("CB")).toHaveAttribute("data-rating", "3");
  await expect(page.locator(".idp-pitch-ratings dd")).toHaveText(["CB"]);
  await expect(page.locator(".idp-bio-notes")).toHaveText(initialProfile.notes);
  await expect(page.locator(".idp-bio-agreements > .idp-meeting-pair")).toContainText(initialProfile.meetings[0].playerStep);
  expect(reads).toEqual(["p1", "p2", "p1"]);
  expect(writes).toEqual([ratingWrite(2, "LB", 4), ratingWrite(3, "LB", null)]);
});

test("A conflicting rating reloads the other coach's assessment on close", async ({ page }) => {
  const { reads, writes } = await mount(page, {
    getNotes: (route, count) => route.fulfill({ json: { ...response("", count), positionRatings: { GK: count === 1 ? 1 : 4 } } }),
    onSave: (route) => route.fulfill({ status: 409, json: {} }),
  });
  const { dialog, pin, choice, save } = ratingControls(page);
  await pin("GK").click();
  await expect(choice("Unfamiliar")).toBeChecked();
  await choice("Developing").check();
  await save.click();
  await expect(dialog.getByRole("alert")).toContainText("profile changed");
  await expect(choice("Developing")).toBeChecked();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(pin("GK")).toHaveAttribute("data-rating", "4");
  expect(reads).toEqual(["p1", "p1"]);
  expect(writes).toEqual([ratingWrite(1, "GK", 2)]);
});

for (const width of [1180, 390]) {
  test(`Coach and player review steps together without revealing staff notes at ${width}px`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 763 });
    const { writes } = await mount(page, { initialProfile: { ...response("", 1), positionRatings: { "6": 2 } } });
    const button = (name) => page.getByRole("button", { name, exact: true });
    const dialog = page.getByRole("dialog", { name: "Start conversation" });
    await button("Add notes").click();
    await page.getByRole("textbox", { name: "Conversation summary" }).fill("Confidential");
    await button("Save notes").click();
    await page.getByText("Show notes").click();
    await button("Start conversation").click();
    await expect(dialog).toBeVisible();
    await expect(page.locator("#idpWorkspace")).not.toContainText("Confidential");
    await expect(page.locator(".idp-bio-pin[data-rating], .idp-pitch-ratings")).toHaveCount(0);
    await expect(dialog.getByText(/Nothing is sent/)).toBeVisible();
    await button("Review together").click();
    await expect(dialog.locator('[name="playerStep"]')).toBeFocused();
    const meeting = firstAnswers;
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
    expect(writes[1]).toEqual({ action: "profile-conversation", playerId: "p1", body: { profileId, rowVersion: 2, meeting } });
    await expect(button("Start follow-up")).toBeFocused();
    await expect(button("Start conversation")).toHaveCount(0);
    await tab(page, "IDP").click();
    await tab(page, "Player Profile").click();
    await expect(page.locator(".idp-bio-voice")).toContainText("In Sam’s words");
    await expect(ratingControls(page).pin("6")).toHaveAttribute("data-rating", "2");
    await expect(page.locator(".idp-bio-notes")).toHaveText("Confidential");
    await expect(page.locator(".idp-bio-notes")).toBeHidden();
    await expect(page.locator(".idp-bio-attributes dd")).toHaveText(["24", "21", "Left", "Right"]);
    await page.screenshot({ path: info.outputPath(`profile-saved-${width}.png`), fullPage: true });
    await page.getByText("Conversation history (1)").click();
    await page.getByText("18 Dec 2026, 14:15 · Alex").click();
    await expect(page.locator(".idp-bio-history .idp-meeting-pair")).toContainText(meeting.playerStep);
    await button("Update profile").click();
    const update = page.getByRole("dialog", { name: "Update profile" });
    await expect(update.locator('[name="identity"]')).toHaveValue(meeting.identity);
    await expect(update.locator('[name="playerStep"]')).toHaveValue("");
    await update.locator('[name="playerStep"]').fill("Discard me");
    await button("Cancel").click();
    await button("Discard").click();
    await expect(update).toHaveCount(0);
    expect(writes).toHaveLength(2);
  });
}

const priorConversation = {
  ...response("Confidential staff note", 3), meetings: [firstMeeting], positionRatings: { LB: 4 },
};

for (const width of [1180, 390]) {
  test(`Follow-ups preserve player identity, history and staff privacy at ${width}px`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 763 });
    const { writes } = await mount(page, { initialProfile: priorConversation });
    const button = (name) => page.getByRole("button", { name, exact: true });
    const bio = page.locator(".idp-player-bio");
    const agreements = bio.locator(".idp-bio-agreements");
    const current = agreements.locator(":scope > .idp-meeting-pair");
    const voice = bio.locator(".idp-bio-voice");
    const history = bio.locator(".idp-bio-history");
    const dialog = page.getByRole("dialog", { name: "Follow-up with Sam" });
    const field = (name) => dialog.locator(`[name="${name}"]`);
    await button("Change next conversation date").click();
    const schedule = page.getByRole("dialog", { name: "Next conversation" });
    const date = schedule.locator('[name="nextConversationDate"]');
    await expect(date).toHaveValue("2027-01-01");
    await date.fill("2026-12-18");
    await button("Save date").click();
    expect(writes).toHaveLength(0);
    await date.fill("2027-01-05");
    await button("Save date").click();
    await expect(schedule).toHaveCount(0);
    expect(writes).toEqual([{ action: "profile-conversation", playerId: "p1",
      body: { profileId, rowVersion: 3, nextConversationDate: "2027-01-05" } }]);
    await expect(agreements).toContainText("5 Jan 2027");
    await expect(bio.getByText("Conversation history (1)")).toBeVisible();
    await bio.getByText("Show notes").click();
    await button("Start follow-up").press("Enter");
    await expect(dialog).toBeVisible();
    await expect(page.locator("#idpWorkspace")).not.toContainText(priorConversation.notes);
    await expect(page.locator(".idp-bio-pin[data-rating], .idp-pitch-ratings")).toHaveCount(0);
    await expect(dialog).toContainText(firstMeeting.playerStep);
    await expect(dialog).toContainText(firstMeeting.coachStep);
    await expect(field("reflection")).toHaveValue("");
    await expect(field("updateFeedback")).not.toBeChecked();
    await expect(dialog.getByText(/Nothing is sent to FS Player/)).toBeVisible();
    await button("Next").click();
    await expect(field("reflection")).toBeVisible();
    const reflection = "I called for the pass <em>twice</em>.";
    const support = "Recognise the run even without the pass.";
    const coachStep = "Point out the run during video review.";
    await field("reflection").fill(reflection);
    await field("updateFeedback").check();
    await button("Next").click();
    await expect(field("support")).toBeFocused();
    await field("support").fill(support);
    await dialog.screenshot({ path: info.outputPath(`follow-up-reflect-${width}.png`) });
    await button("Next").click();
    await expect(field("nextConversationDate")).toHaveValue("2027-01-16");
    await dialog.locator('[name="coachDecision"][value="adjust"]').check();
    expect(await dialog.locator(".idp-follow-up-options span").evaluateAll((labels) => labels.every((label) => {
      const range = document.createRange();
      range.selectNodeContents(label);
      return range.getClientRects().length === 1 && label.scrollWidth <= label.clientWidth;
    }))).toBe(true);
    await field("coachStep").fill(coachStep);
    await button("Back").click();
    await expect(field("reflection")).toHaveValue(reflection);
    await expect(field("support")).toHaveValue(support);
    await button("Next").click();
    await expect(field("coachStep")).toHaveValue(coachStep);
    await page.keyboard.press("Escape");
    await button("Keep editing").click();
    expect(writes).toHaveLength(1);
    expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    await dialog.screenshot({ path: info.outputPath(`follow-up-agree-${width}.png`) });
    await button("Save follow-up").click();
    await expect(button("Start follow-up")).toBeFocused();
    expect(writes[1]).toEqual({ action: "profile-conversation", playerId: "p1", body: { profileId, rowVersion: 4,
      followUp: { reflection, support, updateFeedback: true, playerDecision: "keep", coachDecision: "adjust",
        coachStep, nextConversationDate: "2027-01-16" } } });
    await tab(page, "IDP").click();
    await expect(page.locator("#idpWorkspace")).not.toContainText(support);
    await tab(page, "Player Profile").click();
    await expect(voice).toContainText(firstMeeting.identity);
    await expect(voice).toContainText(support);
    await expect(current).toContainText(firstMeeting.playerStep);
    await expect(current).toContainText(coachStep);
    await expect(agreements).toContainText("16 Jan 2027");
    await expect(ratingControls(page).pin("LB")).toHaveAttribute("data-rating", "4");
    await expect(bio.locator(".idp-bio-attributes dd")).toHaveText(["24", "21", "Left", "Right"]);
    await expect(bio.locator(".idp-bio-notes")).toHaveText(priorConversation.notes);
    await expect(bio.locator(".idp-bio-notes")).toBeHidden();
    if (width > 760) await expectAlignedProfileCards(page);
    expect(await bio.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    await page.screenshot({ path: info.outputPath(`follow-up-saved-${width}.png`), fullPage: true });
    await bio.getByText("Conversation history (2)").click();
    await expect(history).toContainText(firstMeeting.feedback);
    await expect(history).toContainText(firstMeeting.coachStep);
    await expect(history).toContainText(reflection);
    await expect(history).not.toContainText(priorConversation.notes);
    await expect(history.locator("em")).toHaveCount(0);
    await button("Start follow-up").click();
    await expect(dialog).toContainText(reflection);
    await expect(dialog).toContainText(coachStep);
    await expect(field("reflection")).toHaveValue("");
    await field("reflection").fill("Ready to move on.");
    await field("support").fill("Just for this conversation.");
    await button("Next").click();
    await dialog.locator('[name="playerDecision"][value="close"]').check();
    await button("Save follow-up").click();
    await expect(dialog).toHaveCount(0);
    expect(writes[2].body.followUp).toEqual({ reflection: "Ready to move on.", support: "Just for this conversation.",
      updateFeedback: false, playerDecision: "close", coachDecision: "keep", nextConversationDate: "2027-01-16" });
    await expect(voice).toContainText(support);
    await expect(voice).not.toContainText("Just for this conversation.");
    await expect(current).not.toContainText(firstMeeting.playerStep);
    await expect(current).toContainText(coachStep);
    await expect(bio.getByText("Conversation history (3)")).toBeVisible();
    expect(writes).toHaveLength(3);
  });
}

test("follow-up conflict preserves the draft and reloads the latest schedule after discard", async ({ page }) => {
  const { reads, writes } = await mount(page, {
    getNotes: (route, count) => route.fulfill({ json: count === 1 ? priorConversation
      : { ...priorConversation, rowVersion: 4, nextConversationDate: "2027-01-08" } }),
    onSave: (route) => route.fulfill({ status: 409, json: {} }),
  });
  const button = (name) => page.getByRole("button", { name, exact: true });
  const dialog = page.getByRole("dialog", { name: "Follow-up with Sam" });
  await button("Start follow-up").click();
  const reflection = dialog.locator('[name="reflection"]');
  await reflection.fill("Keep this draft");
  await button("Next").click();
  await button("Save follow-up").click();
  await expect(dialog.getByRole("alert")).toContainText("profile changed");
  await button("Back").click();
  await expect(reflection).toHaveValue("Keep this draft");
  await button("Cancel").click();
  await button("Discard").click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator(".idp-bio-agreements")).toContainText("8 Jan 2027");
  expect(reads).toEqual(["p1", "p1"]);
  expect(writes).toHaveLength(1);
});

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
  await page.locator('.idp-bio-pitch [data-role="LB"]').click();
  await expect(page.locator("[data-idp-form-dialog]")).toHaveCount(0);
  expect({ reads, writes }).toEqual({ reads: [], writes: [] });
});

test("failed reads can be retried and conflicts preserve drafts without overwriting another coach", async ({ page }) => {
  const { writes } = await mount(page, {
    getNotes: (route, count) => count === 1 ? route.fulfill({ status: 503, json: {} })
      : route.fulfill({ json: count === 2 ? response("First note", 1) : response("Newer note", 2) }),
    onSave: (route) => route.fulfill({ status: 409, json: {} }),
  });
  const retry = page.getByRole("button", { name: "Try again" });
  await expect(retry).toBeVisible();
  await expect(page.locator(".idp-bio-pitch button")).toHaveCount(0);
  await retry.click();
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
