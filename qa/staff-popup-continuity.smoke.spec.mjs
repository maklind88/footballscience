import { expect, test } from "@playwright/test";
import { openDialogWorkspace } from "./helpers/staff-dialog-fixture.mjs";

test.use({ serviceWorkers: "block" });

async function inside(dialog) {
  await expect.poll(() => dialog.evaluate(el => el.contains(document.activeElement))).toBe(true);
}

async function boundaries(page, dialog) {
  await expect(dialog).toBeVisible();
  await inside(dialog);
  await page.keyboard.press("Tab");
  await inside(dialog);
  // Exercise both edges of the real dialog, including single-button dialogs.
  const ends = await dialog.evaluate(el => {
    const stops = [...el.querySelectorAll("button,input,textarea,select,summary,a[href],[tabindex],[contenteditable=true]")]
      .filter(node => node.tabIndex >= 0 && !node.matches(":disabled") && node.getClientRects().length &&
        !node.closest("[inert],[hidden],[aria-hidden=true]") && getComputedStyle(node).visibility === "visible");
    stops[0]?.focus();
    return stops.length;
  });
  expect(ends).toBeGreaterThan(0);
  await page.keyboard.press("Shift+Tab");
  await inside(dialog);
  await page.keyboard.press("Tab");
  await inside(dialog);
}

async function duringRead(page, input, read) {
  await input.fill("local draft");
  await input.evaluate(el => el.setSelectionRange(2, 7, "backward"));
  await read();
  await page.evaluate(() => window.dispatchEvent(new Event("resize")));
  // Include Schedule's 120 ms resize debounce and the next render.
  await page.waitForTimeout(250);
  await expect(input).toBeFocused();
  await expect(input).toHaveValue("local draft");
  expect(await input.evaluate(el => [el.selectionStart, el.selectionEnd, el.selectionDirection])).toEqual([2, 7, "backward"]);
  await page.keyboard.insertText("X");
  await expect(input).toHaveValue("loXraft");
}

const routes = [
  ["Edit user", "admin", ".admin-edit-user-button", ".admin-edit-user-modal", "[data-admin-close-user-editor]", '[name="firstName"]'],
  ["Visual preview", "session-planner", "[data-session-preview-visual]", ".session-visual-modal", "[data-session-close-visual-preview]"],
  ["Tactical board", "session-planner", "[data-session-open-tacticalboard]", ".session-tacticalboard-modal", "[data-session-close-tacticalboard]"],
  ["Day from Sessions", "session-planner", "[data-session-periodization-date]", "[data-session-periodization-overlay]", "[data-periodization-close]"],
  ["Set Pieces library", "set-pieces-room", "[data-set-piece-action=toggle-library]", "#setPieceLibraryPanel", ".spr-library-close", "[data-set-piece-search]"],
  ["Birthdays", "home", "[data-dashboard-open-birthday-calendar]", "[data-dashboard-birthday-modal]", "button[data-dashboard-modal-close]"],
  ["Notifications", "home", "#homeNotifications", "dialog.coach-tools-dialog", "[data-close]"],
  ["Presentation", "home", "[data-dashboard-open-presentation]", "#presentationModeRoot", "[data-presentation-close]"],
];

for (const [label, workspace, trigger, surface, dismiss, field] of routes) {
  test(label + " keeps focus and returns to its opener", async ({ page, baseURL }) => {
    const read = await openDialogWorkspace(page, baseURL, workspace, { roster: true });
    const button = page.locator(trigger + ":visible").first();
    await button.click();
    const dialog = page.locator(surface);
    await boundaries(page, dialog);
    if (field) await duringRead(page, dialog.locator(field).first(), read);
    await dialog.locator(dismiss).first().click();
    await expect(dialog).toBeHidden();
    await expect(button).toBeFocused();
  });
}

test("Periodization returns to the same day across a month boundary", async ({ page, baseURL }) => {
  await openDialogWorkspace(page, baseURL, "periodization");
  const first = page.locator("[data-periodization-date]:visible").first();
  const date = await first.getAttribute("data-periodization-date");
  await first.press("Enter");
  const dialog = page.locator("[data-periodization-overlay]");
  await boundaries(page, dialog);
  await dialog.locator("[data-periodization-close]").click();
  await expect(page.locator('[data-periodization-date="' + date + '"]:visible').first()).toBeFocused();
});

test("Player Board handles Assistant and availability profile as nested dialogs", async ({ page, baseURL }) => {
  await openDialogWorkspace(page, baseURL, "session-planner", { roster: true });
  const launch = page.locator("[data-session-open-player-board]:visible").first();
  await launch.click();
  const board = page.locator(".session-player-board-modal");
  await boundaries(page, board);
  const assistant = board.locator("[data-session-selection-assistant-open]");
  await assistant.click();
  const chooser = page.locator(".session-selection-assistant-dialog");
  await boundaries(page, chooser);
  await chooser.locator("[data-session-squad-bridge-player]").first().click();
  const profile = page.locator(".session-player-board-profile-dialog");
  await boundaries(page, profile);
  await profile.locator("[data-session-close-player-board-profile]").click();
  await expect(assistant).toBeFocused();
  await board.locator("[data-session-close-player-board]").click();
  await expect(launch).toBeFocused();
});

test("Schedule keeps the draft and returns focus despite a delayed resize", async ({ page, baseURL }) => {
  const read = await openDialogWorkspace(page, baseURL, "schedule");
  const button = page.locator(".schedule-planner-date:visible").first();
  const date = await button.getAttribute("data-schedule-date");
  const day = page.locator('.schedule-planner-date[data-schedule-date="' + date + '"]').first();
  await day.press("Shift+F10");
  await expect(page.locator(".schedule-planner-context-menu")).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event("resize")));
  await page.keyboard.press("Escape");
  await page.waitForTimeout(250);
  await expect(day).toBeFocused();
  await day.press("Shift+F10");
  await page.locator(".schedule-planner-context-menu [data-open-schedule-day-note]").click();
  const dialog = page.locator(".schedule-planner-note-overlay");
  await boundaries(page, dialog);
  await duringRead(page, dialog.locator("textarea"), read);
  await dialog.locator("button[data-close-schedule-day-note]").first().click();
  await expect(day).toBeFocused();
});

test("Shared keyboard handling respects nested dialogs, disclosures and local handlers", async ({ page, baseURL }) => {
  await openDialogWorkspace(page, baseURL, "home");
  await page.evaluate(() => {
    const parent = document.createElement("div");
    parent.id = "qa-popup";
    parent.setAttribute("role", "dialog");
    parent.setAttribute("aria-modal", "true");
    parent.innerHTML = `<button disabled>Disabled</button><input name="draft">
      <button hidden>Hidden</button><div inert><button>Inert</button></div>
      <button id="qa-launch">Open</button><dialog><button>Dismiss</button></dialog>
      <details><summary>More</summary><button>Closed</button></details>`;
    const child = parent.querySelector("dialog");
    parent.querySelector("#qa-launch").onclick = () => child.showModal();
    child.querySelector("button").onclick = () => child.close();
    document.body.append(parent);
  });
  const root = page.locator("#qa-popup");
  const input = root.locator("input");
  const trigger = root.locator("#qa-launch");
  await expect(root).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(input).toBeFocused();
  await input.fill("untouched");
  await page.keyboard.press("Shift+Tab");
  await expect(root.locator("summary")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(input).toBeFocused();
  await input.evaluate(el => el.addEventListener("keydown", e => e.preventDefault(), { once: true }));
  await page.keyboard.press("Tab");
  await expect(input).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(trigger).toBeFocused();
  await page.keyboard.press("Enter");
  const child = root.locator("dialog");
  await boundaries(page, child);
  await child.locator("button").click();
  await expect(trigger).toBeFocused();
  await expect(input).toHaveValue("untouched");
});

test("An incoming conflict does not choose a version or take focus from an active companion draft", async ({ page, baseURL }) => {
  await openDialogWorkspace(page, baseURL, "home");
  await page.evaluate(() => {
    const host = document.createElement("div");
    host.id = "qa-conflict-host";
    host.innerHTML = `<section role="dialog" aria-modal="true" class="session-central-conflict-modal">
      <button>Keep</button><button>Replace</button></section>
      <aside role="dialog" aria-modal="false"><textarea></textarea><button>Send</button></aside>`;
    document.body.append(host);
  });
  const host = page.locator("#qa-conflict-host");
  await expect(host.locator("section")).toBeFocused();
  const input = host.locator("textarea");
  await input.fill("in progress");
  await input.evaluate(el => el.setSelectionRange(1, 5));
  await host.locator("section").evaluate(el => el.replaceWith(el.cloneNode(true)));
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await expect(input).toBeFocused();
  await expect(input).toHaveValue("in progress");
  expect(await input.evaluate(el => [el.selectionStart, el.selectionEnd])).toEqual([1, 5]);
  const blocked = await input.evaluate(el => !el.dispatchEvent(new KeyboardEvent("keydown", {
    key: "Tab", bubbles: true, cancelable: true,
  })));
  expect(blocked).toBe(false);
});
