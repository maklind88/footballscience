import { test, expect } from "@playwright/test";

test.use({ serviceWorkers: "block" });

const email = "staff@example.test";
const code = "01234567";
const password = "Synthetic QA passphrase!";
const ticket = "synthetic-qa-ticket";
const field = (page, suffix) => page.locator("#forgotPassword" + suffix);

// Use the normal sign-in shell. No external network, real account or mail service.
async function start(page, baseURL, query = "", beforeReady) {
  const origin = new URL(baseURL).origin;
  const api = { requests: [], logins: 0, failures: [], errors: [], logs: [] };
  let resume;
  const loading = beforeReady && new Promise(resolve => { resume = resolve; });
  page.on("pageerror", error => api.errors.push(error.message));
  page.on("console", entry => api.logs.push(entry.text()));
  await page.addInitScript(() => { window.__footballScienceQaForceCentralState = true; });
  await page.route("**/*", async route => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.pathname.includes("/npm/@supabase/supabase-js@2/")) {
      return route.fulfill({ contentType: "text/javascript", body: `window.supabase = {
        createClient: () => ({ auth: {
          getSession: async () => ({ data: { session: null } }),
          onAuthStateChange() {}
        } })
      };` });
    }
    if (url.origin !== origin) return route.abort();
    if (loading && url.pathname.endsWith("/staff-password-recovery.mjs")) {
      await loading;
      return route.continue();
    }
    if (url.pathname === "/api/client-config") {
      if (req.method() === "POST") {
        api.logins++;
        return route.fulfill({ status: 401, json: { ok: false, reason: "Invalid login credentials." } });
      }
      return route.fulfill({ json: { ok: true, url: "https://synthetic.example.test", anonKey: "synthetic" } });
    }
    if (url.pathname === "/api/send-reset") {
      expect(req.method()).toBe("POST");
      expect(req.headers().authorization).toBeUndefined();
      expect(req.headers().referer).toBeUndefined();
      expect(url.search).toBe("");
      const data = req.postDataJSON();
      api.requests.push(data);
      if (api.hold) await api.hold;
      if (api.failures.length) {
        return route.fulfill({ status: api.failures.shift(), json: { ok: false, reason: "Private server details" } });
      }
      return route.fulfill({ json: data.action === "verify" ? { ok: true, ticket } : { ok: true } });
    }
    return req.method() === "GET" && !url.pathname.startsWith("/api/") ? route.continue() : route.abort();
  });
  await page.goto("/" + query, { waitUntil: "domcontentloaded" });
  await expect(page.locator("#loginScreen")).toBeVisible();
  if (beforeReady) {
    try { await beforeReady(); } finally { resume(); }
  }
  await expect(field(page, "Form")).toHaveAttribute("data-ready", "true");
  return api;
}

async function noStoredSecrets(page, api) {
  const persisted = await page.evaluate(() => JSON.stringify({
    local: { ...localStorage }, session: { ...sessionStorage }, state: history.state,
    url: location.href, cookie: document.cookie, html: document.documentElement.outerHTML,
  }));
  for (const value of [code, password, ticket]) {
    expect(persisted.includes(value)).toBe(false);
    expect(api.logs.some(line => line.includes(value))).toBe(false);
  }
  expect(api.errors).toEqual([]);
}

test("Staff reset uses the email, an eight-digit code and an in-memory ticket, then returns to normal sign-in", async ({ page, baseURL }) => {
  const api = await start(page, baseURL);
  const username = page.locator("#loginUsername");
  await username.fill(email);
  await field(page, "Toggle").click();
  await expect(page.locator("#loginForm")).toBeHidden();
  await expect(field(page, "Identifier")).toBeFocused();
  await expect(field(page, "Identifier")).toHaveValue(email);
  await field(page, "Identifier").press("Enter");
  const otp = field(page, "Code");
  await expect(otp).toBeFocused();
  await expect(otp).toHaveAttribute("autocomplete", "one-time-code");
  await expect(field(page, "Summary")).toContainText("15 minutes");
  await page.keyboard.insertText("0123 4567");
  await expect(otp).toHaveValue(code);
  await expect(page.locator(".recovery-digits span")).toHaveCount(8);
  await otp.press("Enter");
  const next = field(page, "New");
  const repeat = field(page, "Confirm");
  await expect(next).toBeFocused();
  await expect(otp).toHaveValue("");
  await next.fill("short");
  await next.press("Enter");
  await expect(field(page, "Message")).toContainText("12–72");
  await next.fill("å".repeat(37));
  await next.press("Enter");
  await expect(field(page, "Message")).toContainText("shorter");
  await next.fill("x".repeat(73));
  await next.press("Enter");
  await expect(field(page, "Message")).toContainText("12–72");
  await next.fill(" " + password);
  await next.press("Enter");
  await expect(field(page, "Message")).toContainText("spaces");
  await next.fill(password);
  await repeat.fill("different");
  await expect(field(page, "Match")).toContainText("don’t match");
  await repeat.press("Enter");
  await expect(repeat).toBeFocused();
  await repeat.fill(password);
  await expect(field(page, "Match")).toContainText("Passwords match");
  await page.getByRole("button", { name: "Show new password" }).click();
  await expect(next).toHaveAttribute("type", "text");
  await expect(repeat).toHaveAttribute("type", "password");
  await page.getByRole("button", { name: "Hide new password" }).click();
  await expect(next).toHaveAttribute("type", "password");
  await noStoredSecrets(page, api);
  await repeat.press("Enter");
  await expect(field(page, "Title")).toHaveText("Password updated");
  expect(api.requests).toEqual([
    { action: "request", email }, { action: "verify", email, code }, { action: "complete", ticket, password },
  ]);
  for (const input of [next, repeat, otp]) await expect(input).toHaveValue("");
  expect(api.logins).toBe(0);
  await page.getByRole("button", { name: "Back to sign in" }).click();
  await expect(username).toHaveValue(email);
  await expect(page.locator("#loginPassword")).toBeFocused();
  await noStoredSecrets(page, api);
  await page.locator("#loginPassword").fill("synthetic");
  await page.locator('#loginForm button[type="submit"]').click();
  await expect(page.locator("#loginError")).toContainText("Invalid login credentials");
  expect(api.logins).toBe(1);
});

test("An admin-issued code opens directly on mobile without sending mail and an expired ticket clears both passwords", async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.addInitScript(() => localStorage.setItem("football-platform-theme-mode-v1", "dark"));
  const api = await start(page, baseURL, "?recovery=code");
  await expect(field(page, "Identifier")).toBeVisible();
  await expect(field(page, "Code")).toBeVisible();
  expect(api.requests).toHaveLength(0);
  await field(page, "Identifier").fill(email);
  await field(page, "Code").pressSequentially(code);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await field(page, "Code").press("Enter");
  await expect(field(page, "New")).toBeVisible();
  expect(api.requests).toEqual([{ action: "verify", email, code }]);
  api.failures.push(410);
  await field(page, "New").fill(password);
  await field(page, "Confirm").fill(password);
  await field(page, "Submit").click();
  await expect(field(page, "Expired")).toBeVisible();
  await expect(field(page, "New")).toHaveValue("");
  await expect(field(page, "Confirm")).toHaveValue("");
  await page.getByRole("button", { name: "Request a new code" }).click();
  await expect(field(page, "Identifier")).toBeFocused();
  await expect(field(page, "Identifier")).toHaveValue(email);
  await page.keyboard.press("Escape");
  await expect(page.locator("#loginForm")).toBeVisible();
  await noStoredSecrets(page, api);
});

test("Retry, resend, change email and offline states never expose account existence or raw server errors", async ({ page, baseURL, context }) => {
  const api = await start(page, baseURL);
  await field(page, "Toggle").click();
  await field(page, "Existing").click();
  const otp = field(page, "Code");
  const status = field(page, "Message");
  await field(page, "Identifier").fill("not-an-email");
  await field(page, "Submit").click();
  await expect(status).toContainText("valid email");
  await field(page, "Identifier").fill(email);
  await otp.fill("0012");
  await otp.press("Enter");
  await expect(status).toContainText("8 digits");
  await context.setOffline(true);
  await expect(status).toContainText("offline");
  await field(page, "Resend").click();
  expect(api.requests).toHaveLength(0);
  await context.setOffline(false);
  await expect(status).toBeEmpty();
  api.failures.push(400, 429);
  await otp.fill(code);
  await otp.press("Enter");
  await expect(status).toContainText("incorrect or expired");
  await expect(otp).toBeFocused();
  await field(page, "Resend").click();
  await expect(status).toContainText("Too many attempts");
  await field(page, "Resend").click();
  await expect(status).toContainText("New code requested");
  await expect(otp).toHaveValue("");
  await expect(field(page, "Summary")).toContainText("If " + email);
  await field(page, "Change").click();
  await expect(field(page, "Identifier")).toHaveValue(email);
  expect(api.requests.map(call => call.action)).toEqual(["verify", "request", "request"]);
  await expect(field(page, "Form")).not.toContainText("Private server details");
  await noStoredSecrets(page, api);
});

test("A cancelled verification cannot open another recovery attempt or retain its code", async ({ page, baseURL }) => {
  const api = await start(page, baseURL);
  let release;
  api.hold = new Promise(resolve => { release = resolve; });
  await field(page, "Toggle").click();
  await field(page, "Existing").click();
  await field(page, "Identifier").fill(email);
  await field(page, "Code").fill(code);
  await field(page, "Code").press("Enter");
  await expect.poll(() => api.requests.length).toBe(1);
  await expect(field(page, "Submit")).toBeDisabled();
  await expect(field(page, "Resend")).toBeDisabled();
  await field(page, "Cancel").click();
  await field(page, "Toggle").click();
  release();
  await expect(field(page, "Identifier")).toHaveValue("");
  await expect(field(page, "Code")).toHaveValue("");
  await expect(field(page, "New")).toBeHidden();
  await expect(field(page, "Title")).toHaveText("Forgot password?");
  expect(api.requests).toHaveLength(1);
  await noStoredSecrets(page, api);
});

test("Early clicks and sign-in screen re-entry cannot reuse a verification or attach duplicate handlers", async ({ page, baseURL }) => {
  const toggle = field(page, "Toggle");
  const api = await start(page, baseURL, "", async () => {
    await expect(toggle).toBeDisabled();
    await toggle.evaluate(button => button.click());
    await expect(field(page, "Form")).toBeHidden();
    await expect(page.locator('#loginForm button[type="submit"]')).toBeEnabled();
  });
  await toggle.click();
  await field(page, "Existing").click();
  await field(page, "Identifier").fill(email);
  await field(page, "Code").fill(code);
  await field(page, "Code").press("Enter");
  await field(page, "New").fill(password);
  await page.evaluate(async () => {
    const screen = document.getElementById("loginScreen");
    screen.hidden = true;
    screen.hidden = false;
    const module = await import("/src/modules/auth/staff-password-recovery.mjs");
    module.mountStaffPasswordRecovery();
  });
  await expect(page.locator("#loginForm")).toBeVisible();
  for (const input of ["Identifier", "Code", "New"]) await expect(field(page, input)).toHaveValue("");
  await toggle.click();
  await field(page, "Identifier").fill(email);
  await field(page, "Submit").click();
  await expect(field(page, "Code")).toBeFocused();
  expect(api.requests).toEqual([{ action: "verify", email, code }, { action: "request", email }]);
  await noStoredSecrets(page, api);
});

test("Reused codes, rejected passwords and unconfirmed writes have distinct next steps without provider details", async ({ page, baseURL }) => {
  const api = await start(page, baseURL, "?recovery=code");
  const submit = field(page, "Submit");
  const title = field(page, "Title");
  const otp = field(page, "Code");
  const next = field(page, "New");
  const repeat = field(page, "Confirm");
  await field(page, "Identifier").fill(email);
  await otp.fill(code);
  api.failures.push(410);
  await submit.click();
  await expect(title).toHaveText("Code expired");
  for (const rejection of [409, 503]) {
    await submit.click();
    await expect(field(page, "Identifier")).toBeVisible();
    await submit.click();
    await otp.fill(code);
    await submit.click();
    await next.fill(password);
    await repeat.fill(password);
    if (rejection === 409) {
      api.failures.push(422);
      await submit.click();
      await expect(field(page, "Message")).toContainText("different password");
      await expect(field(page, "Form")).not.toContainText("Private server details");
    }
    api.failures.push(rejection);
    await submit.click();
    await expect(title).toHaveText(rejection === 409 ? "Password not accepted" : "Check your sign-in");
    await expect(field(page, "Form")).not.toContainText("Private server details");
    for (const input of [otp, next, repeat]) await expect(input).toHaveValue("");
  }
  await expect(field(page, "Summary")).toContainText("Try signing in");
  await submit.click();
  await expect(page.locator("#loginPassword")).toBeFocused();
  await noStoredSecrets(page, api);
});
