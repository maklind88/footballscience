import { midnattColor } from "./helpers/midnatt-colors.mjs";
import { expect, test } from "@playwright/test";
import { enableSelectablePlatformTheme } from "./helpers/selectable-platform-theme.mjs";
import { installSetPiecesCentralFixture, setPiecesKey } from "./helpers/set-pieces-central-fixture.mjs";

const workspaces = [
  ["medical-team", "Medical Room", ".medical-header-dates button"],
  ["home", "Home"],
  ["schedule", "Schedule", "#scheduleTodayButton"],
  ["periodization", "Periodization", "#periodizationMonthSelect"],
  ["session-planner", "Session Planner", ".session-date-strip button"],
  ["player-profiles", "Squad Room", "[data-player-profile-new-open]"],
  ["idp", "Player Development"],
  ["analysis-room", "Analysis Room", ".analysis-room-tabs button"],
  ["set-pieces-room", "Set Pieces Room", '[data-set-piece-action="edit-mode"]'],
  ["game-model", "Game Model", "[data-gm-view]"],
  ["performance-room", "Performance Room", ".pr-next-match"],
  ["scouting", "Scouting", ".scouting-settings-menu summary"],
  ["gameplan", "Gameplan", "[data-gameplan-open-select]"],
  ["transfer-room", "Transfer Room", ".transfer-room-tabs button"],
  ["staff", "Team"],
  ["admin", "Access & Users", ".admin-settings-nav button"],
  ["my-profile", "Profile"],
  ["settings", "Settings"],
];

const scheduleKey = "football-schedule-v1";
const matchDate = "2026-12-12";
const schedule = JSON.stringify({
  importVersion: "ncc-2026-numbers-v1",
  selectedDate: "2026-12-04",
  selectedYear: 2026,
  selectedMonthIndex: 11,
  events: [{ id: "qa-workspace-card-match", date: matchDate, type: "match", title: "Riverside FC" }],
});

async function measureHeader(page) {
  return page.evaluate(() => {
    const card = document.querySelector(".workspace-view.is-active .workspace-top-card");
    if (!card) return null;
    const bounds = card.getBoundingClientRect();
    const style = getComputedStyle(card);
    const centerY = (box) => box.top + box.height / 2;
    const contains = (box) => box.width > 0 && box.height > 0
      && box.left >= bounds.left - 1 && box.right <= bounds.right + 1
      && box.top >= bounds.top - 1 && box.bottom <= bounds.bottom + 1;
    const identity = card.querySelector(".workspace-top-card__identity");
    const identityBox = identity.getBoundingClientRect();
    // A narrow heading can paint beyond its box. Check the visible text as well as its container.
    const clubBoxes = [...identity.querySelectorAll("h1, .workspace-top-card__mark, .workspace-top-card__club")]
      .flatMap(element => {
        const box = element.getBoundingClientRect();
        if (element.matches(".workspace-top-card__mark") || getComputedStyle(element).overflowX !== "visible") return [box];
        const text = document.createRange();
        text.selectNodeContents(element);
        return [box, ...text.getClientRects()];
      });
    const actions = card.querySelector(":scope > .workspace-top-card__actions");
    const actionsBox = actions?.getBoundingClientRect();
    const tools = ["#homeNotifications", "#platformChatDock"].map(selector => card.querySelector(selector));
    const search = card.querySelector("#coachSearch");
    if (search) tools.push(search.parentElement);
    if (!tools.every(Boolean)) return null;
    const toolBoxes = tools.map(tool => tool.getBoundingClientRect());
    const toolsStart = card.querySelector(".platform-masthead");
    const rightBoundary = (getComputedStyle(toolsStart).display === "contents"
      ? toolsStart.querySelector(".platform-masthead-actions") : toolsStart).getBoundingClientRect().left;
    const separated = (a, b) => a.right <= b.left + 1 || b.right <= a.left + 1
      || a.bottom <= b.top + 1 || b.bottom <= a.top + 1;
    const weekNavigation = card.querySelector(".medical-header-dates, .session-date-controls");
    const weekButton = weekNavigation?.querySelector("button");
    const weekButtonStyle = weekButton && getComputedStyle(weekButton);
    const controls = "button, summary, select, input:not([type=hidden])";
    const controlElements = [
      ...(actions?.matches(controls) ? [actions] : []),
      ...(actions?.querySelectorAll(controls) ?? []),
    ];
    const visibleControls = controlElements
      .filter((control) => control.checkVisibility({ visibilityProperty: true }))
      .map((control) => ({
        label: control.getAttribute("aria-label") || control.textContent.trim(),
        bounds: control.getBoundingClientRect(),
      }));
    return {
      x: bounds.x,
      y: bounds.y,
      width: bounds.width,
      height: bounds.height,
      surface: {
        background: style.backgroundColor,
        border: style.border,
        padding: style.padding,
      },
      weekNavigation: weekButtonStyle ? {
        width: weekNavigation.getBoundingClientRect().width,
        button: {
          width: weekButtonStyle.width,
          height: weekButtonStyle.height,
          background: weekButtonStyle.backgroundColor,
          border: weekButtonStyle.border,
          radius: weekButtonStyle.borderRadius,
        },
      } : null,
      identityInside: contains(identityBox) && clubBoxes.every(contains),
      controlsInside: visibleControls.every((control) => contains(control.bounds)),
      toolsInside: toolBoxes.every(contains),
      toolsClear: toolBoxes.every((box, index) =>
        clubBoxes.every(club => separated(box, club)) && toolBoxes.slice(index + 1).every(other => separated(box, other))
        && visibleControls.every(control => separated(box, control.bounds))),
      offCenterControls: visibleControls.filter((control) => Math.abs(centerY(control.bounds) - centerY(bounds)) > 1)
        .map((control) => ({ label: control.label, offset: centerY(control.bounds) - centerY(bounds) })),
      identityCenter: centerY(identityBox) - centerY(bounds),
      actions: actionsBox?.width > 0 && actionsBox.height > 0 ? {
        inside: contains(actionsBox),
        separated: identityBox.right <= actionsBox.left + 1,
        rightInset: rightBoundary - actionsBox.right,
        rightmostControlInset: visibleControls.length
          ? rightBoundary - Math.max(...visibleControls.map((control) => control.bounds.right))
          : null,
        center: centerY(actionsBox) - centerY(bounds),
      } : null,
    };
  });
}

for (const [mode, width] of [["light", 1418], ["dark", 1024], ["dark", 390]]) {
  test(`Workspace top cards show the club and fit at ${width}px in ${mode} mode`, async ({ page, baseURL }) => {
    test.setTimeout(140_000);
    const origin = new URL(baseURL).origin;
    await page.setViewportSize({ width, height: 780 });
    await page.clock.setFixedTime(new Date("2026-12-04T16:00:00Z"));
    await page.route("**/*", (route) => {
      const request = route.request();
      const url = new URL(request.url());
      return url.origin === origin && request.method() === "GET" && !url.pathname.startsWith("/api/")
        ? route.continue() : route.abort();
    });
    const fixture = await installSetPiecesCentralFixture(page);
    await page.route("**/api/admin-users**", (route) => {
      const profile = new URL(route.request().url()).searchParams.get("me") === "1";
      return route.fulfill({ json: profile
        ? { ok: true, user: fixture.actor, canPreviewWorkspaces: true }
        : { ok: true, users: [fixture.actor], roles: ["admin", "coach"] } });
    });
    await page.route("**/api/team-seasons", (route) => route.fulfill({ json: {
      ok: true,
      team: { id: "423faaf2-9a7a-4892-a851-b37516d24387", name: "North Carolina Courage" },
      seasons: [],
      canCreate: true,
    } }));
    await page.route("**/api/app-state**", (route) => {
      if (route.request().method() !== "GET") return route.fallback();
      return route.fulfill({ json: {
        ok: true,
        entries: { [scheduleKey]: schedule, [setPiecesKey]: JSON.stringify(fixture.state) },
        metadata: {
          [scheduleKey]: { revision: 2, organizationId: "set-pieces-org", moduleId: "schedule" },
          [setPiecesKey]: { revision: fixture.revision, organizationId: "set-pieces-org", moduleId: "set-pieces-room" },
        },
      } });
    });
    await enableSelectablePlatformTheme(page);
    await page.addInitScript((mode) => {
      localStorage.setItem("football-platform-theme-mode-v1", mode);
      localStorage.setItem("footballscience-install-app-prefs-v1", JSON.stringify({ dismissedAt: "2026-12-04T16:00:00Z" }));
    }, mode);

    const desktop = width >= 1024;
    const [firstWorkspace] = workspaces[0];
    await page.goto(`/?workspace=${firstWorkspace}`, { waitUntil: "domcontentloaded" });
    let medical;
    let sessionHeader;
    let gameModelHeader;
    for (const [id, title, controlSelector] of workspaces) {
      await test.step(title, async () => {
        if (id !== firstWorkspace) {
          await page.evaluate((workspaceId) => {
            window.dispatchEvent(new CustomEvent("platform:open-workspace", { detail: { workspaceId } }));
          }, id);
        }
        const view = page.locator(".workspace-view.is-active");
        const header = view.locator(".workspace-top-card").first();
        const heading = header.getByRole("heading", { name: title, level: 1, exact: true });
        const mark = header.locator(".workspace-top-card__mark");
        const club = header.locator(".workspace-top-card__club");
        await expect(page.locator("body")).toHaveAttribute("data-active-workspace", id, { timeout: 25_000 });
        await expect(page.locator("body")).toHaveAttribute("data-theme-mode", mode);
        await expect(heading).toBeVisible();
        await expect(club).toHaveText("North Carolina Courage");
        await expect(mark.locator("img")).toBeVisible();
        await expect.poll(() => mark.locator("img").evaluate((logo) => logo.naturalWidth)).toBeGreaterThan(0);
        // Scouting uses a compact, borderless workbench header with its own sizing.
        const scouting = id === "scouting";
        if (scouting) {
          await expect(header).toHaveClass(/scouting-hero/);
          await expect(header).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
          await expect(header).toHaveCSS("padding", "4px 0px");
          await expect(header).toHaveCSS("min-height", "66px");
        } else {
          await expect(header).toHaveCSS("background-color", mode === "dark" ? midnattColor("page") : "rgb(245, 245, 247)");
        }
        await expect(header).toHaveCSS("border-width", "0px");
        await expect(header).toHaveCSS("border-radius", "0px");
        await expect(header).toHaveCSS("box-shadow", "none");
        if (mode === "dark" && id === "my-profile") {
          const form = view.locator("#profileForm");
          await expect(form).toHaveCSS("background-color", midnattColor("surface"));
          await expect(form.locator(".profile-upload-button span")).toHaveCSS("color", midnattColor("actionText"));
        }
        const titleSize = scouting ? (width > 660 ? 24 : 21) : (width > 540 ? 26 : 22);
        await expect(heading).toHaveCSS("font-size", `${titleSize}px`);
        if (controlSelector) {
          const controlScope = id === "admin" ? view : header;
          await expect(controlScope.locator(controlSelector).first()).toBeVisible();
        }
        await expect(header.locator(":scope > .platform-masthead")).toHaveCount(1);
        await expect(header.locator("#coachSearch")).toHaveCount(id === "home" ? 1 : 0);
        if (id === "home") await expect(header.locator("#homeSeasonPicker, .home-season-trigger")).toHaveCount(0);
        await expect(page.locator("#coachSearch:visible")).toHaveCount(id === "home" ? 1 : 0);
        await expect.poll(() => measureHeader(page)).toMatchObject({
          identityInside: true, controlsInside: true, toolsInside: true, toolsClear: true,
        });
        if (id === "session-planner") sessionHeader = await measureHeader(page);
        if (id === "analysis-room") {
          const expectAligned = async () => {
            const analysis = await measureHeader(page);
            expect(analysis.surface).toEqual(sessionHeader.surface);
            for (const metric of ["x", "y", "width"]) {
              expect(Math.abs(analysis[metric] - sessionHeader[metric]), `Analysis Room matches Sessions' ${metric}`).toBeLessThanOrEqual(1);
            }
          };
          await expectAligned();
          await header.getByRole("button", { name: "FS Player", exact: true }).press("Enter");
          const workstation = view.locator(".video-analysis-fs-player-workstation");
          await expect(workstation).toBeVisible();
          await expectAligned();
          const board = await workstation.boundingBox();
          expect(Math.abs(board.x - sessionHeader.x)).toBeLessThanOrEqual(1);
          expect(Math.abs(board.width - sessionHeader.width)).toBeLessThanOrEqual(1);
          await header.getByRole("button", { name: "Overview", exact: true }).press("Enter");
        }
        if (id === "game-model") gameModelHeader = await measureHeader(page);
        if (id === "gameplan") {
          const gameplanHeader = await measureHeader(page);
          for (const metric of ["x", "y", "width"]) {
            expect(Math.abs(gameplanHeader[metric] - gameModelHeader[metric]), `Gameplan matches Game Model's ${metric}`).toBeLessThanOrEqual(1);
          }
          await expect(header.getByRole("button", { name: "Create plan", exact: true })).toHaveCount(0);
          await header.screenshot({ path: test.info().outputPath("gameplan-top-card.png") });
        }

        if (id === "medical-team") {
          medical = await measureHeader(page);
        }
        if (id === "schedule") {
          const scheduleHeader = await measureHeader(page);
          expect(medical.surface).toEqual(scheduleHeader.surface);
          for (const metric of ["x", "y", "width"]) {
            expect(Math.abs(medical[metric] - scheduleHeader[metric]), `Medical Room matches Schedule's ${metric}`).toBeLessThanOrEqual(1);
          }
        }
        if (!desktop) return;

        if (id === "medical-team") {
          expect(medical.actions).not.toBeNull();
          expect(Math.abs(medical.actions.center)).toBeLessThanOrEqual(1);
        }

        // scouting-workspace.css sets desktop height to 5.15rem, independently of the workbench minimum.
        const expectedHeight = scouting ? 5.15 * 16 : medical.height;
        await expect.poll(async () => Math.abs((await measureHeader(page))?.height - expectedHeight), {
          message: `${title} matches its expected header height of ${expectedHeight}px`,
        }).toBeLessThanOrEqual(1);

        const geometry = await measureHeader(page);
        if (id === "session-planner") {
          expect(medical.weekNavigation.button).toEqual(geometry.weekNavigation.button);
          if (width === 1418) {
            expect(Math.abs(medical.weekNavigation.width - geometry.weekNavigation.width)).toBeLessThanOrEqual(1);
          }
        }
        expect(Math.abs(geometry.identityCenter)).toBeLessThanOrEqual(1);
        expect(geometry.offCenterControls).toEqual([]);
        if (controlSelector && id !== "admin") expect(geometry.actions).not.toBeNull();
        if (geometry.actions) {
          expect(geometry.actions).toMatchObject({ inside: true, separated: true });
          const expectedInset = medical.actions.rightInset;
          expect(Math.abs(geometry.actions.rightInset - expectedInset)).toBeLessThanOrEqual(1);
          expect(Math.abs(geometry.actions.center - medical.actions.center)).toBeLessThanOrEqual(1);
          if (id === "gameplan") {
            expect(geometry.actions.rightmostControlInset).not.toBeNull();
            expect(Math.abs(geometry.actions.rightmostControlInset - medical.actions.rightmostControlInset)).toBeLessThanOrEqual(1);
          }
        }
      });
    }
  });
}
