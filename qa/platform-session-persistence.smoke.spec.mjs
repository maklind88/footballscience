import { expect, test } from "@playwright/test";

test.use({ serviceWorkers: "block" });

const sessionKey = "sb-qa-platform-session-auth-token";
const transientReadKey = "qa-platform-session-fail-next-read";
const historyError = "The history request could not be authenticated.";
const user = {
  id: "qa-platform-session-user",
  email: "qa-platform-session@footballscience.test",
  app_metadata: { role: "coach", status: "active" },
  user_metadata: { firstName: "Session", lastName: "Tester" },
};
const session = { access_token: "qa-access-token", refresh_token: "qa-refresh-token", user };

async function installAuthFixture(page, { save = "success" } = {}) {
  const calls = { login: 0, profile: 0, history: 0, denyProfile: false };

  await page.addInitScript(() => {
    window.__footballScienceQaForceCentralState = true;
    localStorage.setItem("footballscience-install-app-prefs-v1", JSON.stringify({ dismissedAt: new Date().toISOString() }));
  });
  await page.route("**/api/**", (route) => route.abort("blockedbyclient"));
  await page.route("**/npm/@supabase/supabase-js@2/**", (route) => route.fulfill({
    contentType: "text/javascript",
    body: `(() => {
      const session = ${JSON.stringify(session)};
      const sessionKey = ${JSON.stringify(sessionKey)};
      const transientReadKey = ${JSON.stringify(transientReadKey)};
      const save = ${JSON.stringify(save)};
      const readSession = () => JSON.parse(localStorage.getItem(sessionKey));
      const qa = window.__platformSessionQa = { saveCalls: 0, signOutCalls: 0, transientReadErrors: 0 };
      const listeners = new Set();
      const emit = async (event, session) => {
        await Promise.all([...listeners].map((listener) => listener(event, session)));
      };
      qa.endSession = () => emit("SIGNED_OUT", null);
      window.supabase = { createClient: (_url, _key, { auth: options }) => ({ auth: {
        async getSession() {
          if (sessionStorage.getItem(transientReadKey)) {
            sessionStorage.removeItem(transientReadKey);
            qa.transientReadErrors += 1;
            return { data: { session: null }, error: { name: "AuthRetryableFetchError", status: 503 } };
          }
          return { data: { session: readSession() }, error: null };
        },
        async setSession(tokens) {
          qa.saveCalls += 1;
          if (save === "hold") await new Promise((resolve) => { qa.finishSave = resolve; });
          if (save === "error" || tokens.access_token !== session.access_token || tokens.refresh_token !== session.refresh_token) {
            return { data: { session: null }, error: { message: "Could not save the synthetic session." } };
          }
          if (options.persistSession) localStorage.setItem(sessionKey, JSON.stringify(session));
          await emit("SIGNED_IN", session);
          return { data: { session }, error: null };
        },
        async refreshSession() {
          return { data: { session: readSession() }, error: null };
        },
        async signOut() {
          qa.signOutCalls += 1;
          localStorage.removeItem(sessionKey);
          await emit("SIGNED_OUT", null);
          return { error: null };
        },
        onAuthStateChange(listener) {
          listeners.add(listener);
          setTimeout(() => listener("INITIAL_SESSION", readSession()), 0);
          return { data: { subscription: { unsubscribe() { listeners.delete(listener); } } } };
        },
      } }) };
    })();`,
  }));
  await page.route("**/api/client-config", (route) => {
    if (route.request().method() === "POST") {
      calls.login += 1;
      expect(route.request().postDataJSON().email).toBe(user.email);
      return route.fulfill({ json: { ok: true, session } });
    }
    return route.fulfill({ json: { ok: true, url: "https://qa.supabase.co", anonKey: "qa-public-key" } });
  });
  await page.route("**/api/admin-users**", (route) => {
    expect(route.request().headers().authorization).toBe(`Bearer ${session.access_token}`);
    const isProfile = new URL(route.request().url()).searchParams.get("me") === "1";
    if (isProfile) {
      calls.profile += 1;
      if (calls.denyProfile) {
        return route.fulfill({ status: 401, json: { ok: false, reason: "You must be signed in." } });
      }
    }
    return route.fulfill({ json: isProfile ? { ok: true, user } : { ok: true, users: [user] } });
  });
  await page.route("**/api/app-state**", (route) => {
    const keys = new URL(route.request().url()).searchParams.get("keys") || "";
    return route.fulfill({ json: { ok: true, entries: {}, metadata: {}, absentKeys: keys.split(",").filter(Boolean) } });
  });
  await page.route("**/api/session-history?**", (route) => {
    expect(route.request().headers().authorization).toBe(`Bearer ${session.access_token}`);
    calls.history += 1;
    return route.fulfill({ status: 401, json: { ok: false, reason: historyError } });
  });
  return calls;
}

function loginButton(page) {
  return page.locator('#loginForm button[type="submit"]');
}

async function submitSignIn(page) {
  await page.goto("/?workspace=home", { waitUntil: "domcontentloaded" });
  await expect(page.locator("#loginScreen")).toBeVisible();
  await page.locator("#loginUsername").fill(user.email);
  await page.locator("#loginPassword").fill("synthetic-qa-password");
  await loginButton(page).click();
  await page.waitForFunction(() => window.__platformSessionQa?.saveCalls === 1);
}

async function expectSignedIn(page) {
  await expect(page.locator("#hubShell")).toBeVisible();
  await expect(page.locator("#loginScreen")).toBeHidden();
  expect(await page.evaluate(() => window.platformAuthStore.getCurrentUser()?.id)).toBe(user.id);
}

async function hasStoredSession(page) {
  return page.evaluate((key) => localStorage.getItem(key) !== null, sessionKey);
}

test("password login waits for local session persistence and restores the same account in a reopened tab", async ({ context, page }) => {
  const calls = await installAuthFixture(page, { save: "hold" });
  await submitSignIn(page);

  await expect(page.locator("#hubShell")).toBeHidden();
  await expect(loginButton(page)).toBeDisabled();
  expect(await page.evaluate(() => window.platformAuthStore.getCurrentUser())).toBeNull();
  expect(await hasStoredSession(page)).toBe(false);
  expect(calls.profile).toBe(0);

  await page.evaluate(() => window.__platformSessionQa.finishSave());
  await expectSignedIn(page);
  expect(await hasStoredSession(page)).toBe(true);

  await page.close();
  const reopened = await context.newPage();
  const reopenedCalls = await installAuthFixture(reopened);
  await reopened.goto("/?workspace=home", { waitUntil: "domcontentloaded" });
  await expectSignedIn(reopened);
  expect(calls.login).toBe(1);
  expect(reopenedCalls.login).toBe(0);
});

test("a resolved SDK save error keeps the login screen available", async ({ page }) => {
  const calls = await installAuthFixture(page, { save: "error" });
  await submitSignIn(page);

  await expect(loginButton(page)).toBeEnabled();
  await expect(page.locator("#loginScreen")).toBeVisible();
  await expect(page.locator("#hubShell")).toBeHidden();
  await expect(page.locator("#loginError.login-error")).toBeVisible();
  expect(await hasStoredSession(page)).toBe(false);
  expect(calls.profile).toBe(0);
});

test("an unrelated API 401 leaves the valid session intact", async ({ page }) => {
  const calls = await installAuthFixture(page);
  await submitSignIn(page);
  await expectSignedIn(page);

  const history = await page.evaluate(() => window.platformAuthStore.getSessionHistory("2026-11-30"));
  expect(history).toEqual({ ok: false, reason: historyError });
  expect(calls.history).toBeGreaterThan(0);
  await expectSignedIn(page);
  expect(await hasStoredSession(page)).toBe(true);
  expect(await page.evaluate(() => window.__platformSessionQa.signOutCalls)).toBe(0);

  await page.reload({ waitUntil: "domcontentloaded" });
  await expectSignedIn(page);
  expect(calls.login).toBe(1);
});

test("a transient SDK lookup error at startup preserves and restores the stored session", async ({ page }) => {
  const calls = await installAuthFixture(page);
  await submitSignIn(page);
  await expectSignedIn(page);
  expect(await hasStoredSession(page)).toBe(true);

  await page.evaluate((key) => sessionStorage.setItem(key, "1"), transientReadKey);
  await page.reload({ waitUntil: "domcontentloaded" });

  await expectSignedIn(page);
  expect(await page.evaluate(() => window.__platformSessionQa.transientReadErrors)).toBe(1);
  expect(await hasStoredSession(page)).toBe(true);
  expect(calls.login).toBe(1);
});

test("repeated profile 401 locks the shell while preserving the session for reverification", async ({ page }) => {
  const calls = await installAuthFixture(page);
  await submitSignIn(page);
  await expectSignedIn(page);

  const previousProfileCalls = calls.profile;
  calls.denyProfile = true;
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(page.locator("#loginError.login-error")).toBeVisible();
  await expect(page.locator("#loginScreen")).toBeVisible();
  await expect(page.locator("#hubShell")).toBeHidden();
  expect(calls.profile - previousProfileCalls).toBeGreaterThanOrEqual(2);
  expect(await page.evaluate(() => window.platformAuthStore.getAccessToken())).toBeNull();
  expect(await hasStoredSession(page)).toBe(true);
  expect(await page.evaluate(() => window.__platformSessionQa.signOutCalls)).toBe(0);

  calls.denyProfile = false;
  await page.reload({ waitUntil: "domcontentloaded" });
  await expectSignedIn(page);
  expect(calls.login).toBe(1);
});

test("an SDK sign-out event ends the stored session and keeps the shell locked after reload", async ({ page }) => {
  await installAuthFixture(page);
  await submitSignIn(page);
  await expectSignedIn(page);

  await page.evaluate(() => window.__platformSessionQa.endSession());
  await expect(page.locator("#loginScreen")).toBeVisible();
  await expect(page.locator("#hubShell")).toBeHidden();
  expect(await page.evaluate(() => window.__platformSessionQa.signOutCalls)).toBe(0);
  expect(await hasStoredSession(page)).toBe(false);

  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(loginButton(page)).toBeEnabled();
  await expect(page.locator("#loginScreen")).toBeVisible();
  await expect(page.locator("#hubShell")).toBeHidden();
});
