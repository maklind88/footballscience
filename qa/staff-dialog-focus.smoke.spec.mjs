import { expect, test } from "@playwright/test";
import { openDialogWorkspace } from "./helpers/staff-dialog-fixture.mjs";

test.use({ serviceWorkers: "block" });

const search = "[data-session-library-search]";
const add = "[data-session-add-menu-toggle]";
const settings = ".scouting-settings-menu > summary";
const library = "[data-session-open-library]";
const view = '[data-session-view-exercise="drill"]';

const initial = {
  "Add user": '[name="firstName"]',
  "Create user": '[name="firstName"]',
  "Manage role models": '[data-scouting-role-model-form] input[name="name"]',
  "Saved database views": "[data-scouting-saved-view-name]",
  "Datasource and imports": "[data-close-scouting-settings-panel]",
  "IDP Player Board": "[data-session-close-tacticalboard]",
  "Print session": "[data-session-close-print]",
  "Warm Up Library": search,
  "Exercise Library": search,
  "View exercise": "[data-session-close-view]",
};

async function inside(dialog) {
  await expect(dialog.locator(":focus")).toHaveCount(1);
  expect(await dialog.evaluate(el => el.ownerDocument.activeElement.closest('[role="dialog"]') === el)).toBe(true);
}

// Release the database reply only after typing, so the most dangerous
// order does not depend on network speed or the size of the screen.
async function delayRoleMetrics(page) {
  let release;
  const ready = new Promise(resolve => { release = resolve; });
  await page.route("**/scouting-database-worker.js*", async route => {
    await ready;
    await route.fulfill({ contentType: "text/javascript", body: `
      self.onmessage = ({data}) => self.postMessage({
        type: data.type === "preload" ? "preloaded" : "database", requestId: data.requestId,
        database: { records: [], metrics: [{ id: "save-rate", label: "QA saves", direction: "higher" }] }
      });` });
  });
  return async () => {
    const form = page.locator("[data-scouting-role-model-form]");
    const name = form.locator('[name="name"]');
    await expect(name).toBeFocused();
    await page.keyboard.type("abcdef");
    await name.evaluate(el => el.setSelectionRange(1, 5, "backward"));
    release();
    await expect(form.locator('[data-metric-id="save-rate"]')).toContainText("QA saves");
    await expect(name).toBeFocused();
    await expect(name).toHaveValue("abcdef");
    expect(await name.evaluate(el => [el.selectionStart, el.selectionEnd, el.selectionDirection])).toEqual([1, 5, "backward"]);
  };
}

async function keyboard(page, name) {
  const dialog = page.getByRole("dialog", { name, exact: true });
  const start = dialog.locator(initial[name]);
  await expect(start).toBeFocused();
  await page.keyboard.press("Tab");
  await inside(dialog);
  await expect(start).not.toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(start).toBeFocused();
  // Check both ends, including an editor nested inside another dialog.
  const controls = dialog.locator("button:enabled:visible,input:enabled:visible,select:enabled:visible,textarea:enabled:visible,summary:visible,a[href]:visible,[tabindex='0']:visible");
  const edges = await controls.evaluateAll(elements => {
    const stops = elements.filter(el => el.tabIndex >= 0 && !el.closest("[inert],[aria-hidden=true]"));
    return [elements.indexOf(stops[0]), elements.indexOf(stops.at(-1))];
  });
  const first = controls.nth(edges[0]);
  const last = controls.nth(edges[1]);
  await first.focus();
  await page.keyboard.press("Shift+Tab");
  await expect(last).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(first).toBeFocused();
  return dialog;
}

async function refresh(page, read, dialog, fieldSelector) {
  const field = fieldSelector && dialog.locator(fieldSelector).first();
  const draft = "QA draft exercise";
  if (field) {
    await field.fill(draft);
    await field.evaluate(el => el.setSelectionRange(3, 8, "backward"));
  }
  const scroller = dialog.locator(".session-print-preview-scroll");
  if (await scroller.count()) {
    await scroller.evaluate(el => { el.scrollTop = 120; });
    await expect.poll(() => scroller.evaluate(el => el.scrollTop)).toBe(120);
  }
  await read();
  await page.evaluate(() => {
    window.dispatchEvent(new CustomEvent("footballscience:central-state-ready"));
  });
  // Include the deferred refresh timer following focusout or pointerup.
  await page.waitForTimeout(320);
  await inside(dialog);
  if (await scroller.count()) expect(await scroller.evaluate(el => el.scrollTop)).toBe(120);
  if (field) {
    await expect(field).toBeFocused();
    await expect(field).toHaveValue(draft);
    expect(await field.evaluate(el => [el.selectionStart, el.selectionEnd, el.selectionDirection])).toEqual([3, 8, "backward"]);
    await page.keyboard.type("test");
    await expect(field).toHaveValue("QA test exercise");
  }
}

async function close(page, dialog, button, opener) {
  await dialog.locator(button).click();
  await expect(dialog).toBeHidden();
  await expect(opener).toBeFocused({ timeout: 2000 });
  await page.waitForTimeout(350);
  await expect(opener).toBeFocused({ timeout: 1000 });
}

for (const width of [1280, 455]) {
  test.describe("Staff dialogs at " + width, () => {
    test.use({ viewport: { width, height: width === 455 ? 763 : 720 } });
    for (const workspace of ["staff", "admin"]) {
      test(workspace + " account draft", async ({ page, baseURL }) => {
        const read = await openDialogWorkspace(page, baseURL, workspace);
        const opener = page.locator(`[data-${workspace}-open-create-user]:visible`).first();
        await opener.click();
        await page.keyboard.type("QA");
        await expect(page.locator(`[data-${workspace}-create-user-overlay] [name="firstName"]`)).toHaveValue("QA");
        const dialog = await keyboard(page, workspace === "admin" ? "Create user" : "Add user");
        await refresh(page, read, dialog, 'input[name="firstName"]');
        await close(page, dialog, `[data-${workspace}-close-create-user]`, opener);
      });
    }
    for (const [key, name, field] of [
      ["saved-views", "Saved database views", "[data-scouting-saved-view-name]"],
      ["role-models", "Manage role models", '[data-scouting-role-model-form] input[name="name"]'],
      ["settings-panel", "Datasource and imports"],
    ]) {
      test("Scouting " + name, async ({ page, baseURL }) => {
        const read = await openDialogWorkspace(page, baseURL, "scouting");
        const checkEarlyInput = key === "role-models" && await delayRoleMetrics(page);
        await page.locator(settings).click();
        await page.locator(`.scouting-settings-menu [data-open-scouting-${key}]`).click();
        if (checkEarlyInput) await checkEarlyInput();
        const dialog = await keyboard(page, name);
        await refresh(page, read, dialog, field);
        await close(page, dialog, `[data-close-scouting-${key}]`, page.locator(settings));
      });
    }

    test("IDP Player Board Edit", async ({ page, baseURL }) => {
      const read = await openDialogWorkspace(page, baseURL, "idp");
      await page.locator('[data-idp-player="p1"]').click();
      await page.locator('.idp-profile-menu [data-idp-profile-view="player-board"]').click();
      const opener = page.locator("[data-idp-board-open]");
      await opener.click();
      const dialog = await keyboard(page, "IDP Player Board");
      await refresh(page, read, dialog, "[data-idp-board-title]");
      await close(page, dialog, "[data-session-close-tacticalboard]", opener);
      await expect(page.locator('[data-idp-profile-view="player-board"]').first()).toBeVisible();
    });

    test("Sessions Print session", async ({ page, baseURL }) => {
      const read = await openDialogWorkspace(page, baseURL, "session-planner", { duplex: true });
      const opener = page.locator("[data-session-open-print]");
      await opener.click();
      const dialog = await keyboard(page, "Print session");
      const paper = dialog.locator("select[data-session-print-paper]");
      await paper.focus();
      await paper.selectOption({ index: await paper.evaluate(el => el.selectedIndex === 0 ? 1 : 0) });
      await expect(paper).toBeFocused({ timeout: 2000 });
      await refresh(page, read, dialog);
      await expect(paper).toBeFocused();
      await close(page, dialog, "[data-session-close-print]", opener);
    });

    test("Sessions Warm Up Library", async ({ page, baseURL }) => {
      const read = await openDialogWorkspace(page, baseURL, "session-planner");
      await page.locator(add).click();
      await page.locator("#sessionPlannerAddMenu [data-session-open-warm-up-library]").click();
      const dialog = await keyboard(page, "Warm Up Library");
      await refresh(page, read, dialog, search);
      await close(page, dialog, "[data-session-close-library]", page.locator(add));
    });

    for (const nested of [false, true]) {
      test(nested ? "Sessions View exercise" : "Sessions Exercise Library", async ({ page, baseURL }) => {
        const read = await openDialogWorkspace(page, baseURL, "session-planner");
        const opener = page.locator(library).first();
        await opener.click();
        const dialog = await keyboard(page, "Exercise Library");
        if (nested) {
          await dialog.locator(search).fill("QA");
          await dialog.locator(view).click();
          const child = await keyboard(page, "View exercise");
          await refresh(page, read, child);
          await close(page, child, "[data-session-close-view]", dialog.locator(view));
          await expect(dialog.locator(search)).toHaveValue("QA");
          const edit = dialog.locator('[data-session-edit-library-exercise="drill"]');
          await edit.click();
          const editor = page.getByRole("dialog", { name: "Edit library exercise" });
          await expect(editor.locator("[data-session-edit-library-diagram]")).toBeFocused();
          await close(page, editor, "[data-session-cancel-library-edit]:text-is('Cancel')", edit);
        } else {
          await refresh(page, read, dialog, search);
        }
        await close(page, dialog, "[data-session-close-library]", opener);
      });
    }
  });
}
