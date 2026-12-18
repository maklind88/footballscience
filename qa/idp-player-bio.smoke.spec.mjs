import { test, expect } from "@playwright/test";

const player = { id: "p1", name: "Sam Park", position: "Defender", number: "21", birthDate: "2001-12-20",
  age: 18, primaryRole: "LB", secondaryRoles: ["CB", "RB"], preferredSide: "left", coachNotes: "Unrelated Squad notes" };
const profileId = "6a133574-b346-4616-a756-076e8ec02020";
const response = (notes = "", rowVersion = 0) => ({ ok: true, playerId: "p1", notes, profileId: rowVersion ? profileId : "", rowVersion });
const tab = (page, name) => page.locator(".idp-profile-menu").getByRole("button", { name, exact: true });

async function mount(page, { canEdit = true, getNotes, onSave } = {}) {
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
      saved = response(body.notes, body.rowVersion + 1);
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
  }, { player, canEdit });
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
    await expect(bio.locator("dd")).toHaveText(["Defender", "24", "21", "LB", "CB, RB", "Left"]);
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
