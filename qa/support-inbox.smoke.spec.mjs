import { expect, test } from "@playwright/test";
import { createHash, randomUUID } from "node:crypto";
import { Readable } from "node:stream";
import { createRequire } from "node:module";
import { installStorageHealthAppFixture, waitForStorageHealthApp } from "./helpers/storage-health-app-fixture.mjs";

const { createSupportReportsHandler } = createRequire(import.meta.url)("../api/support-reports.js");
test.use({ serviceWorkers: "block" });

// Synthetic installed Mac. No OS permissions, real subscriptions or network delivery.
async function installMacDevice(client, endpoint) {
  await client.addInitScript(endpoint => {
    const subscription = { endpoint };
    const registration = {
      scope: location.origin + "/",
      pushManager: { getSubscription: async () => subscription },
      update: async () => {},
    };
    const workers = Object.assign(new EventTarget(), {
      getRegistration: async () => registration,
      register: async () => registration,
      ready: Promise.resolve(registration),
    });
    Object.defineProperties(navigator, {
      platform: { configurable: true, value: "MacIntel" },
      standalone: { configurable: true, value: true },
      serviceWorker: { configurable: true, value: workers },
    });
    class TestNotification extends EventTarget { static get permission() { return "granted"; } }
    Object.defineProperty(window, "Notification", { configurable: true, value: TestNotification });
  }, endpoint);
}

// Production UI and handler. Both identities, database and push transport are private to this test.
test("A Staff warning arrives in the owner's bell with the same reference and a separate read receipt", async ({ page, browser, baseURL }, info) => {
  const origin = new URL(baseURL).origin;
  const owner = randomUUID();
  const sender = randomUUID();
  const endpoint = "https://web.push.apple.com/synthetic";
  const deviceHash = createHash("sha256").update(endpoint).digest("hex");
  const preferences = [];
  const pushes = [];
  let enabled = false;
  let record;
  const handler = createSupportReportsHandler({
    getOwnerId: () => owner,
    readOwner: async () => ({ id: owner, app_metadata: { role: "admin", status: "active" } }),
    preference: async ({ ownerId, device, action }) => {
      preferences.push({ ownerId, device, action });
      if (ownerId !== owner || device !== deviceHash) return false;
      if (action === "enable" || action === "disable") enabled = action === "enable";
      return enabled;
    },
    notify: async ({ ownerId, report }) => {
      if (!enabled) return "disabled";
      pushes.push({ ownerId, id: report.id });
      return "accepted";
    },
    readActor: async auth => {
      const id = [owner, sender].find(id => auth === "Bearer qa-set-pieces-token-" + id);
      if (!id) return null;
      const role = id === owner ? "admin" : "coach";
      return { id, role, appMetadataRole: role, status: "active", canPreviewWorkspaces: id === owner };
    },
    readRecord: async key => ({ ok: true, entry: record?.key === key ? record : null }),
    writeRecord: async (entry, expected) => {
      expect(entry.key).toBe("fs-support-reports-v1");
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
    bridge.getStatus = () => ({ ...original(), lastWriteError: "private coaching content",
      writeDiagnosis: "busy", writeDiagnosisScope: bridge.getReadScope() });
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
    await installMacDevice(admin, endpoint);
    await open(admin, owner);
    const bell = admin.locator("#homeNotifications");
    const inbox = admin.locator(".support-inbox");
    await expect(inbox.locator("summary")).toContainText("1 new");
    await expect(bell).toHaveAttribute("data-unread", "");
    await bell.click();
    await inbox.locator("summary").click();
    await expect(inbox.locator("article")).toContainText(ref);
    await expect(inbox.locator("article")).toContainText("Sync failed");
    await expect(inbox.locator("article")).toContainText("Service busy");
    await expect(inbox).not.toContainText("private coaching content");
    await expect(inbox.getByRole("button", { name: "Mark as read " + ref })).toBeInViewport();
    await admin.locator(".coach-tools-dialog").screenshot({ path: info.outputPath("owner-support.png") });
    await inbox.getByRole("button", { name: "Mark as read " + ref }).click();
    await expect(inbox.locator("summary")).toHaveText("Support reports");
    await expect(inbox.getByRole("button", { name: /Mark as read/ })).toHaveCount(0);
    expect(record.revision).toBe(2);
    expect(JSON.parse(record.value)).toMatchObject([{ read: true }]);
    await expect(warning).toContainText("Sync failed");
    const enable = inbox.getByRole("button", { name: "Enable on this Mac" });
    const disable = inbox.getByRole("button", { name: "Disable on this Mac" });
    await enable.click();
    await expect(disable).toBeVisible();
    expect(preferences).toContainEqual({ ownerId: owner, device: deviceHash, action: "enable" });
    const sendTest = inbox.getByRole("button", { name: "Send test report" });
    await expect(sendTest).toBeEnabled();
    await sendTest.evaluate(button => { button.click(); button.click(); });
    await expect(inbox.locator("summary")).toContainText("1 new");
    await expect(bell).toHaveAttribute("data-unread", "");
    const delivered = inbox.locator("article").filter({ hasText: "Test report" });
    await expect(delivered).toHaveCount(1);
    const testRef = (await delivered.innerText()).match(/#[0-9A-F]{8}/)[0];
    await expect(inbox).toContainText("Test report " + testRef + " delivered.");
    await expect(inbox).toContainText("Accepted by Apple");
    const [probe] = JSON.parse(record.value);
    expect(pushes).toEqual([{ ownerId: owner, id: probe.id }]);
    expect(record.revision).toBe(3);
    await admin.keyboard.press("Escape");
    await bell.click();
    await expect(delivered.getByRole("button", { name: "Mark as read " + testRef })).toBeVisible();
    expect(JSON.parse(record.value)).toMatchObject([{ read: false, issues: ["test"] }, { read: true, issues: ["sync"] }]);
    await admin.goto(origin + "/?workspace=home&staffNotices=1&supportReport=" + probe.id.slice(0, 32),
      { waitUntil: "domcontentloaded" });
    await waitForStorageHealthApp(admin);
    const target = inbox.locator("article[data-target]");
    await expect(target).toBeVisible();
    await expect(target).toContainText(testRef);
    await expect(target.getByRole("button", { name: "Mark as read " + testRef })).toBeVisible();
    await expect(bell).toHaveAttribute("data-unread", "");
    expect(JSON.parse(record.value)[0].read).toBe(false);
    await disable.click();
    await expect(enable).toBeVisible();
    expect(preferences).toContainEqual({ ownerId: owner, device: deviceHash, action: "disable" });
    expect(record.revision).toBe(3);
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
