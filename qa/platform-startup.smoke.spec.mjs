import { expect, test } from "@playwright/test";
import { copyFile, cp, mkdir, readFile, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildStartupModules } from "../scripts/lib/build-startup-modules.mjs";
import { installSetPiecesCentralFixture } from "./helpers/set-pieces-central-fixture.mjs";

test.use({ serviceWorkers: "block" });

const origin = "https://startup.test";
const versionKey = "footballscience-build-version";
const publicAsset = /^\/(?:(?:src|assets)\/(?:[\w-]+\/)*)?[\w.-]+\.(?:m?js|css|png|svg|webp|woff2?|webmanifest)$/;

async function expectHome(page, build) {
  await page.waitForFunction(version => window.__assetVersion === version &&
    window.__footballScienceAppReady && window.footballScienceCentralState?.isHydrated() &&
    document.body.dataset.activeWorkspace === "home" && !document.body.classList.contains("is-booting"), build);
  await expect(page.locator("#hubShell")).toBeVisible();
  await expect(page.locator("#loginScreen")).toBeHidden();
}

async function prepareStartup(page) {
  // A non-local origin exercises version checks. Only the fixture and public files on disk can respond.
  const assets = [];
  let documents = 0;
  await page.route("**/*", route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin !== origin || request.method() !== "GET") return route.abort();
    if (url.pathname === "/") {
      documents++;
      return route.fulfill({ path: fileURLToPath(new URL("../index.html", import.meta.url)) });
    }
    if (!publicAsset.test(url.pathname)) return route.abort();
    assets.push(url);
    return route.fulfill({ path: fileURLToPath(new URL(".." + url.pathname, import.meta.url)) });
  });
  await installSetPiecesCentralFixture(page);
  await page.addInitScript(key => {
    if (!localStorage.getItem(key)) localStorage.setItem(key, "dpl_PreviousStartupVersion");
  }, versionKey);

  return { assets, documents: () => documents };
}

test("One signed-in start per build, with preload while the profile is checked and no duplicate styles", async ({ page }) => {
  const { assets, documents } = await prepareStartup(page);
  await page.addInitScript(() => {
    window.initialShellChecks = [];
    window.addEventListener("platform:user-change", event => {
      if (!event.detail?.initialShell) return;
      window.initialShellChecks.push({
        bound: window.__footballScienceAppReady,
        user: event.detail.user === window.platformSession,
        nav: !!document.querySelector("#workspaceList button:not([disabled])"),
        visible: !document.getElementById("hubShell").hidden && !document.body.classList.contains("is-booting"),
      });
    });
  });
  let buildId = "dpl_CurrentStartupVersion";
  let configReads = 0;
  await page.route("**/api/client-config*", route => {
    configReads++;
    return route.fulfill({ json: { ok: true, buildId, url: "https://qa.supabase.co",
      anonKey: "qa-public-key", hasServiceRoleKey: true } });
  });

  let releaseStyles;
  const styleGate = new Promise(resolve => { releaseStyles = resolve; });
  await page.route("**/styles.css", async route => {
    await styleGate;
    await route.fallback();
  });

  let release;
  let checkingProfile = false;
  let styles;
  const gate = new Promise(resolve => { release = resolve; });
  await page.route("**/api/admin-users?me=1", async route => {
    checkingProfile = true;
    await gate;
    await route.fallback();
  });
  const runtimeVersions = () => assets.filter(url => url.pathname === "/app-runtime.js").map(url => url.searchParams.get("v"));
  try {
    await page.goto(origin + "/?workspace=home", { waitUntil: "commit" });
    await expect.poll(() => configReads).toBe(1);
    expect(checkingProfile).toBe(false);
    releaseStyles();
    await expect.poll(() => checkingProfile && runtimeVersions()).toEqual([buildId]);
    await expect(page.locator(".platform-boot-screen")).toBeVisible();
    await expect(page.locator("#hubShell")).toBeHidden();
    styles = await page.locator('head link[rel="stylesheet"][id]').evaluateAll(
      links => links.map(link => new URL(link.href).pathname));
    expect(await page.evaluate(() => Boolean(window.__footballScienceAppReady || window.footballScienceDataSafety))).toBe(false);
  } finally {
    releaseStyles();
    release();
  }

  await expectHome(page, buildId);
  expect(await page.evaluate(() => window.initialShellChecks)).toEqual([
    { bound: true, user: true, nav: true, visible: true },
  ]);
  expect(documents()).toBe(1);
  expect(configReads).toBe(1);
  expect(runtimeVersions()).toEqual([buildId]);
  expect(assets.some(url => url.pathname === "/src/modules/game-simulator/index.mjs")).toBe(false);
  expect(assets.filter(url => /\/(idp-actions|medical-field-editor|timeline\.clip-classification)\./.test(url.pathname))).toEqual([]);
  expect(styles).toEqual(expect.arrayContaining(["/styles.css", "/platform-navigation.css"]));
  for (const path of styles) {
    expect(assets.filter(url => url.pathname === path), path).toHaveLength(1);
  }

  // Keep an active coding session intact, then pick up the deployment on the next check.
  buildId = "dpl_NewerStartupVersion";
  await page.evaluate(() => {
    document.documentElement.classList.add("is-video-analysis-fs-player-code-mode");
    document.dispatchEvent(new Event("visibilitychange", { bubbles: true }));
  });
  await expectHome(page, "dpl_CurrentStartupVersion");
  await page.evaluate(() => document.documentElement.classList.remove("is-video-analysis-fs-player-code-mode"));
  expect(configReads).toBe(1);
  expect(documents()).toBe(1);
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange", { bubbles: true })));
  await page.waitForURL(url => url.searchParams.get("_build") === buildId);
  await expectHome(page, buildId);
  expect(documents()).toBe(2);
  expect(configReads).toBe(3);
});

test("deployment checks wait for both native and workspace dialogs, even when a check is in flight", async ({ page }) => {
  const { documents } = await prepareStartup(page);
  let buildId = "dpl_Original";
  let reads = 0, release;
  const gate = new Promise(resolve => { release = resolve; });
  await page.route("**/api/client-config*", async route => {
    if (++reads === 2) await gate;
    await route.fulfill({ json: { ok: true, buildId, url: "https://qa.supabase.co",
      anonKey: "qa-public-key", hasServiceRoleKey: true } });
  });
  await page.goto(origin + "/?workspace=home");
  await expectHome(page, buildId);
  buildId = "dpl_Next";
  const check = () => page.evaluate(() => document.dispatchEvent(new Event("visibilitychange", { bubbles: true })));
  const response = page.waitForResponse("**/api/client-config*");
  try {
    await check();
    await expect.poll(() => reads).toBe(2);
    await page.evaluate(() => {
      const dialog = document.createElement("dialog");
      dialog.innerHTML = '<input aria-label="Test draft">';
      document.body.append(dialog);
      dialog.showModal();
    });
    await page.getByLabel("Test draft").fill("In progress");
  } finally {
    release();
  }
  await (await response).finished();
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  await expect(page.getByLabel("Test draft")).toBeFocused();
  await expect(page.getByLabel("Test draft")).toHaveValue("In progress");
  expect(await page.evaluate(key => localStorage.getItem(key), versionKey)).toBe("dpl_Original");
  await page.evaluate(() => {
    document.querySelector("dialog[open]").close();
    const overlay = document.createElement("section");
    overlay.className = "medical-modal-layer";
    overlay.innerHTML = '<section role="dialog" aria-modal="true"><input aria-label="Plan draft"></section>';
    document.body.append(overlay);
  });
  await page.getByLabel("Plan draft").fill("Draft");
  await check();
  await expect(page.getByLabel("Plan draft")).toHaveValue("Draft");
  expect(documents()).toBe(1);
  expect(reads).toBe(2);
  await page.evaluate(() => document.querySelector(".medical-modal-layer").remove());
  await page.evaluate(() => {
    const form = document.createElement("form");
    form.id = "work-in-progress";
    form.innerHTML = '<textarea aria-label="Unsubmitted text"></textarea><button type="button">Preview</button>';
    document.body.append(form);
  });
  await page.getByLabel("Unsubmitted text").fill("Still editing");
  await page.locator("#work-in-progress button").focus();
  await check();
  await expect(page.getByLabel("Unsubmitted text")).toHaveValue("Still editing");
  expect(reads).toBe(2);
  await page.evaluate(() => document.getElementById("work-in-progress").remove());
  await check();
  await page.waitForURL(url => url.searchParams.get("_build") === buildId);
  await expectHome(page, buildId);
  expect(documents()).toBe(2);
  expect(reads).toBe(4);
});

for (const workspace of ["medical-team", "schedule", "periodization"]) {
test(workspace + " stays open across deployments until the user returns to Home", async ({ page }) => {
  const { documents } = await prepareStartup(page);
  let reads = 0, release;
  const gate = new Promise(resolve => { release = resolve; });
  await page.route("**/api/client-config*", async route => {
    const count = ++reads;
    if (count === 2) await gate;
    await route.fulfill({ json: { ok: true, buildId: count === 1 ? "dpl_Original" : "dpl_Next",
      url: "https://qa.supabase.co", anonKey: "qa-public-key", hasServiceRoleKey: true } });
  });
  await page.goto(origin + "/?workspace=home");
  await expectHome(page, "dpl_Original");
  const check = () => page.evaluate(() => document.dispatchEvent(new Event("visibilitychange", { bubbles: true })));
  const response = page.waitForResponse("**/api/client-config*");
  try {
    await check();
    await expect.poll(() => reads).toBe(2);
    await page.locator('#workspaceList [data-open-workspace="' + workspace + '"]').click();
    await expect(page.locator("body")).toHaveAttribute("data-active-workspace", workspace);
  } finally {
    release();
  }
  await (await response).finished();
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  await check();
  await check();
  expect(await page.evaluate(key => localStorage.getItem(key), versionKey)).toBe("dpl_Original");
  expect(documents()).toBe(1);
  expect(reads).toBe(2);
  await page.locator('#workspaceList [data-open-workspace="home"]').click();
  await expectHome(page, "dpl_Original");
  await check();
  await page.waitForURL(url => url.searchParams.get("_build") === "dpl_Next");
  await expectHome(page, "dpl_Next");
  expect(documents()).toBe(2);
});

}

test("a config outage does not block session restore or turn a cached build into a reload", async ({ page }) => {
  const { documents } = await prepareStartup(page);
  await page.addInitScript(() => {
    localStorage.setItem("footballscience-client-config-v1", JSON.stringify({
      savedAt: Date.now(), url: "https://qa.supabase.co", anonKey: "qa-public-key", buildId: "dpl_CachedOnly",
    }));
  });
  let reads = 0;
  await page.route("**/api/client-config*", route => {
    reads++;
    return route.fulfill({ status: 503, json: { ok: false } });
  });
  await page.goto(origin + "/?workspace=home");
  await expect(page.locator("#hubShell")).toBeVisible();
  await expect(page.locator(".platform-boot-screen")).toBeHidden();
  expect(await page.evaluate(() => window.__assetVersion)).not.toBe("dpl_CachedOnly");
  expect(documents()).toBe(1);
  expect(reads).toBe(1);
});

test("only a matching build reuses public modules, including preload and deep imports", async ({ page }) => {
  const { assets, documents } = await prepareStartup(page);
  const buildId = "dpl_TestWithAssets";
  const modules = ["/src/core/workspace-runtime-composer.mjs", "/src/modules/platform/workspace-top-card.mjs"];
  const hash = "a".repeat(64);
  const files = Object.fromEntries(modules.map(path => [path, hash]));
  const preload = [...modules, modules[0], "/api/untrusted", "https://example.invalid/a.js", "__proto__"];
  let manifest = { buildId, files, preload };
  let retire = false;
  await page.route("**/platform-module-map.json", route => route.fulfill({ json: manifest }));
  await page.route("**/api/client-config*", route => route.fulfill({ json: {
    ok: true, buildId, url: "https://qa.supabase.co", anonKey: "qa-public-key", hasServiceRoleKey: true,
  } }));
  const suffix = ".fs-" + hash;
  await page.route("**/*" + suffix + ".mjs", route => {
    const path = new URL(route.request().url()).pathname;
    assets.push(new URL(route.request().url()));
    if (retire) return route.fulfill({ status: 404, body: "" });
    const file = path.replace(suffix, "");
    if (!modules.includes(file)) return route.abort();
    return route.fulfill({ path: fileURLToPath(new URL(".." + file, import.meta.url)) });
  });
  const start = async () => {
    assets.length = 0;
    await page.goto(origin + "/?workspace=home");
    await expectHome(page, buildId);
    return assets.filter(url => url.pathname.includes(suffix)).map(url => url.pathname);
  };
  expect((await start()).sort()).toEqual(modules.map(path => path.replace(".mjs", suffix + ".mjs")).sort());
  const earlyLinks = page.locator('link[rel=modulepreload][href*="' + suffix + '"]');
  await expect(earlyLinks).toHaveCount(2);
  await expect(page.locator('link[href*="untrusted"],link[href*="example.invalid"],link[href*="__proto__"]')).toHaveCount(0);
  expect(assets.filter(url => modules.includes(url.pathname))).toEqual([]);
  expect(assets.some(url => url.pathname === "/assets/football-science-logo.png")).toBe(false);
  manifest = { buildId: "dpl_Stale", files, preload };
  expect(await start()).toEqual([]);
  await expect(earlyLinks).toHaveCount(0);
  manifest = { buildId, files: { ...files, "/api/client-config": hash } };
  expect(await start()).toEqual([]);
  expect(documents()).toBe(3);

  manifest = { buildId, files };
  retire = true;
  expect((await start()).length).toBeGreaterThan(0);
  expect(documents()).toBe(5);
  expect(new URL(page.url()).searchParams.has("_plainModules")).toBe(false);
});

test("built entry points keep their public exports and the original-URL fallback", async ({ page }, info) => {
  const buildId = "dpl_QaStartupGroups";
  const root = info.outputPath("public");
  const source = fileURLToPath(new URL("../", import.meta.url));
  await cp(join(source, "src"), join(root, "src"), {
    recursive: true,
    filter: path => path !== join(source, "src/vendor") && !/\.(?:css|html|json)$/.test(path),
  });
  for (const name of ["app-runtime.js", "app.js"]) await copyFile(join(source, name), join(root, name));
  const manifest = await buildStartupModules(root, buildId);
  const { assets, documents } = await prepareStartup(page);
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.route("**/api/client-config*", route => route.fulfill({ json: {
    ok: true, buildId, url: "https://qa.supabase.co", anonKey: "qa-public-key", hasServiceRoleKey: true,
  } }));
  await page.route("**/platform-module-map.json", route => route.fulfill({ json: manifest }));
  const hashed = [];
  await page.route(/\/src\/.*\.fs-[a-f0-9]{64}\.m?js$/, route => {
    const path = new URL(route.request().url()).pathname;
    hashed.push(path);
    return route.fulfill({ path: join(root, path) });
  });
  const entries = ["admin/index", "exercise-library/index", "platform/coach-tools",
    "session-planner/session-planner-tactical-controller", "set-pieces-room/index", "presentation-mode/index"]
    .map(name => "/src/modules/" + name + ".mjs");
  const signatures = () => page.evaluate(async paths => Promise.all(paths.map(async path => {
    const module = await import(path);
    return Object.keys(module).sort().map(key => [key, typeof module[key]]);
  })), entries);
  await page.goto(origin + "/?workspace=home");
  await expectHome(page, buildId);
  expect(documents()).toBe(1);
  const grouped = await signatures();
  for (const path of ["/src/modules/idp/idp-actions.mjs", "/src/modules/medical/medical-field-editor.mjs"]) {
    expect(manifest.files[path]).toMatch(/^[a-f0-9]{64}$/);
    expect(manifest.preload).not.toContain(path);
    const alias = path.replace(".mjs", ".fs-" + manifest.files[path] + ".mjs");
    expect(hashed).not.toContain(alias);
    await page.evaluate(path => import(path).then(() => true), path);
    expect(hashed.filter(file => file === alias)).toHaveLength(1);
  }
  for (const entry of entries) {
    const alias = entry.replace(".mjs", ".fs-" + manifest.files[entry] + ".mjs");
    expect(hashed.filter(path => path === alias), entry).toHaveLength(1);
  }
  expect(hashed.some(path => path.startsWith("/src/modules/leaderboard/"))).toBe(false);
  const presentation = Object.keys(manifest.files).filter(path => path.startsWith("/src/modules/presentation-mode/"));
  expect(presentation).toContain("/src/modules/presentation-mode/presentation-mode-controller.mjs");
  expect(presentation).not.toContain("/src/modules/presentation-mode/presentation-audience.mjs");
  expect(assets.some(url => presentation.includes(url.pathname))).toBe(false);
  expect(hashed.filter(path => path.startsWith("/src/modules/presentation-mode/")).sort())
    .toEqual(presentation.map(path => path.replace(/(\.m?js)$/, ".fs-" + manifest.files[path] + "$1")).sort());
  const members = ["admin-access-renderer", "coach-search", "exercise-library-ui-state",
    "session-planner-tactical-transform-helpers", "board-clipboard"];
  for (const name of members) {
    expect([...hashed, ...assets.map(url => url.pathname)].some(path => path.includes("/" + name + ".")), name).toBe(false);
  }
  const incidentScripts = [...hashed, ...assets.map(url => url.pathname)].filter(path =>
    /\/(?:admin-incidents|staff-incident-priority)\..*mjs$/.test(path));
  expect(incidentScripts).toEqual([]);
  await page.getByRole("combobox", { name: "Search Football Science" }).fill("Schedule");
  await expect(page.locator("#coachSearchResults")).toContainText("Schedule");
  hashed.length = 0;
  await page.goto(origin + "/?workspace=home&_plainModules=1");
  await expectHome(page, buildId);
  expect(await signatures()).toEqual(grouped);
  expect(hashed).toEqual([]);
  expect(errors).toEqual([]);
});

test("a warm presentation reuses public scripts and refreshes only the changed dependency", async ({ page }, info) => {
  // Real HTTP is required here. Playwright route interception disables browser caching.
  const folder = "/src/modules/presentation-mode/";
  const config = JSON.parse(await readFile(new URL("../vercel.json", import.meta.url), "utf8"));
  const programs = new Map();
  async function build(id) {
    const root = info.outputPath(id);
    await mkdir(join(root, folder), { recursive: true });
    await writeFile(join(root, "app-runtime.js"), 'import ".' + folder + 'index.mjs";');
    await writeFile(join(root, folder, "index.mjs"), 'export { value } from "./theme.mjs";');
    await writeFile(join(root, folder, "theme.mjs"), 'export const value = "' + id + '";');
    const { files } = await buildStartupModules(root, id);
    const imports = {};
    for (const [path, hash] of Object.entries(files)) {
      const alias = path.replace(".mjs", ".fs-" + hash + ".mjs");
      imports[path] = alias;
      programs.set(alias, await readFile(join(root, alias)));
    }
    return imports;
  }
  const first = await build("first"), second = await build("second");
  const requests = [];
  let imports = first;
  const server = createServer((req, res) => {
    const path = new URL(req.url, "http://127.0.0.1").pathname;
    if (path === "/") {
      res.writeHead(200, { "Content-Type": "text/html", "Cache-Control": "no-store" });
      return res.end('<script type="importmap">' + JSON.stringify({ imports }) + '</script>' +
        '<script type="module">import { value } from "' + folder + 'index.mjs";document.title=value;</script>');
    }
    if (!programs.has(path)) return res.writeHead(404).end();
    requests.push(path);
    const cache = config.headers.filter(rule => new RegExp("^" + rule.source + "$").test(path))
      .flatMap(rule => rule.headers).find(header => header.key === "Cache-Control");
    res.writeHead(200, { "Content-Type": "text/javascript", "Cache-Control": cache?.value || "no-store" });
    res.end(programs.get(path));
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  try {
    for (const [phase, map, title, expected] of [
      ["cold", first, "first", Object.values(first)], ["warm", first, "first", []],
      ["updated", second, "second", [second[folder + "theme.mjs"]]], ["rollback", first, "first", []],
    ]) {
      imports = map;
      requests.length = 0;
      await page.goto("http://127.0.0.1:" + server.address().port + "/?" + phase);
      await expect(page).toHaveTitle(title);
      expect(requests.sort(), phase).toEqual(expected.sort());
    }
  } finally { server.close(); }
});
