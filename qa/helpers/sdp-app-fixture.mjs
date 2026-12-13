import { installStorageHealthAppFixture, waitForStorageHealthApp } from "./storage-health-app-fixture.mjs";

export { waitForStorageHealthApp };

// The More grant is verified separately from the subject's plan permissions.
export async function installSdpAppFixture(page, { role = "admin", canPreviewWorkspaces = true } = {}) {
  const fixture = await installStorageHealthAppFixture(page);
  const user = fixture.server.actor;
  user.app_metadata.role = role;
  await page.route("**/api/admin-users?me=1", route => route.fulfill({
    json: { ok: true, user, canPreviewWorkspaces },
  }));
  return fixture;
}
