import { expect, test } from "@playwright/test";
import { clickScoutingWorkspace } from "./helpers/scouting-workspace-navigation.mjs";

const stagingBackend = "https://pokrksgempkuraueglpu.supabase.co";
const workspaceHubKey = "football-workspace-hub-v3";
const productionOrigins = new Set([
  "https://footballscience.xyz",
  "https://bustidorxevacosqhkcz.supabase.co",
]);

function requiredEnv(name) {
  const value = String(process.env[name] || "").trim();
  if (!value) throw new Error(`${name} is required.`);
  return value;
}

test("versioned Scouting Preview never downloads the legacy database", async ({ page, context, baseURL }) => {
  const preview = new URL(requiredEnv("SCOUTING_PREVIEW_BASE_URL"));
  const expectedSha = requiredEnv("SCOUTING_PREVIEW_EXPECTED_SHA");
  const oidcToken = requiredEnv("SCOUTING_PREVIEW_OIDC_TOKEN");
  const username = requiredEnv("STAGING_QA_USERNAME");
  const password = requiredEnv("STAGING_QA_PASSWORD");
  expect(baseURL).toBe(preview.origin);
  expect(preview.hostname).toMatch(/^footballscience-[a-z0-9]+-makattack\.vercel\.app$/);
  expect(expectedSha).toMatch(/^[a-f0-9]{40}$/);

  const requestedUrls = [];
  const scoutingResponses = [];
  await context.route("**/*", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const method = request.method();
    requestedUrls.push(url.href);
    if (productionOrigins.has(url.origin)) return route.abort("blockedbyclient");
    if (url.origin === preview.origin) {
      if (!["GET", "HEAD", "OPTIONS"].includes(method)) return route.abort("blockedbyclient");
      return route.continue({
        headers: {
          ...(await request.allHeaders()),
          "x-vercel-trusted-oidc-idp-token": oidcToken,
        },
      });
    }
    if (url.origin === stagingBackend) {
      const authRequest = url.pathname.startsWith("/auth/v1/");
      if (!["GET", "HEAD", "OPTIONS"].includes(method) && !authRequest) return route.abort("blockedbyclient");
    } else if (!["GET", "HEAD", "OPTIONS"].includes(method)) {
      return route.abort("blockedbyclient");
    }
    return route.continue();
  });
  await context.routeWebSocket("**/*", (socket) => socket.close());
  page.on("response", (response) => {
    if (response.url().includes("/api/scouting")) {
      scoutingResponses.push({ url: response.url(), status: response.status() });
    }
  });

  await page.goto("/?workspace=scouting", { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.platformAuthStore?.getSupabaseClient?.());
  const login = await page.request.post(new URL("/api/client-config", preview).href, {
    headers: { "x-vercel-trusted-oidc-idp-token": oidcToken },
    data: { email: username, password },
  });
  const loginPayload = await login.json().catch(() => ({}));
  expect(login.ok(), loginPayload?.reason || "Preview login failed.").toBe(true);
  expect(loginPayload.session?.access_token).toBeTruthy();
  const sessionResult = await page.evaluate(async (session) => {
    const { error } = await window.platformAuthStore.getSupabaseClient().auth.setSession(session);
    return error?.message || "ok";
  }, loginPayload.session);
  expect(sessionResult).toBe("ok");
  await page.evaluate((key) => {
    window.localStorage.setItem(key, JSON.stringify({
      activeWorkspaceId: "scouting",
      workspaceAccess: {
        home: { view: ["admin", "coach"], edit: ["admin", "coach"] },
        scouting: { view: ["admin", "coach"], edit: ["admin", "coach"] },
      },
    }));
  }, workspaceHubKey);

  await page.goto("/?workspace=scouting", { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.__footballScienceAppReady === true);
  await expect(page.locator("#hubShell")).toBeVisible();

  const identity = await page.evaluate(async () => {
    const token = await window.platformAuthStore.getAccessToken();
    const [configResponse, statusResponse] = await Promise.all([
      fetch("/api/client-config", { cache: "no-store" }),
      fetch("/api/scouting?action=status", {
        cache: "no-store",
        headers: { Authorization: `Bearer ${token}` },
      }),
    ]);
    return {
      configStatus: configResponse.status,
      config: await configResponse.json(),
      statusCode: statusResponse.status,
      status: await statusResponse.json(),
    };
  });
  expect(identity.configStatus).toBe(200);
  expect(identity.config.buildId).toBe(expectedSha);
  expect(new URL(identity.config.url).origin).toBe(stagingBackend);
  expect(identity.statusCode, JSON.stringify(identity.status)).toBe(200);
  expect(identity.status.dataset).toMatchObject({ readMode: "versioned", rowCount: 24_351, metricCount: 100 });

  await page.locator("button[data-dashboard-news-dismiss], button[data-dashboard-tutorial-never], button[data-dashboard-modal-close]").first().click({ force: true, timeout: 1_000 }).catch(() => {});
  if (!(await page.locator('[data-workspace-view="scouting"].is-active').isVisible())) {
    await expect(page.getByRole("navigation", { name: "Platform sections" })).toBeVisible();
    await clickScoutingWorkspace(page);
  }
  await expect(page.locator('[data-workspace-view="scouting"].is-active')).toBeVisible();

  await page.locator('.scouting-tab[data-scouting-tab="database"]').click();
  await page.locator("[data-scouting-load-database], [data-scouting-retry-database]").first().click({ timeout: 2_000 }).catch(() => {});
  await page.waitForFunction(() => {
    const workspace = document.querySelector('[data-workspace-view="scouting"].is-active');
    const row = workspace?.querySelector('[data-scouting-record-grid] [data-open-scouting-record]');
    return Boolean(row && !row.disabled && !workspace.querySelector('.scouting-database-loader, .scouting-database-progress'));
  }, null, { timeout: 45_000 });

  const initial = await page.evaluate(() => {
    const database = window.__footballScienceScoutingDatabase || {};
    return {
      source: database.source || "",
      records: Array.isArray(database.records) ? database.records.length : 0,
      total: Number(database.page?.total || 0),
    };
  });
  expect(initial.source).toBe("api");
  expect(initial.records).toBeGreaterThan(0);
  expect(initial.records).toBeLessThanOrEqual(50);
  expect(initial.total).toBe(24_351);

  const search = page.locator('[data-scouting-database-search-form] input[name="query"]');
  const revision = await page.locator(".scouting-database-panel").getAttribute("data-scouting-refresh-revision");
  await search.fill("Sheridan");
  await search.press("Enter");
  await page.waitForFunction((previous) => {
    const panel = document.querySelector(".scouting-database-panel");
    return panel?.getAttribute("aria-busy") !== "true"
      && Number(panel?.dataset.scoutingRefreshRevision || 0) > Number(previous || 0);
  }, revision, { timeout: 20_000 });
  const firstRow = page.locator('[data-scouting-record-grid] [data-open-scouting-record]').first();
  await expect(firstRow).toContainText(/Sheridan/i);
  await firstRow.click();
  await expect(page.locator("[data-scouting-profile-modal]")).toBeVisible();

  await page.setViewportSize({ width: 390, height: 844 });
  const widths = await page.evaluate(() => ({
    viewport: window.innerWidth,
    body: document.body.scrollWidth,
    document: document.documentElement.scrollWidth,
  }));
  expect(widths.body).toBeLessThanOrEqual(widths.viewport + 1);
  expect(widths.document).toBeLessThanOrEqual(widths.viewport + 1);
  expect(requestedUrls.filter((url) => /scouting-import-data\.js(?:\?|$)/.test(url))).toHaveLength(0);
  expect(scoutingResponses.length).toBeGreaterThanOrEqual(3);
  expect(scoutingResponses.every((entry) => entry.status === 200)).toBe(true);
});
