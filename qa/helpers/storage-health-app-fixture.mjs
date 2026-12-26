import { expect } from '@playwright/test';
import { installSetPiecesCentralFixture } from './set-pieces-central-fixture.mjs';

const readyTitle = 'Storage health fixture ready';

export async function installStorageHealthAppFixture(page, { deferUserList = false } = {}) {
  const server = await installSetPiecesCentralFixture(page);
  let releaseUserList;
  let requested = false;
  const gate = new Promise(resolve => { releaseUserList = resolve; });
  if (!deferUserList) releaseUserList();
  await page.route('**/api/admin-users', async route => {
    requested = true;
    await gate;
    // The title proves that the late user-list response was applied, not just received.
    const actor = { ...server.actor, user_metadata: { ...server.actor.user_metadata, title: readyTitle } };
    await route.fulfill({ json: { ok: true, users: [actor], roles: ['admin', 'coach'] } });
  });
  return { server, releaseUserList, userListRequested: () => requested };
}

export async function waitForStorageHealthApp(page) {
  await page.waitForFunction(() => window.__footballScienceAppReady && document.querySelector('#loginScreen')?.hidden);
  await page.evaluate(() => window.platformAuthReadyPromise);
  // App readiness precedes post-auth hydration, whose user-change event closes menus.
  await page.waitForFunction(title => window.platformAuthStore?.getCurrentUser?.()?.title === title, readyTitle);
  await page.evaluate(() => document.querySelector('#dashboardModalRoot button[data-dashboard-modal-close]')?.click());
}

// Exercise the shared entry point before checking permissions for individual tools.
export async function checkStorageHealthAccess(page, role) {
  expect(await page.evaluate(() => window.platformAuthStore.getCurrentUser().role)).toBe(role);
  await page.locator('#profileMenuButton').click();
  await expect(page.locator('#profileMenu')).toBeVisible();
  const entry = page.getByRole('menuitem', { name: 'Storage health', exact: true });
  if (role !== 'admin' && role !== 'team-admin') {
    await expect(entry).toHaveCount(0);
    const button = page.locator('#dataSafetyHealthButton');
    await expect(button).toBeHidden();
    // Even a stale event delivered to the hidden control must not open the report.
    await button.dispatchEvent('click');
    await expect(page.locator('dialog[data-storage-health]')).toHaveCount(0);
    return;
  }
  await entry.click();
  const dialog = page.getByRole('dialog', { name: 'Storage health', exact: true });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('status')).not.toContainText('Checking storage');
  await expect(dialog.locator('[data-storage-forecast]')).toBeVisible();
}
