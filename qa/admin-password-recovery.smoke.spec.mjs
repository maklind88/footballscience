import { expect, test } from "@playwright/test";
import { openDialogWorkspace } from "./helpers/staff-dialog-fixture.mjs";
import { qaCoach } from "./helpers/set-pieces-central-fixture.mjs";

// The real Admin workspace and dialog run in an isolated synthetic Staff session.
// Trap the auth-store methods to model pending/failed sends without delivering mail.
async function openRecovery(page, baseURL) {
  // Safari may ask about installation on a new profile before the editor opens.
  const later = page.getByRole("button", { name: "Remind later", exact: true });
  await page.addLocatorHandler(later, async () => {
    await later.click();
    await expect(later).toBeHidden();
  }, { times: 1 });
  const refresh = await openDialogWorkspace(page, baseURL, "admin");
  await page.evaluate(() => {
    const store = window.platformAuthStore;
    const users = structuredClone(store.getUsers());
    window.recoveryQA = { users, sends: [], writes: 0 };
    store.getUsers = () => users;
    store.updateUser = store.removeUser = async () => {
      window.recoveryQA.writes++;
      return { ok: false };
    };
    store.sendPasswordReset = (...args) => new Promise((resolve, reject) => {
      window.recoveryQA.sends.push(args);
      window.recoveryQA.resolve = resolve;
      window.recoveryQA.reject = reject;
    });
  });
  await page.locator(".admin-edit-user-button:visible").first().click();
  const form = page.locator("#adminUserForm");
  const panel = form.locator("[data-admin-recovery]");
  const review = panel.locator('[data-admin-recovery-action="review"]');
  const confirm = panel.locator("#adminResetConfirm");
  const send = confirm.getByRole("button", { name: "Send reset code" });
  const status = panel.locator('[role="status"]');
  await expect(panel).toContainText(qaCoach.email);
  await expect(form.locator('input[type="password"], [data-admin-generate-selected-password], [data-admin-send-selected]')).toHaveCount(0);
  return { form, panel, review, confirm, send, status, refresh };
}

test("Staff recovery confirms the stored recipient once and preserves unsaved profile edits", async ({ page, baseURL }) => {
  const { form, panel, review, confirm, send, status, refresh } = await openRecovery(page, baseURL);
  const name = form.locator('[name="firstName"]');
  await name.fill("Draft name");
  await review.click();
  await expect(confirm).toContainText(qaCoach.email);
  await confirm.getByRole("button", { name: "Cancel" }).click();
  await expect(review).toBeFocused();
  expect(await page.evaluate(() => window.recoveryQA.sends)).toEqual([]);

  await review.click();
  await send.evaluate(button => { button.click(); button.click(); });
  await expect(status).toHaveText(/Sending reset code/);
  await expect(form.locator('button[type="submit"]')).toBeDisabled();
  await form.evaluate(form => form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
  await name.focus();
  await refresh();
  await expect(name).toBeFocused();
  await expect(name).toHaveValue("Draft name");
  await page.evaluate(() => window.recoveryQA.resolve({ ok: true }));
  await expect(status).toContainText("Reset code sent");
  await expect(review).toBeHidden();
  await expect(name).toBeFocused();
  await expect(name).toHaveValue("Draft name");
  await expect(form.locator('button[type="submit"]')).toBeEnabled();
  await expect(panel).not.toHaveAttribute("aria-busy", "true");
  const result = await page.evaluate(() => ({ sends: window.recoveryQA.sends, writes: window.recoveryQA.writes }));
  expect(result).toEqual({ sends: [[qaCoach.id, qaCoach.email]], writes: 0 });
});

test("Admin refuses unsaved or stale addresses and rechecks Staff account eligibility on confirmation", async ({ page, baseURL }) => {
  const { form, review, confirm, send, status } = await openRecovery(page, baseURL);
  const email = form.locator('[name="email"]');
  await review.click();
  await email.fill("new-address@example.test");
  await send.click();
  await expect(confirm).toBeHidden();
  await expect(status).toContainText("Save or undo your email change");
  await expect(email).toHaveValue("new-address@example.test");
  await email.fill(qaCoach.email);
  for (const changes of [{ email: "stale@example.test" }, { status: "paused" }, { playerOnly: true }, { staffIdentityUnknown: true }]) {
    await review.click();
    await page.evaluate(changes => {
      const qa = window.recoveryQA;
      qa.initial = qa.users[0];
      qa.users[0] = { ...qa.initial, ...changes };
    }, changes);
    await send.click();
    await expect(status).toContainText("account or your access has changed");
    await page.evaluate(() => { window.recoveryQA.users[0] = window.recoveryQA.initial; });
  }
  expect(await page.evaluate(() => window.recoveryQA.sends)).toEqual([]);
});

test("Mobile Staff recovery keeps provider failures private and allows a confirmed retry", async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 375, height: 722 });
  const { review, confirm, send, status, panel } = await openRecovery(page, baseURL);
  await review.click();
  await expect(confirm).toBeVisible();
  expect(await panel.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
  await send.click();
  await page.evaluate(() => window.recoveryQA.reject(new Error("provider-private")));
  await expect(status).toContainText("Could not confirm");
  await expect(panel).not.toContainText("provider-private");
  await review.click();
  await send.click();
  await page.evaluate(() => window.recoveryQA.resolve({ ok: false, reason: "provider-private" }));
  await expect(status).toContainText("Could not confirm");
  await expect(panel).not.toContainText("provider-private");
  await expect(review).toBeEnabled();
  expect(await page.evaluate(() => window.recoveryQA.sends)).toHaveLength(2);
});
