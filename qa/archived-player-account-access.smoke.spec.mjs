import { expect, test } from "@playwright/test";

const playerLink = {
  playerId: "former-player",
  userId: "fa6d4cf4-82c7-4d70-b967-a0be679a18f5",
  linkedAt: "2026-02-20T12:00:00Z",
};

test.beforeEach(async ({ page }) => {
  await page.route("**/team-archived-account-test", (route) => route.fulfill({
    contentType: "text/html",
    body: '<main data-workspace-view="staff"><section data-squad-archived-account-access hidden></section></main>',
  }));
  await page.goto("/team-archived-account-test");
  await page.evaluate(async () => {
    const { createArchivedPlayerAccountAccess } = await import("/src/modules/staff/archived-player-account-access.mjs");
    window.platformAuthStore = { getAccessToken: async () => "archive-fixture" };
    window.archiveReviewerKey = "reviewer:fixture";
    const access = createArchivedPlayerAccountAccess({
      win: window,
      getReviewerKey: () => window.archiveReviewerKey,
      isArchiveViewActive: () => !document.querySelector("main").hidden,
    });
    window.openArchivedPlayerAccount = (playerId) => access.mount(
      document.querySelector("[data-squad-archived-account-access]"), playerId, "Former Player",
    );
  });
});

async function mockAccounts(page) {
  const requests = [];
  let linked = true;
  await page.route("**/api/player-account-requests?view=accounts", async (route) => {
    const request = route.request();
    if (request.method() === "GET") {
      requests.push("GET");
      const otherPlayer = { ...playerLink, playerId: "former-player-other" };
      await route.fulfill({ json: { ok: true, accounts: linked ? [otherPlayer, playerLink] : [otherPlayer] } });
    } else {
      requests.push(request.postDataJSON());
      linked = false;
      await route.fulfill({ json: { ok: true } });
    }
  });
  return requests;
}

test("archived access is displayed and revoked only after confirming the matching link", async ({ page }) => {
  const requests = await mockAccounts(page);
  await page.evaluate((playerId) => window.openArchivedPlayerAccount(playerId), playerLink.playerId);
  const status = page.getByRole("status");
  await expect(status).toHaveText("Active access");
  const card = page.locator("[data-squad-archived-account-access]");
  const revoke = card.getByRole("button", { name: "Revoke access" });
  const confirmation = page.getByRole("alertdialog", { name: "Revoke Player App access?" });

  await revoke.click();
  await expect(confirmation).toContainText("Former Player will lose access");
  await confirmation.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(confirmation).toBeHidden();
  expect(requests).toEqual(["GET"]);

  await revoke.click();
  await confirmation.getByRole("button", { name: "Revoke access", exact: true }).click();
  await expect(status).toHaveText("No active access. Player App access revoked.");
  await expect(revoke).toBeHidden();
  expect(requests).toEqual(["GET", { action: "revoke", ...playerLink }]);

  await page.evaluate(() => window.openArchivedPlayerAccount("former-player-missing"));
  await expect(status).toHaveText("No active access");
  await expect(revoke).toBeHidden();
  expect(requests).toHaveLength(3);
  expect(requests[2]).toBe("GET");
});

test("a reviewer change clears access and cancels a pending confirmation", async ({ page }) => {
  const requests = await mockAccounts(page);
  await page.evaluate((playerId) => window.openArchivedPlayerAccount(playerId), playerLink.playerId);
  await page.getByRole("button", { name: "Revoke access" }).click();
  const confirmation = page.getByRole("alertdialog", { name: "Revoke Player App access?" });
  await expect(confirmation).toBeVisible();

  await page.evaluate((playerId) => {
    window.archiveReviewerKey = "";
    window.dispatchEvent(new Event("platform:user-change"));
    window.openArchivedPlayerAccount(playerId);
  }, playerLink.playerId);

  const card = page.locator("[data-squad-archived-account-access]");
  await expect(confirmation).toBeHidden();
  await expect(card).toBeHidden();
  await expect(card).toBeEmpty();
  expect(requests).toEqual(["GET"]);
});

test("leaving the archive while obtaining a token blocks access loading", async ({ page }) => {
  const requests = await mockAccounts(page);
  await page.evaluate((playerId) => {
    window.platformAuthStore.getAccessToken = () => new Promise((resolve) => {
      window.resolveArchiveToken = resolve;
    });
    window.openArchivedPlayerAccount(playerId);
  }, playerLink.playerId);
  await expect(page.getByRole("status")).toHaveText("Checking Player App access…");

  await page.evaluate(async () => {
    document.querySelector("main").hidden = true;
    window.resolveArchiveToken("archive-fixture");
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  const card = page.locator("[data-squad-archived-account-access]");
  await expect(card).toBeEmpty();
  expect(requests).toEqual([]);
});
