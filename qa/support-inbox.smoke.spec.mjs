import { expect, test } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { Readable } from "node:stream";
import { createRequire } from "node:module";
import { installStorageHealthAppFixture, waitForStorageHealthApp } from "./helpers/storage-health-app-fixture.mjs";

const { createSupportReportsHandler } = createRequire(import.meta.url)("../api/support-reports.js");
test.use({ serviceWorkers: "block" });

// Production UI and handler. Both identities and the database are private to this test.
test("A Staff warning arrives in the owner's bell with the same reference and a separate read receipt", async ({ page, browser, baseURL }, info) => {
  const origin = new URL(baseURL).origin;
  const owner = randomUUID();
  const sender = randomUUID();
  let record;
  const handler = createSupportReportsHandler({
    getOwnerId: () => owner,
    readOwner: async () => ({ id: owner, app_metadata: { role: "admin", status: "active" } }),
    readActor: async auth => {
      const id = [owner, sender].find(id => auth === "Bearer qa-set-pieces-token-" + id);
      if (!id) return null;
      const role = id === owner ? "admin" : "coach";
      return { id, role, appMetadataRole: role, status: "active", canPreviewWorkspaces: id === owner };
    },
    readRecord: async () => ({ ok: true, entry: record || null }),
    writeRecord: async (entry, expected) => {
      if (expected !== (record?.revision || 0)) return { ok: false, status: 409 };
      record = entry;
      return { ok: true, entry };
    },
  });

  async function open(client, id) {
    const role = id === owner ? "admin" : "coach";
    await client.route("**/*", route => {
      const request = route.request();
      const url = new URL(request.url());
      return url.origin === origin && request.method() === "GET" && !url.pathname.startsWith("/api/")
        ? route.continue() : route.abort();
    });
    const { server } = await installStorageHealthAppFixture(client);
    server.actor.id = id;
    server.actor.app_metadata.role = role;
    await client.route("**/api/admin-users?me=1", route => route.fulfill({ json: {
      ok: true, canPreviewWorkspaces: id === owner,
      user: { id, role, status: "active", appMetadataRole: role, teamId: "team-ncc-first", clubId: "club-ncc" },
    } }));
    await client.route("**/api/support-reports**", async route => {
      const request = route.request();
      const req = Object.assign(Readable.from([request.postData() || ""]), {
        url: request.url(), headers: request.headers(), method: request.method(),
      });
      const res = { setHeader() {}, end(value) { this.body = value; } };
      await handler(req, res);
      await route.fulfill({ status: res.statusCode, contentType: "application/json", body: res.body });
    });
    await client.goto(origin + "/?workspace=schedule", { waitUntil: "domcontentloaded" });
    await waitForStorageHealthApp(client);
  }

  await open(page, sender);
  await expect(page.locator(".support-inbox")).toHaveCount(0);
  await page.evaluate(() => {
    const bridge = window.footballScienceCentralState;
    const original = bridge.getStatus;
    bridge.getStatus = () => ({ ...original(), lastWriteError: "private coaching content" });
    window.footballScienceDataSafety.refreshStatus();
  });
  const warning = page.locator("#platformSaveWarning");
  await warning.getByRole("button", { name: "Send to support" }).click();
  await expect(warning.getByRole("button", { name: "Sent to support" })).toBeDisabled();
  const ref = (await warning.innerText()).match(/#[0-9A-F]{8}/)[0];
  await expect(warning).toContainText("Sync failed");
  expect(record.revision).toBe(1);
  expect(record.value).not.toContain("private coaching content");

  const admin = await browser.newPage({ serviceWorkers: "block", viewport: { width: 390, height: 800 } });
  try {
    await open(admin, owner);
    const bell = admin.locator("#homeNotifications");
    const inbox = admin.locator(".support-inbox");
    await expect(inbox.locator("summary")).toContainText("1 new");
    await expect(bell).toHaveAttribute("data-unread", "");
    await bell.click();
    await inbox.locator("summary").click();
    await expect(inbox.locator("article")).toContainText(ref);
    await expect(inbox.locator("article")).toContainText("Sync failed");
    await expect(inbox).not.toContainText("private coaching content");
    await expect(inbox.getByRole("button", { name: "Mark as read " + ref })).toBeInViewport();
    await admin.locator(".coach-tools-dialog").screenshot({ path: info.outputPath("owner-support.png") });
    await inbox.getByRole("button", { name: "Mark as read " + ref }).click();
    await expect(inbox.locator("summary")).toHaveText("Support reports");
    await expect(inbox.getByRole("button", { name: /Mark as read/ })).toHaveCount(0);
    expect(record.revision).toBe(2);
    expect(JSON.parse(record.value)).toMatchObject([{ read: true }]);
    await expect(warning).toContainText("Sync failed");
    const sendTest = inbox.getByRole("button", { name: "Send test report" });
    await sendTest.evaluate(button => { button.click(); button.click(); });
    await expect(inbox.locator("summary")).toContainText("1 new");
    await expect(bell).toHaveAttribute("data-unread", "");
    const delivered = inbox.locator("article").filter({ hasText: "Test report" });
    await expect(delivered).toHaveCount(1);
    const testRef = (await delivered.innerText()).match(/#[0-9A-F]{8}/)[0];
    await expect(inbox).toContainText("Test report " + testRef + " delivered.");
    expect(record.revision).toBe(3);
    await admin.keyboard.press("Escape");
    await bell.click();
    await expect(delivered.getByRole("button", { name: "Mark as read " + testRef })).toBeVisible();
    expect(JSON.parse(record.value)).toMatchObject([{ read: false, issues: ["test"] }, { read: true, issues: ["sync"] }]);
    await admin.evaluate(() => {
      const store = window.platformAuthStore;
      store.canPreviewWorkspaces = () => false;
      window.dispatchEvent(new CustomEvent("platform:user-change", { detail: { user: store.getCurrentUser() } }));
    });
    await expect(inbox).toHaveCount(0);
  } finally {
    await admin.close();
  }
});
