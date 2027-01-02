import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import chatPushNotifications from "../api/_lib/chat-push-notifications.js";
import { checkStorageHealthAccess, installStorageHealthAppFixture, waitForStorageHealthApp } from "./helpers/storage-health-app-fixture.mjs";

const scheduleKey = "football-schedule-v1";
const periodizationKey = "football-periodization-v2";
const sessionPlannerKey = "football-session-planner-v3";
const sessionPlannerLibraryKey = "football-session-exercise-library-v1";
const medicalKey = "football-medical-team-v1";
const playerProfilesKey = "football-player-profiles-v1";
const presentationKey = "football-dashboard-presentation-mode-v1";
const workspaceHubKey = "football-workspace-hub-v3";
const workspaceLastActiveKey = "football-workspace-last-active-local-v1";
const qaSessionPlannerTrainingDate = "2026-05-19";
const qaChatCurrentUserId = "dev-user-mak";
const qaChatTeamThreadId = "team";

function createQaPlayerProfilesState(players = [], options = {}) {
  const normalizedPlayers = players.map((player, index) => ({
    rosterType: "squad",
    countsInSquad: true,
    rosterOrder: index + 1,
    ...player,
  }));
  return {
    rosterVersion: options.rosterVersion || "qa-player-profiles-v1",
    schemaVersion: 3,
    selectedPlayerId: options.selectedPlayerId || normalizedPlayers[0]?.id || "",
    players: normalizedPlayers,
    removedPlayerIds: [],
  };
}

function getQaAgeFromBirthDate(birthDate, referenceDate = new Date()) {
  const [year, month, day] = birthDate.split("-").map(Number);
  let age = referenceDate.getFullYear() - year;
  const monthDiff = referenceDate.getMonth() + 1 - month;
  if (monthDiff < 0 || (monthDiff === 0 && referenceDate.getDate() < day)) {
    age -= 1;
  }
  return String(age);
}

function createQaSessionPlannerState(dateValue = qaSessionPlannerTrainingDate) {
  return {
    selectedDate: dateValue,
    sessions: {
      [dateValue]: {
        id: `session-${dateValue}`,
        date: dateValue,
        title: "QA Training",
        theme: "QA seeded session",
        selectedBlockId: "qa-block-1",
        blocks: [
          {
            id: "qa-block-1",
            label: "Block 1",
            title: "QA Exercise",
            focus: "QA",
            phase: "In Possession",
            subPhase: "Build Up",
            minutes: 15,
            time: "",
            intensity: 3,
            pitchSize: "SSG",
            material: "",
            objective: "",
            why: "",
            organization: "",
            principles: "",
            diagram: "half-pitch",
            tacticalElements: [],
            playerBoardPositions: {},
            playerBoardColors: {},
          },
        ],
      },
    },
  };
}

async function seedQaSessionPlannerTrainingSession(page, dateValue = qaSessionPlannerTrainingDate) {
  await page.addInitScript(
    ({ storageKey, state }) => {
      if (!window.localStorage.getItem(storageKey)) {
        window.localStorage.setItem(storageKey, JSON.stringify(state));
      }
    },
    { storageKey: sessionPlannerKey, state: createQaSessionPlannerState(dateValue) }
  );
}

async function dismissDashboardModal(page) {
  const wasOpen = await page
    .evaluate(() => {
      const modalRoot = document.getElementById("dashboardModalRoot");
      if (!modalRoot || modalRoot.hidden) return false;
      const closeButton = modalRoot.querySelector(
        "button[data-dashboard-news-dismiss], button[data-dashboard-tutorial-never], button[data-dashboard-tutorial-save], button[data-dashboard-modal-close]"
      );
      closeButton?.click();
      return true;
    })
    .catch(() => false);

  if (!wasOpen) return;

  await expect
    .poll(
      () =>
        page
          .locator("#dashboardModalRoot")
          .evaluate((node) => node.hidden)
          .catch(() => true),
      { timeout: 5_000 }
    )
    .toBe(true);
}

async function confirmPlatformDialog(page, expectedTitle = "") {
  const dialog = page.locator(".platform-confirm-dialog");
  await expect(dialog).toBeVisible();
  if (expectedTitle) {
    await expect(dialog.locator("h2")).toHaveText(expectedTitle);
  }
  await dialog.locator("[data-platform-confirm-ok]").click();
  await expect(dialog).toHaveCount(0);
}

async function waitForPlatformShell(page) {
  await page.waitForFunction(
    () => {
      const shell = document.getElementById("hubShell");
      const loginScreen = document.getElementById("loginScreen");
      return Boolean(
        window.__footballScienceAppReady &&
          document.body?.dataset.appReady === "true" &&
          shell &&
          !shell.hidden &&
          loginScreen &&
          loginScreen.hidden &&
          !document.body.classList.contains("is-booting")
      );
    },
    null,
    { timeout: 20_000 }
  );
  await expect(page.locator("#hubShell")).toBeVisible();
  await expect(page.locator("#loginScreen")).toBeHidden();
}

async function bootApp(page, options = {}) {
  const clientConfigRequests = [];
  const pageErrors = [];

  page.on("request", (request) => {
    if (request.url().includes("/api/client-config")) {
      clientConfigRequests.push(request.url());
    }
  });
  page.on("pageerror", (error) => {
    pageErrors.push(error.message);
  });
  page.on("dialog", async (dialog) => {
    if (dialog.type() === "confirm") {
      await dialog.accept();
      return;
    }
    await dialog.dismiss().catch(() => {});
  });

  await page.goto(options.path || "/", { waitUntil: "domcontentloaded" });
  await waitForPlatformShell(page);
  await page.waitForFunction(() => Boolean(window.footballScienceDataSafety), null, { timeout: 15_000 });
  await dismissDashboardModal(page);

  return {
    clientConfigRequests,
    pageErrors,
  };
}

function getQaChatMessageThreadId(message = {}) {
  return String(message.threadId || message.thread_id || qaChatTeamThreadId).trim() || qaChatTeamThreadId;
}

function getQaChatNewestMessage(messages = []) {
  return [...messages].sort((first, second) => {
    const firstTime = Date.parse(first?.createdAt || first?.created_at || "") || 0;
    const secondTime = Date.parse(second?.createdAt || second?.created_at || "") || 0;
    return secondTime - firstTime;
  })[0] || null;
}

function createQaChatThread(threadId = qaChatTeamThreadId, messages = [], options = {}) {
  const normalizedThreadId = String(threadId || qaChatTeamThreadId).trim() || qaChatTeamThreadId;
  const threadMessages = messages.filter((message) => getQaChatMessageThreadId(message) === normalizedThreadId);
  const lastMessage = options.lastMessage || getQaChatNewestMessage(threadMessages);
  const type = options.type || (normalizedThreadId === qaChatTeamThreadId ? "team" : normalizedThreadId.startsWith("dm:") ? "dm" : "group");
  const unreadCount = options.unreadCount ?? threadMessages.filter((message) => {
    const readBy = Array.isArray(message.readBy) ? message.readBy : [];
    return message.userId !== qaChatCurrentUserId && !readBy.includes(qaChatCurrentUserId);
  }).length;

  return {
    id: options.id || `db-${normalizedThreadId}`,
    threadId: normalizedThreadId,
    legacyThreadId: normalizedThreadId,
    type,
    title: options.title || (type === "team" ? "North Carolina Courage Chat" : type === "dm" ? "Direct message" : "QA Chat"),
    visibility: options.visibility || (type === "dm" ? "private" : "members"),
    messageCount: options.messageCount ?? threadMessages.length,
    unreadCount,
    lastMessage,
    lastMessageId: options.lastMessageId || lastMessage?.id || "",
    lastMessageAt: options.lastMessageAt || lastMessage?.createdAt || "",
    participants: Array.isArray(options.participants) ? options.participants : [],
    permissions: options.permissions || {},
    settings: options.settings || {},
    metadata: { legacyThreadId: normalizedThreadId, ...(options.metadata || {}) },
  };
}

function createQaChatPayload(messages = [], options = {}) {
  const threadIds = options.threadIds || Array.from(new Set(messages.map(getQaChatMessageThreadId)));
  const threads = Array.isArray(options.threads) && options.threads.length
    ? options.threads
    : threadIds.map((threadId) => createQaChatThread(threadId, messages, options.threadOptions?.[threadId] || {}));

  return {
    ok: true,
    scope: {
      organizationId: "qa-org",
      teamId: "qa-team",
      teamName: "North Carolina Courage",
    },
    threads,
    messages,
    pagination: options.pagination || {},
  };
}

async function fulfillQaChatPayload(route, messages = [], options = {}) {
  await route.fulfill({
    contentType: "application/json",
    body: JSON.stringify(createQaChatPayload(messages, options)),
  });
}

async function installQaChatApiAuth(page) {
  await page.addInitScript((token) => {
    const patchAuthStore = (store) => {
      if (!store || typeof store !== "object") return store;
      store.getAccessToken = async () => token;
      store.refreshAccessToken = async () => token;
      return store;
    };

    const descriptor = Object.getOwnPropertyDescriptor(window, "platformAuthStore");
    if (descriptor?.configurable === false) {
      const timer = window.setInterval(() => {
        if (window.platformAuthStore) {
          patchAuthStore(window.platformAuthStore);
          window.clearInterval(timer);
        }
      }, 0);
      return;
    }

    let currentStore = descriptor?.get ? descriptor.get.call(window) : window.platformAuthStore;
    Object.defineProperty(window, "platformAuthStore", {
      configurable: true,
      enumerable: true,
      get() {
        return currentStore;
      },
      set(value) {
        currentStore = patchAuthStore(value);
      },
    });
    patchAuthStore(currentStore);
  }, "qa-chat-token");
}

async function installQaChatNativeNotificationProbe(page) {
  await page.addInitScript(() => {
    window.qaChatNativeNotifications = [];
    window.Notification = class SyntheticNotification {
      static permission = "granted";
      constructor(title, options) {
        window.qaChatNativeNotifications.push({ title, ...options });
      }
    };
  });
}

async function readQaChatLayoutMetrics(page) {
  return page.evaluate(() => {
    const list = document.querySelector("[data-dashboard-chat-list]");
    const firstMessage = list?.querySelector("[data-dashboard-chat-message-card]");
    const listRect = list?.getBoundingClientRect();
    const firstMessageRect = firstMessage?.getBoundingClientRect();
    return {
      listTop: listRect?.top ?? 0,
      listHeight: listRect?.height ?? 0,
      scrollTop: list?.scrollTop ?? 0,
      scrollHeight: list?.scrollHeight ?? 0,
      clientHeight: list?.clientHeight ?? 0,
      firstMessageTop: firstMessageRect?.top ?? 0,
      syncStatusCount: document.querySelectorAll("[data-dashboard-chat-sync-status]").length,
      statusOverlayCount: document.querySelectorAll("[data-dashboard-chat-status-overlay]").length,
    };
  });
}

async function readQaChatLayoutMetricsWhenAttached(page, selector) {
  return page.locator(selector).first().evaluate((element) => {
    const list = document.querySelector("[data-dashboard-chat-list]");
    const firstMessage = list?.querySelector("[data-dashboard-chat-message-card]");
    const listRect = list?.getBoundingClientRect();
    const firstMessageRect = firstMessage?.getBoundingClientRect();
    return {
      listTop: listRect?.top ?? 0,
      listHeight: listRect?.height ?? 0,
      scrollTop: list?.scrollTop ?? 0,
      scrollHeight: list?.scrollHeight ?? 0,
      clientHeight: list?.clientHeight ?? 0,
      firstMessageTop: firstMessageRect?.top ?? 0,
      syncStatusCount: element?.matches?.("[data-dashboard-chat-sync-status]") ? 1 : 0,
      statusOverlayCount: element?.closest?.("[data-dashboard-chat-status-overlay]") ? 1 : 0,
    };
  });
}

function expectQaChatLayoutStable(baseline, current, label) {
  const listDelta = Math.abs(current.listTop - baseline.listTop);
  const scrollDelta = Math.abs(current.scrollTop - baseline.scrollTop);
  const firstMessageDelta = Math.abs(current.firstMessageTop - baseline.firstMessageTop);
  expect(listDelta, `${label}: chat list top moved ${listDelta}px`).toBeLessThanOrEqual(1);
  expect(scrollDelta, `${label}: chat scrollTop moved ${scrollDelta}px`).toBeLessThanOrEqual(1);
  expect(firstMessageDelta, `${label}: first message top moved ${firstMessageDelta}px`).toBeLessThanOrEqual(1);
}

async function readQaChatThreadGeometry(page) {
  return page.evaluate(() => {
    const list = document.querySelector("[data-dashboard-chat-thread-list]");
    const items = Array.from(document.querySelectorAll("[data-dashboard-chat-thread]")).slice(0, 6);
    const listRect = list?.getBoundingClientRect();
    return {
      listTop: listRect?.top ?? 0,
      listHeight: listRect?.height ?? 0,
      listScrollTop: list?.scrollTop ?? 0,
      items: items.map((item) => {
        const rect = item.getBoundingClientRect();
        return {
          threadId: item.getAttribute("data-dashboard-chat-thread") || "",
          top: rect.top,
          left: rect.left,
          width: rect.width,
          height: rect.height,
          transform: window.getComputedStyle(item).transform,
        };
      }),
    };
  });
}

function expectQaChatThreadGeometryStable(baseline, current, label) {
  expect(current.items.length, `${label}: thread item count changed`).toBe(baseline.items.length);
  expect(Math.abs(current.listTop - baseline.listTop), `${label}: thread list top moved`).toBeLessThanOrEqual(0.5);
  expect(Math.abs(current.listHeight - baseline.listHeight), `${label}: thread list height moved`).toBeLessThanOrEqual(0.5);
  expect(Math.abs(current.listScrollTop - baseline.listScrollTop), `${label}: thread list scrolled`).toBeLessThanOrEqual(0.5);

  baseline.items.forEach((baseItem, index) => {
    const currentItem = current.items[index];
    expect(currentItem.threadId, `${label}: thread ${index} changed identity`).toBe(baseItem.threadId);
    expect(Math.abs(currentItem.top - baseItem.top), `${label}: ${baseItem.threadId} top moved`).toBeLessThanOrEqual(0.5);
    expect(Math.abs(currentItem.left - baseItem.left), `${label}: ${baseItem.threadId} left moved`).toBeLessThanOrEqual(0.5);
    expect(Math.abs(currentItem.width - baseItem.width), `${label}: ${baseItem.threadId} width moved`).toBeLessThanOrEqual(0.5);
    expect(Math.abs(currentItem.height - baseItem.height), `${label}: ${baseItem.threadId} height moved`).toBeLessThanOrEqual(0.5);
    expect(currentItem.transform, `${label}: ${baseItem.threadId} hover transform`).toBe("none");
  });
}

async function readQaChatMessageGeometry(page) {
  return page.evaluate(() => {
    const list = document.querySelector("[data-dashboard-chat-list]");
    const listRect = list?.getBoundingClientRect();
    const allItems = Array.from(list?.querySelectorAll("[data-dashboard-chat-message-card]") || []);
    const items = allItems
      .map((item) => {
        const rect = item.getBoundingClientRect();
        const bubble = item.querySelector(".dashboard-chat-bubble");
        const bubbleRect = bubble?.getBoundingClientRect();
        return { item, rect, bubbleRect };
      })
      .filter(({ rect }) => !listRect || (rect.top >= listRect.top + 1 && rect.bottom <= listRect.bottom - 1))
      .slice(0, 6)
      .map(({ item, rect, bubbleRect }) => ({
        messageId: item.getAttribute("data-dashboard-chat-message-id") || "",
        top: rect.top,
        left: rect.left,
        width: rect.width,
        height: rect.height,
        bubbleWidth: bubbleRect?.width || 0,
        transform: window.getComputedStyle(item).transform,
      }));

    return {
      listTop: listRect?.top ?? 0,
      listWidth: listRect?.width ?? 0,
      listHeight: listRect?.height ?? 0,
      listScrollTop: list?.scrollTop ?? 0,
      items,
    };
  });
}

function expectQaChatMessageGeometryStable(baseline, current, label) {
  expect(current.items.length, `${label}: message item count changed`).toBe(baseline.items.length);
  expect(Math.abs(current.listTop - baseline.listTop), `${label}: chat list top moved`).toBeLessThanOrEqual(0.5);
  expect(Math.abs(current.listHeight - baseline.listHeight), `${label}: chat list height moved`).toBeLessThanOrEqual(0.5);
  expect(Math.abs(current.listScrollTop - baseline.listScrollTop), `${label}: chat list scrolled`).toBeLessThanOrEqual(0.5);

  baseline.items.forEach((baseItem, index) => {
    const currentItem = current.items[index];
    expect(currentItem.messageId, `${label}: message ${index} changed identity`).toBe(baseItem.messageId);
    expect(Math.abs(currentItem.top - baseItem.top), `${label}: ${baseItem.messageId} top moved`).toBeLessThanOrEqual(0.5);
    expect(Math.abs(currentItem.left - baseItem.left), `${label}: ${baseItem.messageId} left moved`).toBeLessThanOrEqual(0.5);
    expect(Math.abs(currentItem.width - baseItem.width), `${label}: ${baseItem.messageId} width moved`).toBeLessThanOrEqual(0.5);
    expect(Math.abs(currentItem.bubbleWidth - baseItem.bubbleWidth), `${label}: ${baseItem.messageId} bubble width moved`).toBeLessThanOrEqual(0.5);
    expect(Math.abs(currentItem.height - baseItem.height), `${label}: ${baseItem.messageId} height moved`).toBeLessThanOrEqual(0.5);
    expect(currentItem.transform, `${label}: ${baseItem.messageId} hover transform`).toBe("none");
  });
}

async function expectQaChatConversationEmptyLayout(emptyState) {
  await expect(emptyState).toHaveCSS("box-shadow", "none");
  const offsets = await emptyState.evaluate((element) => {
    const state = element.getBoundingClientRect();
    const history = element.closest("[data-dashboard-chat-list]").getBoundingClientRect();
    return {
      horizontal: Math.abs((state.left + state.right - history.left - history.right) / 2),
      vertical: Math.abs((state.top + state.bottom - history.top - history.bottom) / 2),
    };
  });
  expect(offsets.horizontal).toBeLessThanOrEqual(2);
  expect(offsets.vertical).toBeLessThanOrEqual(2);
}

async function expectQaChatConversationMenuActions(container, actions) {
  const menu = container.locator(".dashboard-chat-more-menu-panel");
  for (const [name, description = ""] of actions) {
    const action = menu.getByRole("button", { name, exact: true });
    await expect(action).toHaveAccessibleDescription(description);
    await expect(action.locator("svg")).toHaveCount(1);
    const icon = action.locator("svg.dashboard-chat-conversation-menu-icon");
    await expect(icon).toBeVisible();
    await expect(icon).toHaveAttribute("aria-hidden", "true");
    await expect(icon).toHaveCSS("width", "16px");
    await expect(icon).toHaveCSS("height", "16px");
  }
}

async function expectQaDesktopChatComposerGeometry(form, { singleLine = true } = {}) {
  const geometry = await form.evaluate((composer) => {
    const measure = (element) => {
      const { left, right, top, width, height } = element.getBoundingClientRect();
      const radius = getComputedStyle(element).borderTopLeftRadius;
      return {
        left,
        right,
        width,
        height,
        centerY: top + height / 2,
        radius: parseFloat(radius) * (radius.endsWith("%") ? width / 100 : 1),
      };
    };
    const formStyle = getComputedStyle(composer);
    const shell = composer.querySelector(".dashboard-chat-input-shell");
    const attachmentMenu = composer.querySelector(".dashboard-chat-attachment-menu");
    const emojiMenu = composer.querySelector(".dashboard-chat-emoji-menu");
    const primary = [...composer.querySelectorAll(":scope > button")].find((button) => button.getClientRects().length);
    return {
      shell: measure(shell),
      input: measure(shell.querySelector("[data-dashboard-chat-input]")),
      emoji: measure(emojiMenu.querySelector("summary")),
      attachment: measure(attachmentMenu.querySelector("summary")),
      primary: measure(primary),
      externalControls: [attachmentMenu, primary].every((control) => control.parentElement === composer),
      emojiInField: emojiMenu.parentElement === shell,
      leftPadding: parseFloat(formStyle.paddingLeft),
      rightPadding: parseFloat(formStyle.paddingRight),
    };
  });
  const { shell, input, emoji, attachment, primary, externalControls, emojiInField, leftPadding, rightPadding } = geometry;
  expect(externalControls).toBe(true);
  expect(emojiInField).toBe(true);
  for (const button of [emoji, attachment, primary]) {
    expect(button.width).toBeCloseTo(36, 0);
    expect(button.height).toBeCloseTo(button.width, 0);
    expect(button.radius).toBeGreaterThanOrEqual(button.width / 2 - 0.5);
  }
  expect(attachment.right).toBeLessThan(shell.left);
  expect(input.right).toBeLessThanOrEqual(emoji.left);
  expect(emoji.right).toBeLessThan(shell.right);
  expect(shell.right - emoji.right).toBeLessThanOrEqual(8);
  expect(shell.right).toBeLessThan(primary.left);
  expect(Math.abs(emoji.centerY - attachment.centerY)).toBeLessThanOrEqual(1);
  expect(Math.abs(attachment.centerY - primary.centerY)).toBeLessThanOrEqual(1);
  expect(Math.abs(leftPadding - rightPadding)).toBeLessThanOrEqual(1);
  if (singleLine) {
    expect(shell.radius).toBeGreaterThanOrEqual(shell.height / 2 - 1);
    expect(Math.abs(shell.centerY - primary.centerY)).toBeLessThanOrEqual(1);
  } else {
    expect(primary.centerY).toBeGreaterThan(shell.centerY);
  }
  return shell.height;
}

async function openWorkspace(page, workspaceId, viewId = workspaceId) {
  await dismissDashboardModal(page);
  const visibleTrigger = page.locator(`[data-open-workspace="${workspaceId}"]:visible`).first();
  if ((await visibleTrigger.count()) > 0) {
    await visibleTrigger.click();
  } else {
    await page.evaluate((targetWorkspaceId) => {
      window.dispatchEvent(new CustomEvent("platform:open-workspace", { detail: { workspaceId: targetWorkspaceId } }));
    }, workspaceId);
  }
  await dismissDashboardModal(page);
  await expect(page.locator(`[data-workspace-view="${viewId}"].is-active`)).toBeVisible();
}

async function waitForSessionPlannerWorkspace(page) {
  const activeWorkspace = page.locator('[data-workspace-view="session-planner"].is-active');
  await expect(activeWorkspace).toBeVisible();
  await expect(activeWorkspace.locator("[data-session-field]").first()).toBeVisible();
  await expect(activeWorkspace.locator("[data-session-open-player-board]")).toBeVisible();
  return activeWorkspace;
}

async function expectStorageContains(page, key, text) {
  await expect
    .poll(
      async () =>
        page.evaluate(
          ({ storageKey, expectedText }) => window.localStorage.getItem(storageKey)?.includes(expectedText) ?? false,
          { storageKey: key, expectedText: text }
        ),
      { timeout: 10_000 }
    )
    .toBe(true);
}

test("localhost boots through dev auth and keeps Supabase config off the local path", async ({ page }) => {
  const boot = await bootApp(page);

  expect(boot.clientConfigRequests).toEqual([]);
  expect(boot.pageErrors).toEqual([]);
  await expect(page.locator("#workspaceTitle")).toContainText("Football Science");

  await page.locator("#profileMenuButton").click();
  await expect(page.locator("#profileMenu")).toBeVisible();
  await expect(page.locator("#dataSafetyHealthButton")).toBeHidden();
  await page.locator("#dataSafetyHealthButton").dispatchEvent("click");
  await expect(page.locator("dialog[data-storage-health]")).toHaveCount(0);
});

test("Authenticated admin can expand and close Storage & backups in the profile menu", async ({ page }) => {
  await installStorageHealthAppFixture(page);
  await page.goto("/?workspace=medical-team");
  await waitForStorageHealthApp(page);
  await page.locator("#profileMenuButton").click();
  await expect(page.locator("#dataSafetyStatus")).toBeVisible();
  await expect(page.locator("#dataSafetyStatus")).toContainText(/sync|autosave|saved|cache|last checked/i);
  await expect(page.locator("#dataSafetyExportButton")).toBeHidden();
  await expect(page.locator("#dataSafetyImportButton")).toBeHidden();
  await page.getByRole("menuitem", { name: "Storage & backups" }).click();
  await expect(page.locator("#dataSafetyExportButton")).toBeVisible();
  await expect(page.locator("#dataSafetyImportButton")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator("#profileMenuButton")).toBeFocused();
  await page.locator("#profileMenuButton").click();
  await expect(page.locator("#profileStorageButton")).toHaveAttribute("aria-expanded", "false");
  await expect(page.locator("#profileBackupOptions")).toBeHidden();
});

test("Club profile uses the workspace crest and saved theme without install controls", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 780 });
  await page.addInitScript(() => {
    localStorage.setItem("footballscience-install-app-prefs-v1", JSON.stringify({ installedAt: "2026-12-24T12:00:00Z" }));
  });
  await bootApp(page, { path: "/?workspace=home" });
  const menu = page.locator("#profileMenu");
  await page.locator("#profileMenuButton").click();
  await expect(menu).toBeInViewport({ ratio: .99 });
  const crest = menu.locator("[data-workspace-club-mark] img");
  await expect(crest).toBeVisible();
  const homeCrest = page.locator(".platform-home-view .workspace-top-card [data-workspace-club-mark] img");
  await expect(homeCrest).toBeVisible();
  await expect(crest).toHaveAttribute("src", await homeCrest.getAttribute("src"));
  await expect(menu.locator(".profile-menu-installed, .profile-menu-install, [data-install-app-surface]")).toHaveCount(0);
  await expect(menu).not.toContainText(/App installed|Install app/i);
  await expect(menu.locator("#logoutButton")).toBeVisible();
  for (const mode of ["dark", "auto", "light"]) {
    await menu.locator(`[data-profile-theme="${mode}"]`).click();
    await expect(menu.getByLabel("Theme mode")).toHaveValue(mode);
    expect(await page.evaluate(() => localStorage.getItem("football-platform-theme-mode-v1"))).toBe(mode);
  }
  await menu.locator("#profileMenuPanelName").click();
  await expect(page.locator("body")).toHaveAttribute("data-active-workspace", "my-profile");
  await expect(menu).toBeHidden();
});

test("Workspace hub ignores stale shared navigation without rewriting settings on boot", async ({ page }) => {
  const legacyHubState = {
    activeWorkspaceId: "game-simulator",
    workspaceAccess: {
      home: { view: ["admin", "coach"], edit: ["admin", "coach"] },
      "game-simulator": { view: ["admin", "coach"], edit: ["admin", "coach"] },
    },
  };
  const original = JSON.stringify(legacyHubState);
  await page.addInitScript(({ key, value }) => {
    if (window.localStorage.getItem(key) === null) window.localStorage.setItem(key, value);
  }, { key: workspaceHubKey, value: original });

  await bootApp(page);
  await expect(page.locator("body")).toHaveAttribute("data-active-workspace", "home");
  expect(await page.evaluate(key => localStorage.getItem(key), workspaceHubKey)).toBe(original);

  await openWorkspace(page, "schedule");
  await page.reload({ waitUntil: "domcontentloaded" });
  await waitForPlatformShell(page);
  await expect(page.locator("body")).toHaveAttribute("data-active-workspace", "schedule");
  expect(await page.evaluate(key => localStorage.getItem(key), workspaceHubKey)).toBe(original);

  // Sidebar mode, like the current workspace, must not rewrite shared settings.
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.getByRole("button", { name: "Expand sidebar" }).click();
  await expect(page.locator("#hubShell")).toHaveAttribute("data-sidebar-mode", "expanded");
  expect(await page.evaluate(key => localStorage.getItem(key), workspaceHubKey)).toBe(original);
});

test("Refresh keeps the active workspace without flashing the login screen", async ({ page }) => {
  await bootApp(page);
  await openWorkspace(page, "schedule");
  await expect(page.locator("body")).toHaveAttribute("data-active-workspace", "schedule");
  await expect
    .poll(() => page.evaluate((key) => window.localStorage.getItem(key), workspaceLastActiveKey), { timeout: 5_000 })
    .toBe("schedule");

  await page.addInitScript(() => {
    window.__qaLoginFlashDuringBoot = false;
    const markLoginVisibility = () => {
      const loginScreen = document.getElementById("loginScreen");
      if (loginScreen && !loginScreen.hidden) {
        window.__qaLoginFlashDuringBoot = true;
      }
    };
    const observer = new MutationObserver(markLoginVisibility);
    const startObserver = () => {
      markLoginVisibility();
      observer.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ["class", "hidden", "style"],
        childList: true,
        subtree: true,
      });
    };
    if (document.documentElement) {
      startObserver();
    } else {
      document.addEventListener("DOMContentLoaded", startObserver, { once: true });
    }
  });

  await page.reload({ waitUntil: "domcontentloaded" });
  await waitForPlatformShell(page);
  await expect(page.locator("body")).toHaveAttribute("data-active-workspace", "schedule");
  await expect(page.locator('[data-workspace-view="schedule"].is-active')).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.__qaLoginFlashDuringBoot)).toBe(false);
});

test("Browser back returns to the previous platform workspace instead of leaving the app", async ({ page }) => {
  await bootApp(page);

  await openWorkspace(page, "schedule");
  await expect(page).toHaveURL(/workspace=schedule/);

  await openWorkspace(page, "medical-team");
  await expect(page.locator("body")).toHaveAttribute("data-active-workspace", "medical-team");
  await expect(page).toHaveURL(/workspace=medical-team/);

  await page.goBack();

  await waitForPlatformShell(page);
  await expect(page.locator("body")).toHaveAttribute("data-active-workspace", "schedule");
  await expect(page.locator('[data-workspace-view="schedule"].is-active')).toBeVisible();
  await expect(page).toHaveURL(/workspace=schedule/);
  await expect(page.locator("#hubShell")).toBeVisible();
});

test("Profile updates sync to the account menu and local dev keeps Mak signed in", async ({ page }) => {
  const stamp = Date.now();
  await bootApp(page);

  await page.locator("#profileMenuButton").click();
  await page.locator('#profileMenu [data-open-workspace="my-profile"]').click();
  await expect(page.locator('[data-workspace-view="profile"].is-active')).toBeVisible();

  await page.locator('#profileForm input[name="firstName"]').fill("QA");
  await page.locator('#profileForm input[name="lastName"]').fill(`Account ${stamp}`);
  await page.locator('#profileForm input[name="title"]').fill("Account Tester");
  await page.locator('#profileForm input[name="department"]').fill("Football Ops");
  await page.locator('#profileForm input[name="team"]').fill(`Central Team ${stamp}`);
  await page.locator('#profileForm button[type="submit"]').click();

  await expect(page.locator("#profileWorkspace")).toContainText("Saved.");
  await expect(page.locator("#profileWorkspace .profile-title")).toContainText(`QA Account ${stamp}`);
  await expect(page.locator("#coachName")).toContainText(`QA Account ${stamp}`);

  await page.locator("#profileMenuButton").click();
  await expect(page.locator("#profileMenuPanelName")).toContainText(`QA Account ${stamp}`);
  await expect(page.locator("#profileMenuPanelClub")).toContainText(`Central Team ${stamp}`);
  await page.locator("#logoutButton").click();
  await waitForPlatformShell(page);
  await expect(page.locator("#coachName")).toContainText("Mak Lind");
});

test("Chat typing stays in the active conversation across desktop sessions", async ({ browser, baseURL }) => {
  const sender = { id: "11111111-1111-4111-8111-111111111111", firstName: "Addie", lastName: "Claire", email: "addie@qa.example", username: "qa.addie" };
  const recipient = { id: "22222222-2222-4222-8222-222222222222", firstName: "QA", lastName: "Recipient", email: "recipient@qa.example", username: "qa.recipient" };
  const teamDatabaseId = "33333333-3333-4333-8333-333333333333";
  const directDatabaseId = "44444444-4444-4444-8444-444444444444";
  const directThreadId = `dm:${sender.id}:${recipient.id}`;
  const teamTopic = `chat-typing:${teamDatabaseId}`;
  const directTopic = `chat-typing:${directDatabaseId}`;
  const contexts = [];
  const viewers = [];
  const typingRequests = [];
  const messageSends = [];
  const timestamp = new Date().toISOString();
  const messages = ["team", directThreadId].map((threadId, index) => ({
    id: `qa-typing-history-${index}`,
    threadId,
    userId: sender.id,
    text: `Existing conversation ${index}`,
    createdAt: timestamp,
    readBy: [sender.id, recipient.id],
  }));
  const chatOptions = {
    threadIds: ["team", directThreadId],
    threadOptions: {
      team: { id: teamDatabaseId, unreadCount: 0 },
      [directThreadId]: {
        id: directDatabaseId,
        participants: [sender, recipient].map((user) => ({ ...user, userId: user.id, participantRole: "member" })),
        unreadCount: 0,
      },
    },
  };

  async function openViewer(actor) {
    const context = await browser.newContext({ baseURL, serviceWorkers: "block", viewport: { width: 1165, height: 764 } });
    contexts.push(context);
    const page = await context.newPage();
    await installQaChatApiAuth(page);
    await page.route("**/api/chat**", async (route) => {
      const request = route.request();
      const body = request.method() === "POST" ? request.postDataJSON() : {};
      if (body.action === "sendMessage") messageSends.push(body);
      if (body.action !== "setTyping") {
        await fulfillQaChatPayload(route, messages, chatOptions);
        return;
      }
      typingRequests.push({ ...body, actorId: actor.id, intent: new URL(request.url()).searchParams.get("intent") });
      const topic = `chat-typing:${body.threadId}`;
      const payload = { userId: actor.id, active: body.active, sessionId: body.sessionId, expiresAt: body.active ? Date.now() + 9_000 : 0 };
      await route.fulfill({ json: { ok: true } });
      for (const viewer of viewers) {
        if (viewer.isClosed()) continue;
        await viewer.evaluate(({ topic, payload }) => {
          const channel = window.qaChatTypingChannels.find((entry) => entry.topic === topic);
          if (channel?.private && channel.typingListener) channel.typingListener({ payload });
        }, { topic, payload });
      }
    });
    await bootApp(page);
    await page.evaluate(({ actorId, users }) => {
      const store = window.platformAuthStore;
      const current = store.getCurrentUser();
      const channels = [];
      window.qaChatTypingChannels = channels;
      const client = {
        realtime: { setAuth: async () => {} },
        channel(topic, options) {
          const channel = {
            topic,
            private: options?.config?.private === true,
            on(type, filter, callback) {
              if (type === "broadcast" && filter.event === "typing") this.typingListener = callback;
              return this;
            },
            subscribe(callback) {
              channels.push(this);
              queueMicrotask(() => callback?.("SUBSCRIBED"));
              return this;
            },
          };
          return channel;
        },
        async removeChannel(channel) {
          const index = channels.indexOf(channel);
          if (index >= 0) channels.splice(index, 1);
        },
      };
      store.getSupabaseClient = () => client;
      store.writeUsers(users.map((user) => ({ ...current, ...user, role: "coach", status: "active" })));
      store.setCurrentUser(actorId);
    }, { actorId: actor.id, users: [sender, recipient] });
    viewers.push(page);
    await page.locator(".dashboard-chat-launcher").click();
    await expect(page.locator(".dashboard-chat-widget.is-open")).toBeVisible();
    return page;
  }

  const subscribedTopics = (page) => page.evaluate(() => window.qaChatTypingChannels
    .filter((channel) => channel.private && channel.typingListener)
    .map((channel) => channel.topic));
  const composer = (page) => page.locator("[data-dashboard-chat-input]");
  const indicator = (page) => page.locator('[data-dashboard-chat-typing][role="status"]');
  const typingText = (page) => indicator(page).locator("[data-dashboard-chat-typing-text]");
  const selectDirect = async (page) => {
    await page.locator(`[data-dashboard-chat-thread-list] [data-dashboard-chat-thread="${directThreadId}"]`).click();
    await expect.poll(() => subscribedTopics(page)).toEqual([directTopic]);
  };

  try {
    const author = await openViewer(sender);
    const reader = await openViewer(recipient);
    for (const page of [author, reader]) {
      await expect.poll(() => subscribedTopics(page)).toEqual([teamTopic]);
      await expect(indicator(page)).toHaveCSS("height", "0px");
    }

    await author.bringToFront();
    await composer(author).fill("QA draft stays private");
    const peerText = typingText(reader);
    await expect(peerText).toHaveText("Addie Claire is typing…");
    await expect(peerText).toBeVisible();
    await expect(indicator(reader).locator("[data-dashboard-chat-typing-dots]")).toBeVisible();
    await expect(typingText(author)).toHaveText("");
    const firstStart = typingRequests.find((entry) => entry.threadId === teamDatabaseId && entry.active);
    expect(firstStart).toMatchObject({
      actorId: sender.id,
      intent: "typing",
      active: true,
      sessionId: expect.stringMatching(/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i),
    });
    expect(JSON.stringify(firstStart)).not.toContain("QA draft stays private");

    await composer(author).clear();
    await expect(peerText).toHaveText("");
    expect(typingRequests).toContainEqual(expect.objectContaining({ threadId: teamDatabaseId, active: false, sessionId: firstStart.sessionId }));

    await selectDirect(reader);
    await author.bringToFront();
    await composer(author).fill("Typing in the team thread again");
    await expect.poll(() => typingRequests.filter((entry) => entry.threadId === teamDatabaseId && entry.active).length).toBeGreaterThanOrEqual(2);
    await expect(peerText).toHaveText("");

    await selectDirect(author);
    await composer(author).fill("Typing in the direct thread");
    await expect(peerText).toHaveText("Addie Claire is typing…");
    await expect(peerText).toBeVisible();
    await expect(peerText).toHaveText("");
    await expect(indicator(reader)).toHaveCSS("height", "0px");
    expect(typingRequests).toContainEqual(expect.objectContaining({ threadId: directDatabaseId, actorId: sender.id, active: false }));
    expect(messageSends).toEqual([]);
  } finally {
    await Promise.all(contexts.map((context) => context.close()));
  }
});

async function expectDockedChatLauncher(page) {
  const launcher = page.locator(".platform-masthead #platformChatDock > #dashboardChatWidgetRoot .dashboard-chat-launcher");
  await expect(launcher).toBeVisible();
  await expect(page.locator(".dashboard-chat-launcher")).toHaveCount(1);
  await expect(launcher).toBeInViewport({ ratio: 1 });
  await expect(launcher.locator(".dashboard-chat-launcher-icon svg")).toBeVisible();
  const label = launcher.locator(".dashboard-chat-launcher-label");
  await expect(label).toHaveCount(1);
  await expect(label).toBeHidden();
  await expect(launcher).toHaveAccessibleName(/^Open .*chat/i);
  await expect(launcher).toHaveAttribute("aria-haspopup", "dialog");
  await expect(launcher).toHaveAttribute("aria-expanded", "false");
  expect(await launcher.evaluate((el) => {
    const rect = el.getBoundingClientRect();
    const header = el.closest(".workspace-top-card").getBoundingClientRect();
    const bell = document.getElementById("homeNotifications").getBoundingClientRect();
    return rect.top >= header.top && rect.bottom <= header.bottom && rect.left >= bell.right
      && header.right - rect.right < rect.width && Math.abs(rect.top + rect.height / 2 - bell.top - bell.height / 2) <= 1;
  })).toBe(true);
  return launcher;
}

async function expectChatBadgeInCorner(launcher) {
  const badge = launcher.locator(".dashboard-chat-header-badge");
  await expect(badge).toBeInViewport({ ratio: 1 });
  const bubble = await launcher.locator("svg path").boundingBox();
  const dots = await launcher.locator("svg g").boundingBox();
  const count = await badge.boundingBox();
  expect(count.x).toBeGreaterThanOrEqual(bubble.x + bubble.width / 2 - 0.5);
  expect(count.x).toBeLessThan(bubble.x + bubble.width);
  expect(count.y).toBeLessThan(bubble.y);
  expect(count.y + count.height).toBeGreaterThan(bubble.y);
  expect(count.y + count.height).toBeLessThan(dots.y);
}

async function installUnreadTeamChat(page, { count = 1, withTask = true } = {}) {
  const timestamp = Date.now();
  const chatActions = [];
  const serverMessages = Array.from({ length: count }, (_, index) => {
    const now = new Date(timestamp - (count - index - 1) * 1000).toISOString();
    return {
      id: `qa-chat-unread-${timestamp}-${index}`,
      userId: "qa-colleague",
      threadId: "team",
      text: "QA unread chat notification",
      createdAt: now,
      deliveredAt: now,
      readBy: ["qa-colleague"],
      mentionedUserIds: [],
      author: {
        id: "qa-colleague",
        firstName: "QA",
        lastName: "Colleague",
        role: "coach",
        status: "active",
      },
    };
  });

  await page.addInitScript(({ key, withTask, userId }) => {
    const date = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
    localStorage.setItem("football-dashboard-tasks-v1", JSON.stringify(withTask ? [{
      id: "qa-bell-task", title: "QA review clips", assignedTo: userId, createdBy: "qa-colleague",
      status: "open", scope: "team",
    }] : []));
    localStorage.setItem(key, JSON.stringify({
      importVersion: "ncc-2026-numbers-v1",
      selectedDate: date,
      selectedYear: Number(date.slice(0, 4)),
      selectedMonthIndex: Number(date.slice(5, 7)) - 1,
      events: [
        { id: "qa-bell-match", date, type: "match", title: "QA bell match" },
        { id: "qa-bell-training", date, type: "training", title: "QA bell training" },
      ],
    }));
  }, { key: scheduleKey, withTask, userId: qaChatCurrentUserId });
  await installQaChatApiAuth(page);
  await installQaChatNativeNotificationProbe(page);
  await page.route("**/api/chat**", async (route) => {
    const request = route.request();
    if (request.method() === "GET") {
      await fulfillQaChatPayload(route, serverMessages, { threadIds: ["team"] });
      return;
    }

    const payload = request.postDataJSON();
    chatActions.push(payload);
    if (payload.action === "markThreadRead") {
      serverMessages.forEach((message) => {
        if (getQaChatMessageThreadId(message) === (payload.threadId || "team")) {
          message.readBy = Array.from(new Set([...(message.readBy || []), qaChatCurrentUserId]));
        }
      });
    }
    await fulfillQaChatPayload(route, serverMessages, { threadIds: ["team"] });
  });
  return { serverMessages, chatActions };
}

test("Chat launcher shows unread chat until the thread is opened", async ({ page }) => {
  await page.setViewportSize({ width: 1165, height: 764 });
  const { serverMessages, chatActions } = await installUnreadTeamChat(page);
  const messageId = serverMessages[0].id;
  await bootApp(page);

  const toast = page.locator("[data-dashboard-chat-widget-toast]");
  const toastBrand = toast.locator("[data-dashboard-chat-toast-brand]");
  const toastOpen = toast.locator("[data-dashboard-chat-toast-open]");
  await expect(toastOpen).toHaveAccessibleName("New message from QA Colleague in North Carolina Courage Chat");
  await expect(toastOpen).toHaveAttribute("data-dashboard-chat-toast-message", messageId);
  await expect(toastBrand).toBeVisible();
  await expect(toast).toBeInViewport({ ratio: 1 });
  const popup = await toast.boundingBox();
  expect(popup.y).toBeLessThan(100);
  expect(popup.x + popup.width).toBeGreaterThan(1100);
  await expect(toastBrand).toHaveText("Football Science · Chat");
  await expect(toastBrand.locator('[data-alert-kind="chat"] svg')).toBeVisible();
  await expect(toastOpen.locator(".staff-alert-title")).toHaveText("New message from QA Colleague");
  await expect(toastOpen.locator(".staff-alert-detail")).toHaveText("North Carolina Courage Chat");
  await toast.screenshot({ path: test.info().outputPath("chat-banner.png"), animations: "disabled" });
  await expect(toast).toHaveCSS("border-radius", "19px");
  await expect(toast.locator(".staff-alert-title")).toHaveCSS("overflow-wrap", "anywhere");
  await expect(toastBrand.locator('img[src="/assets/football-science-mark.png"]')).toBeVisible();
  await expect(toast.getByRole("button", { name: "Dismiss chat notification", exact: true })).toBeVisible();
  expect(await page.evaluate(() => window.qaChatNativeNotifications)).toEqual([]);

  await expect(page.locator('#workspaceList > .platform-nav-item[data-open-workspace="set-pieces-room"]')).toBeVisible();
  await expect(page.locator('.platform-nav-more-menu [data-open-workspace="set-pieces-room"]')).toHaveCount(0);
  const launcher = await expectDockedChatLauncher(page);
  const badge = launcher.locator(".dashboard-chat-header-badge");
  await expect(badge).toHaveText("1", { timeout: 8_000 });
  await expect(badge).toBeVisible();
  await expectChatBadgeInCorner(launcher);
  await expect(launcher).toHaveAccessibleName(/, 1 unread chat message$/);
  const initialBox = await launcher.boundingBox();
  await page.locator("#sidebarToggle").click();
  await expectDockedChatLauncher(page);
  await expect(badge).toBeVisible();
  expect(await launcher.boundingBox()).toEqual(initialBox);
  await expect(page.locator('.top-icon-menu-item[data-open-workspace="home"].has-notification')).toHaveCount(0);

  const bell = page.locator("#homeNotifications");
  await expect(bell).toHaveAttribute("data-unread");
  await expect(bell).toHaveAccessibleName("Notifications, unread");
  await bell.press("Enter");
  const reminders = page.getByRole("dialog", { name: "Notifications" });
  await expect(reminders).toBeVisible();
  await expect(reminders).toContainText("QA review clips");
  await expect(reminders).not.toContainText(/QA bell (match|training)/);
  await expect(reminders).not.toContainText("Team chat");
  await reminders.getByRole("button", { name: "Mark reminders as read" }).click();
  await page.keyboard.press("Escape");
  await expect(reminders).toBeHidden();
  await expect(bell).not.toHaveAttribute("data-unread");
  await expect(bell).toHaveAccessibleName("Notifications");
  await expect(badge).toBeVisible();
  await expect(badge).toHaveText("1");
  await expect(launcher).toHaveAccessibleName(/, 1 unread chat message$/);
  expect(serverMessages[0].readBy.includes(qaChatCurrentUserId)).toBe(false);

  await launcher.press("Enter");
  await expect(page.locator(".platform-content > #dashboardChatWidgetRoot > .dashboard-chat-widget.is-open")).toBeVisible();
  await expect(page.locator("#platformChatDock #dashboardChatWidgetRoot")).toHaveCount(0);
  const railToggle = page.locator(".dashboard-chat-rail-toggle");
  await expect(railToggle).toHaveCount(0);
  await expect
    .poll(() => serverMessages[0].readBy.includes(qaChatCurrentUserId), { timeout: 5_000 })
    .toBe(true);
  expect(chatActions.some((payload) => payload.action === "markThreadRead" && payload.threadId === "team")).toBe(true);
  await expect(badge).toHaveCount(0);
  await expect(page.locator('.top-icon-menu-item[data-open-workspace="home"].has-notification')).toHaveCount(0);

  await page.locator(".dashboard-chat-widget-close").click();
  await expect(page.locator(".dashboard-chat-widget.is-open")).toHaveCount(0);
  await expect(launcher).toBeFocused();
  await page.reload({ waitUntil: "domcontentloaded" });
  await waitForPlatformShell(page);
  await dismissDashboardModal(page);
  await expect(badge).toHaveCount(0);
  await expect(page.locator('.top-icon-menu-item[data-open-workspace="home"].has-notification')).toHaveCount(0);
  expect(serverMessages[0].readBy.includes(qaChatCurrentUserId)).toBe(true);
});

test("Chat banner fits a narrow screen with a long sender and opens the message from the logo", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 740 });
  const { serverMessages } = await installUnreadTeamChat(page);
  const sender = "Alexandria".repeat(4);
  const message = serverMessages[0];
  message.author.lastName = sender;
  await bootApp(page);
  const banner = page.locator("[data-dashboard-chat-widget-toast]");
  await expect(banner).toBeInViewport({ ratio: 1 });
  await expect(banner.locator(".staff-alert-title")).toContainText(sender);
  await expect(banner.getByRole("button", { name: "Dismiss chat notification" })).toBeInViewport({ ratio: 1 });
  expect(await banner.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
  await banner.screenshot({ path: test.info().outputPath("mobile-chat-banner.png"), animations: "disabled" });
  for (const selector of [".staff-alert-close", ".staff-alert-title", ".staff-alert-logo"]) {
    expect(await banner.locator(selector).evaluate(node => {
      const rect = node.getBoundingClientRect();
      return node.contains(document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2));
    }), selector + " must not sit behind the Home search").toBe(true);
  }
  await banner.locator(".staff-alert-logo").click();
  await expect(page.locator(".dashboard-chat-widget.is-open")).toBeVisible();
  await expect(banner).toBeHidden();
  await expect.poll(() => message.readBy.includes(qaChatCurrentUserId)).toBe(true);
});

test("Chat launcher alone shows 99+ while the bell stays empty despite normal training and matches", async ({ page }) => {
  await installUnreadTeamChat(page, { count: 100, withTask: false });
  await bootApp(page);
  const launcher = await expectDockedChatLauncher(page);
  await expect(launcher.locator(".dashboard-chat-header-badge")).toHaveText("99+");
  await expectChatBadgeInCorner(launcher);
  const bell = page.locator("#homeNotifications");
  await expect(bell).not.toHaveAttribute("data-unread");
  await expect(bell).toHaveAccessibleName("Notifications");
  await bell.press("Enter");
  const reminders = page.getByRole("dialog", { name: "Notifications" });
  await expect(reminders.getByRole("status")).toHaveText("No new notifications");
  await expect(reminders.getByRole("button", { name: "Mark reminders as read" })).toBeHidden();
});

test("Chat launcher reading 99+ messages leaves the assigned task unread in Schedule", async ({ page }) => {
  const { serverMessages } = await installUnreadTeamChat(page, { count: 100 });
  await bootApp(page);
  await openWorkspace(page, "schedule");
  const launcher = await expectDockedChatLauncher(page);
  const badge = launcher.locator(".dashboard-chat-header-badge");
  const bell = page.locator("#homeNotifications");
  await expect(badge).toHaveText("99+");
  await expect(bell).toHaveAccessibleName("Notifications, unread");
  // Read chat before opening the bell. Viewing the reminders now acknowledges them on dismissal.
  await launcher.press("Enter");
  await expect.poll(() => serverMessages.every(message => message.readBy.includes(qaChatCurrentUserId))).toBe(true);
  await page.locator(".dashboard-chat-widget-close").click();
  await expect(badge).toHaveCount(0);
  await expect(bell).toHaveAttribute("data-unread");
  await expect(bell).toHaveAccessibleName("Notifications, unread");
  await bell.press("Enter");
  const reminders = page.getByRole("dialog", { name: "Notifications" });
  await expect(reminders).toContainText("QA review clips");
  await expect(reminders).not.toContainText(/QA bell (match|training)/);
  await expect(reminders).not.toContainText("Team chat");
  await page.keyboard.press("Escape");
  await expect(bell).not.toHaveAttribute("data-unread");
  await expect(bell).toHaveAccessibleName("Notifications");
  await bell.press("Enter");
  await expect(reminders.getByRole("status")).toHaveText("No new notifications");
});

test("Chat uses a branded native fallback when the browser tab is hidden", async ({ page }) => {
  await installQaChatApiAuth(page);
  await installQaChatNativeNotificationProbe(page);
  const message = {
    id: "qa-background-notification",
    userId: "qa-notification-peer",
    threadId: "team",
    text: "Synthetic background chat message",
    createdAt: new Date().toISOString(),
    author: { id: "qa-notification-peer", firstName: "QA", lastName: "Colleague" },
  };
  let hidTab = false;
  await page.route("**/api/chat**", async (route) => {
    const request = route.request();
    if (!hidTab && request.method() === "GET" && new URL(request.url()).searchParams.get("view") === "threads") {
      // The tab goes into the background while its existing summary read is in flight.
      await page.evaluate(() => Object.defineProperty(document, "visibilityState", { configurable: true, value: "hidden" }));
      hidTab = true;
    }
    await fulfillQaChatPayload(route, [message], { threadIds: ["team"] });
  });

  await bootApp(page);
  await expect.poll(() => page.evaluate(() => window.qaChatNativeNotifications)).toEqual([{
    title: "Football Science · 💬 Chat",
    body: "New message from QA Colleague · North Carolina Courage Chat",
    icon: "/assets/staff-alerts/chat.png",
    badge: "/assets/football-science-mark.png",
    tag: "footballscience-chat-message-qa-background-notification",
    renotify: false,
  }]);
});

test("Chat stays closed on ordinary workspace links and unverified notification targets", async ({ page }) => {
  const notificationRequests = [];
  const mutations = [];
  const sentinel = {
    key: "qa-chat-deep-link-saved-state",
    value: JSON.stringify({ saved: { text: "Synthetic saved entry" }, pending: { text: "Synthetic local draft" } }),
  };
  let releaseUnknownThread;
  const unknownThreadResponse = new Promise((resolve) => { releaseUnknownThread = resolve; });
  await installQaChatApiAuth(page);
  await page.addInitScript(({ key, value }) => {
    if (localStorage.getItem(`${key}-seeded`) === null) {
      localStorage.setItem(key, value);
      localStorage.setItem(`${key}-seeded`, "true");
    }
    localStorage.setItem("football-dashboard-chat-widget-state-v1", JSON.stringify({
      isOpen: true,
      selectedThreadId: "group-stale-viewer",
    }));
  }, sentinel);
  await page.route("**/api/chat**", async (route) => {
    const request = route.request();
    const query = new URL(request.url()).searchParams;
    if (request.method() !== "GET") {
      mutations.push(request.postDataJSON());
      await route.fulfill({ status: 405, json: { ok: false } });
      return;
    }
    if (query.get("view") === "notification") {
      notificationRequests.push({
        threadId: query.get("threadId"),
        messageId: query.get("messageId"),
        activeRead: request.headers()["x-footballscience-chat-active"],
      });
      await unknownThreadResponse;
      await route.fulfill({ status: 404, json: { ok: false, reason: "Thread not found." } });
      return;
    }
    await fulfillQaChatPayload(route, [], { threadIds: ["team"] });
  });

  const panel = page.locator(".dashboard-chat-widget.is-open");
  const launcher = page.locator(".dashboard-chat-launcher");
  const schedule = page.locator('[data-workspace-view="schedule"].is-active');
  const expectSavedState = async () =>
    expect(await page.evaluate((key) => localStorage.getItem(key), sentinel.key)).toBe(sentinel.value);
  try {
    await bootApp(page, { path: "/?workspace=schedule" });
    await expect(schedule).toBeVisible();
    await expect(launcher).toBeVisible();
    await expect(panel).toHaveCount(0);
    await expectSavedState();

    for (const query of [
      "&threadId=group-some-workspace-item",
      "&chatThread=invalid-chat-key",
      "&chatThread=%20%20",
      "&message=workspace-message-only",
    ]) {
      await page.goto(`/?workspace=schedule${query}`);
      await waitForPlatformShell(page);
      await dismissDashboardModal(page);
      await expect(schedule).toBeVisible();
      await expect(launcher).toBeVisible();
      await expect(panel).toHaveCount(0);
      expect(notificationRequests).toEqual([]);
      await expectSavedState();
    }

    await page.goto("/?workspace=schedule&chatThread=group-unknown-chat&message=unknown-chat-message");
    await waitForPlatformShell(page);
    await expect.poll(() => notificationRequests).toEqual([
      { threadId: "group-unknown-chat", messageId: "unknown-chat-message", activeRead: "1" },
    ]);
    await expect(schedule).toBeVisible();
    await expect(panel).toHaveCount(0);
    const didReject = page.waitForResponse((response) =>
      new URL(response.url()).searchParams.get("view") === "notification" && response.status() === 404
    );
    releaseUnknownThread();
    await didReject;
    await expect(launcher).toBeVisible();
    await expect(schedule).toBeVisible();
    await expect(panel).toHaveCount(0);
    expect(mutations).toEqual([]);
    await expectSavedState();
  } finally {
    releaseUnknownThread();
  }
});

test("Chat notification intent stays closed for a guest denied Storage health", async ({ page }) => {
  const fixture = await installStorageHealthAppFixture(page);
  fixture.server.actor.app_metadata.role = "guest";
  const notificationRequests = [];
  const mutations = [];
  await page.route("**/api/chat**", async (route) => {
    const request = route.request();
    if (new URL(request.url()).searchParams.get("view") === "notification") notificationRequests.push(request.url());
    if (request.method() !== "GET") mutations.push(request.method());
    await fulfillQaChatPayload(route, [], { threadIds: ["team"] });
  });
  const { url } = chatPushNotifications._private.pushPayload(
    {},
    { id: "11111111-1111-4111-8111-111111111111", metadata: { legacyThreadId: "team" } },
    { id: "22222222-2222-4222-8222-222222222222" },
  );
  await page.goto(url);
  await waitForStorageHealthApp(page);
  const panel = page.locator(".dashboard-chat-widget.is-open");
  await expect(panel).toHaveCount(0);
  await checkStorageHealthAccess(page, "guest");
  await expect(panel).toHaveCount(0);
  expect(notificationRequests).toEqual([]);
  expect(mutations).toEqual([]);
});

for (const legacyKey of ["group-qa-notification", ""]) {
  test(`Chat notification opens the authorized ${legacyKey ? "legacy-key" : "UUID-only"} conversation once per click`, async ({ page }) => {
    const databaseThreadId = "10e80af7-9328-444f-9118-57386f893fbf";
    const threadId = legacyKey || databaseThreadId;
    const sender = { id: "52851774-15a4-4ef2-9090-fb344ba564c0", firstName: "QA", lastName: "Sender" };
    const target = {
      id: "0f798889-e63d-466c-a4b5-a450825f2ee4",
      threadId,
      userId: sender.id,
      text: "The exact message in the notification",
      createdAt: new Date(Date.now() - 6000).toISOString(),
      readBy: [sender.id, qaChatCurrentUserId],
    };
    const newer = {
      ...target,
      id: "f622c230-e6ed-4383-b10a-24cfc723fcfb",
      text: "A newer message in the same conversation",
      createdAt: new Date().toISOString(),
    };
    const messages = [target, newer];
    const thread = createQaChatThread(threadId, messages, {
      id: databaseThreadId,
      type: "group",
      title: "QA Notification Group",
      participants: [sender, { id: qaChatCurrentUserId, firstName: "QA", lastName: "Viewer" }],
    });
    if (!legacyKey) thread.metadata = {};
    const { url } = chatPushNotifications._private.pushPayload(sender, thread, target);
    const sourceUrl = new URL(url, "https://qa.footballscience.test");
    sourceUrl.searchParams.set("source", "Desktop notification");
    sourceUrl.hash = "qa-preserved-fragment";
    const notificationPath = `${sourceUrl.pathname}${sourceUrl.search}${sourceUrl.hash}`;
    sourceUrl.searchParams.delete("chatThread");
    sourceUrl.searchParams.delete("message");
    const consumedPath = `${sourceUrl.pathname}${sourceUrl.search}${sourceUrl.hash}`;
    const payload = createQaChatPayload(messages, { threads: [thread] });
    const notificationRequests = [];
    const writes = [];
    const expectedLookup = { threadId, messageId: target.id, limit: "40", activeRead: "1" };
    let authorizeNotification;
    const authorization = new Promise((resolve) => { authorizeNotification = resolve; });

    await installQaChatApiAuth(page);
    await page.route("**/api/chat**", async (route) => {
      const request = route.request();
      const query = new URL(request.url()).searchParams;
      if (request.method() !== "GET") {
        writes.push(request.postDataJSON());
        await route.fulfill({ json: { ok: true } });
        return;
      }
      if (query.get("view") === "notification") {
        notificationRequests.push({
          threadId: query.get("threadId"),
          messageId: query.get("messageId"),
          limit: query.get("limit"),
          activeRead: request.headers()["x-footballscience-chat-active"],
        });
        await authorization;
        await route.fulfill({ json: { ...payload, thread, nextCursor: "", targetMessageId: target.id } });
        return;
      }
      await route.fulfill({ json: payload });
    });

    const panel = page.locator(".dashboard-chat-widget.is-open");
    const history = panel.locator("[data-dashboard-chat-list]");
    const expectExactTarget = async () => {
      await expect(history).toHaveAttribute("data-dashboard-chat-active-thread", threadId);
      await expect(history.locator(".is-deep-link-target")).toHaveAttribute("data-dashboard-chat-message-id", target.id);
      await expect(history.getByText(target.text, { exact: true })).toBeVisible();
      await expect(history.getByText(newer.text, { exact: true })).toBeVisible();
    };
    const expectConsumedPath = async () => {
      await expect(page).toHaveURL((location) => `${location.pathname}${location.search}${location.hash}` === consumedPath);
    };
    try {
      await bootApp(page, { path: notificationPath });
      await expect.poll(() => notificationRequests).toEqual([expectedLookup]);
      await expect(panel).toHaveCount(0);
      expect(writes).toEqual([]);
      authorizeNotification();

      await expectExactTarget();
      await expectConsumedPath();
      await panel.locator(".dashboard-chat-widget-close").click();
      await expect(panel).toHaveCount(0);

      await page.reload({ waitUntil: "domcontentloaded" });
      await waitForPlatformShell(page);
      await page.evaluate(() => window.platformAuthReadyPromise);
      await dismissDashboardModal(page);
      await expectConsumedPath();
      await expect(panel).toHaveCount(0);
      expect(notificationRequests).toEqual([expectedLookup]);

      await page.goto(notificationPath, { waitUntil: "domcontentloaded" });
      await waitForPlatformShell(page);
      await dismissDashboardModal(page);
      await expect.poll(() => notificationRequests).toEqual([expectedLookup, expectedLookup]);
      await expectExactTarget();
      await expectConsumedPath();
      expect(writes.filter(({ action }) => action !== "markThreadRead")).toEqual([]);
    } finally {
      authorizeNotification();
    }
  });
}

test("Chat launcher mobile stays inside the viewport and opens chat", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const now = new Date().toISOString();
  const serverMessages = [
    {
      id: `qa-chat-mobile-launcher-${Date.now()}`,
      userId: "qa-colleague",
      threadId: "team",
      text: "QA mobile launcher unread chat",
      createdAt: now,
      deliveredAt: now,
      readBy: ["qa-colleague"],
      mentionedUserIds: [],
      author: {
        id: "qa-colleague",
        firstName: "QA",
        lastName: "Colleague",
        role: "coach",
        status: "active",
      },
    },
  ];

  await installQaChatApiAuth(page);
  await page.route("**/api/chat**", async (route) => {
    const request = route.request();
    if (request.method() === "POST") {
      const payload = request.postDataJSON();
      if (payload.action === "markThreadRead") {
        serverMessages.forEach((message) => {
          if (getQaChatMessageThreadId(message) === (payload.threadId || "team")) {
            message.readBy = Array.from(new Set([...(message.readBy || []), qaChatCurrentUserId]));
          }
        });
      }
    }
    await fulfillQaChatPayload(route, serverMessages, { threadIds: ["team"] });
  });

  await bootApp(page);
  const launcher = await expectDockedChatLauncher(page);
  await expect(launcher.locator(".dashboard-chat-header-badge.is-unread")).toHaveText("1");
  await expect(launcher).toHaveAccessibleName(/, 1 unread chat message$/);

  await launcher.click();
  const panel = page.locator(".platform-content > #dashboardChatWidgetRoot > .dashboard-chat-widget.is-open");
  const searchToggle = panel.locator("[data-dashboard-chat-search-toggle]");
  await expect(panel).toBeVisible();
  await expect(searchToggle).toBeHidden();
  await panel.locator('[data-dashboard-chat-thread="team"]').click();
  await expect(searchToggle).toBeVisible();
  await searchToggle.click();
  await expect(panel.getByRole("searchbox", { name: "Search messages", exact: true })).toBeFocused();
  await expect(panel.locator("[data-dashboard-chat-list]")).toContainText("QA mobile launcher unread chat");
});

test("Chat launcher stays fixed across viewports and hides during immersive work", async ({ page }) => {
  const key = "football-dashboard-chat-launcher-position-v1";
  const saved = JSON.stringify({ left: 90, top: 485 });
  await page.addInitScript(({ key, saved }) => {
    if (localStorage.getItem(key) === null) localStorage.setItem(key, saved);
  }, { key, saved });
  const mobile = { width: 390, height: 844 };
  await page.setViewportSize(mobile);
  await bootApp(page);

  // Legacy floating coordinates must neither reposition the icon nor be overwritten by dragging.
  for (const viewport of [mobile, { width: 1165, height: 764 }]) {
    await page.setViewportSize(viewport);
    const launcher = await expectDockedChatLauncher(page);
    const box = await launcher.boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x - 160, box.y + 140, { steps: 8 });
    await page.mouse.up();
    await expect(page.locator(".dashboard-chat-widget.is-open")).toHaveCount(0);
    expect(await launcher.boundingBox()).toEqual(box);
    expect(await page.evaluate(key => localStorage.getItem(key), key)).toBe(saved);

    await launcher.click();
    await expect(page.locator(".platform-content > #dashboardChatWidgetRoot > .dashboard-chat-widget.is-open")).toBeVisible();
    await page.locator(".dashboard-chat-widget-close").click();
    await expect(launcher).toBeFocused();
  }

  await page.evaluate(() => document.body.classList.add("is-video-analysis-fs-player-code-mode"));
  await expect(page.locator(".dashboard-chat-launcher")).toBeHidden();
  await page.evaluate(() => document.body.classList.remove("is-video-analysis-fs-player-code-mode"));
  await expect(page.locator(".dashboard-chat-launcher")).toBeVisible();

  await page.evaluate(() => {
    const dialog = document.createElement("section");
    dialog.dataset.qaExternalDialog = "true";
    dialog.setAttribute("role", "dialog");
    dialog.setAttribute("aria-modal", "true");
    dialog.style.cssText = "position:fixed;inset:1rem;display:block";
    document.body.append(dialog);
  });
  await expect(page.locator(".dashboard-chat-launcher")).toBeHidden();
  await page.evaluate(() => document.querySelector("[data-qa-external-dialog]")?.remove());
  await expect(page.locator(".dashboard-chat-launcher")).toBeVisible();

  await page.setViewportSize(mobile);
  await expectDockedChatLauncher(page);
  await page.reload({ waitUntil: "domcontentloaded" });
  await waitForPlatformShell(page);
  await dismissDashboardModal(page);
  await expectDockedChatLauncher(page);
  expect(await page.evaluate(key => localStorage.getItem(key), key)).toBe(saved);
});

test("Chat launcher sync overlay does not shift the open message list", async ({ page }) => {
  const nowMs = Date.now();
  const serverMessages = Array.from({ length: 18 }, (_, index) => {
    const createdAt = new Date(nowMs + index * 1000).toISOString();
    return {
      id: `qa-chat-stable-sync-${nowMs}-${index}`,
      userId: index % 5 === 1 ? qaChatCurrentUserId : "qa-colleague",
      threadId: "team",
      text: `QA stable sync message ${index + 1}`,
      createdAt,
      deliveredAt: createdAt,
      readBy: index % 5 === 1 ? [qaChatCurrentUserId] : ["qa-colleague", qaChatCurrentUserId],
      mentionedUserIds: [],
      status: "sent",
      author: {
        id: index % 5 === 1 ? qaChatCurrentUserId : "qa-colleague",
        firstName: index % 5 === 1 ? "Mak" : "QA",
        lastName: index % 5 === 1 ? "Lind" : "Colleague",
        role: "coach",
        status: "active",
      },
    };
  });
  let heldChatGets = null;
  let pendingChatRequests = 0;
  let forceChatGetError = false;

  function holdNextChatGets(mode = "ok") {
    let resolveStarted;
    let release;
    const hold = {
      mode,
      count: 0,
      started: new Promise((resolve) => {
        resolveStarted = resolve;
      }),
      released: new Promise((resolve) => {
        release = resolve;
      }),
      resolveStarted: () => {
        hold.count += 1;
        resolveStarted(hold.count);
      },
      release: () => {
        if (hold.mode === "error") {
          forceChatGetError = true;
        }
        if (heldChatGets === hold) {
          heldChatGets = null;
        }
        release();
      },
    };
    heldChatGets = hold;
    return hold;
  }

  await installQaChatApiAuth(page);
  await page.route("**/api/chat**", async (route) => {
    pendingChatRequests += 1;
    try {
      const request = route.request();
      if (request.method() === "GET") {
        const activeHold = heldChatGets;
        if (activeHold) {
          activeHold.resolveStarted();
          await activeHold.released;
          if (activeHold.mode === "error") {
            await route.fulfill({
              status: 200,
              contentType: "application/json",
              body: JSON.stringify({ ok: false, reason: "QA transient sync failure." }),
            });
            return;
          }
        }
        if (forceChatGetError) {
          await route.fulfill({
            status: 200,
            contentType: "application/json",
            body: JSON.stringify({ ok: false, reason: "QA transient sync failure." }),
          });
          return;
        }
        await fulfillQaChatPayload(route, serverMessages, { threadIds: ["team"] });
        return;
      }

      const payload = request.postDataJSON();
      if (payload.action === "markThreadRead") {
        serverMessages.forEach((message) => {
          if (getQaChatMessageThreadId(message) === (payload.threadId || "team")) {
            message.readBy = Array.from(new Set([...(message.readBy || []), qaChatCurrentUserId]));
          }
        });
      }
      await fulfillQaChatPayload(route, serverMessages, { threadIds: ["team"] });
    } finally {
      pendingChatRequests -= 1;
    }
  });

  await bootApp(page);
  await page.locator("[data-dashboard-chat-widget-toggle]").first().click();
  await expect(page.locator(".dashboard-chat-widget.is-open")).toBeVisible();
  await expect(page.locator(".dashboard-chat-inbox-head")).not.toContainText("conversations");
  await expect(page.locator(".dashboard-chat-inbox-head")).not.toContainText("active");
  await expect(page.locator(".dashboard-chat-inbox-head")).not.toContainText("No mentions");
  await expect(page.locator(".dashboard-chat-inbox-head")).not.toContainText("Synced");
  await expect(page.locator("[data-dashboard-chat-list]")).toContainText("QA stable sync message 18");
  await expect.poll(() => pendingChatRequests, { timeout: 5_000 }).toBe(0);
  await page.waitForTimeout(200);
  await expect.poll(() => pendingChatRequests, { timeout: 5_000 }).toBe(0);
  await page.locator("[data-dashboard-chat-list]").evaluate((element) => {
    element.scrollTop = 0;
  });

  const baseline = await readQaChatLayoutMetrics(page);
  expect(baseline.listTop).toBeGreaterThan(0);
  expect(baseline.firstMessageTop).toBeGreaterThan(0);
  expect(baseline.scrollHeight).toBeGreaterThan(baseline.clientHeight + 96);
  expect(baseline.syncStatusCount).toBe(0);
  expect(baseline.statusOverlayCount).toBe(0);

  forceChatGetError = true;
  const failedSync = holdNextChatGets("error");
  await page.locator('[data-dashboard-chat-thread="team"]').first().click();
  await failedSync.started;
  await page.waitForTimeout(80);
  const syncingLayout = await readQaChatLayoutMetrics(page);
  expect(syncingLayout.syncStatusCount).toBe(0);
  expect(syncingLayout.statusOverlayCount).toBe(0);
  expectQaChatLayoutStable(baseline, syncingLayout, "syncing refresh");

  failedSync.release();
  const failedLayout = await readQaChatLayoutMetricsWhenAttached(page, "[data-dashboard-chat-status-overlay] [data-dashboard-chat-sync-status]");
  expect(failedLayout.syncStatusCount).toBe(1);
  expect(failedLayout.statusOverlayCount).toBe(1);
  expectQaChatLayoutStable(baseline, failedLayout, "sync failure overlay");
});

test("Chat launcher desktop filters, details, and composer controls remain reachable", async ({ page }) => {
  test.setTimeout(90_000);
  const notificationRequests = [];
  const colleague = {
    id: "qa-colleague",
    firstName: "QA",
    lastName: "Colleague",
    role: "coach",
    status: "active",
    profileImageUrl: "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7",
  };
  const directThreadId = `dm:${qaChatCurrentUserId}:${colleague.id}`;
  const time = Date.now();
  const colleagues = [colleague, ...Array.from({ length: 19 }, (_, index) => ({
    id: `qa-colleague-${index + 3}`,
    firstName: "QA",
    lastName: `Member ${index + 3}`,
    role: "coach",
    status: "active",
  }))];
  const nonChatAccounts = [
    { id: "qa-player-portal", firstName: "Player", lastName: "Portal", role: "guest", playerOnly: true },
    { id: "qa-player-legacy", firstName: "Player", lastName: "Legacy", role: "coach", playerOnly: true },
    { id: "qa-guest", firstName: "Guest", lastName: "Viewer", role: "guest", playerOnly: false },
  ].map((user) => ({ ...user, status: "active" }));
  const messages = [
    { id: "qa-control-first", threadId: "team", text: "Recovery plan is ready https://example.com/recovery", readBy: [qaChatCurrentUserId] },
    { id: "qa-control-second", threadId: "team", text: "Recovery group meets at noon", readBy: [qaChatCurrentUserId] },
    { id: "qa-control-direct", threadId: directThreadId, text: "A new private note", readBy: [], mentionedUserIds: [qaChatCurrentUserId] },
  ].map((message, index) => ({
    userId: colleague.id,
    author: colleague,
    mentionedUserIds: [],
    createdAt: new Date(time + index * 60_000).toISOString(),
    ...message,
  }));
  const threadOptions = {
    team: { settings: { pinned: true } },
    [directThreadId]: { participants: [{ userId: qaChatCurrentUserId }, { userId: colleague.id, ...colleague }] },
  };
  const savedTask = {
    id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    threadId: "team",
    messageId: "qa-control-first",
    title: "Review the recovery plan",
    status: "open",
  };

  await installQaChatApiAuth(page);
  await page.addInitScript(() => {
    window.Notification = class SyntheticNotification {
      static permission = "granted";
      static async requestPermission() { return "granted"; }
    };
    let currentSubscription = null;
    const endpoint = "https://push.qa.invalid/device-1";
    const subscription = {
      endpoint,
      toJSON: () => ({ endpoint, keys: { p256dh: "qa-public-key", auth: "qa-auth-key" } }),
      async unsubscribe() { currentSubscription = null; return true; },
    };
    const registration = {
      scope: `${location.origin}/`,
      pushManager: {
        getSubscription: async () => currentSubscription,
        async subscribe() { currentSubscription = subscription; return subscription; },
      },
    };
    Object.defineProperties(navigator.serviceWorker, {
      getRegistration: { configurable: true, value: async () => registration },
      register: { configurable: true, value: async () => registration },
      ready: { configurable: true, value: Promise.resolve(registration) },
    });
  });
  // A predicate route makes Playwright intercept every module during startup.
  await page.route("**/api/client-config**", (route) => {
    const url = new URL(route.request().url());
    if (url.pathname !== "/api/client-config" || !url.searchParams.has("push")) return route.fallback();
    return route.fulfill({ json: { ok: true, chatPush: { enabled: true, publicKey: "AQ" } } });
  });
  await page.route("**/api/push-subscriptions**", async (route) => {
    if (route.request().method() === "POST") notificationRequests.push(route.request().postDataJSON());
    await route.fulfill({ json: { ok: true, configured: true, subscriptions: [] } });
  });
  await page.route("**/api/chat**", async (route) => {
    if (route.request().method() === "POST") {
      const { action, threadId, settings, actionItemId, status } = route.request().postDataJSON();
      if (action === "setThreadSettings" && threadId === "team") {
        Object.assign(threadOptions.team.settings, settings);
      }
      if (action === "markThreadRead" && threadId === directThreadId) {
        messages.find((message) => message.threadId === directThreadId).readBy = [qaChatCurrentUserId];
      }
      if (action === "updateActionItem" && actionItemId === savedTask.id) {
        savedTask.status = status;
      }
    }
    const payload = createQaChatPayload(messages, { threadIds: ["team", directThreadId], threadOptions });
    payload.threads[0].actionItems = [savedTask];
    await route.fulfill({ json: payload });
  });

  await bootApp(page);
  await page.evaluate((users) => {
    const current = window.platformAuthStore.getCurrentUser();
    const viewer = { ...current, firstName: "QA", lastName: "Viewer", profileImageUrl: "", avatarUrl: "" };
    window.platformAuthStore.writeUsers([viewer, ...users.map((user) => ({ ...user, team: current.team }))]);
    window.platformAuthStore.setCurrentUser(current.id);
  }, [...colleagues, ...nonChatAccounts]);

  const launcher = page.locator(".dashboard-chat-launcher");
  await launcher.click();
  const panel = page.locator(".dashboard-chat-widget.is-open");
  const inbox = panel.locator("[data-dashboard-chat-thread-list]");
  const teamThread = inbox.locator('[data-dashboard-chat-thread="team"]');
  const directThread = inbox.locator(`[data-dashboard-chat-thread="${directThreadId}"]`);
  await expect(teamThread).toBeVisible();
  await expect(directThread).toBeVisible();

  const inboxSearch = panel.locator("[data-dashboard-chat-filter]");
  const inboxSearchIcon = panel.locator(".dashboard-chat-inbox-search > svg.dashboard-chat-search-icon[aria-hidden='true']");
  await expect(inboxSearch).toHaveAttribute("placeholder", "Search");
  await expect(inboxSearchIcon).toBeVisible();
  const iconRight = await inboxSearchIcon.evaluate((icon) => icon.getBoundingClientRect().right);
  const textLeft = await inboxSearch.evaluate((field) => field.getBoundingClientRect().left + parseFloat(getComputedStyle(field).paddingLeft));
  expect(iconRight).toBeLessThan(textLeft);
  await inboxSearch.fill("A new private note");
  await expect(teamThread).toBeHidden();
  await expect(directThread).toBeVisible();
  await inboxSearch.clear();

  await page.setViewportSize({ width: 1165, height: 764 });
  const filter = (key) => panel.locator(`[data-dashboard-chat-thread-filter="${key}"]`);
  const filterMenu = panel.locator('.dashboard-chat-thread-filter-more > summary');
  await filter("unread").click();
  await expect(teamThread).toHaveCount(0);
  await expect(directThread).toBeVisible();
  await filterMenu.click();
  const toolbarBounds = await panel.getByRole("toolbar", { name: "Filter chat conversations" }).boundingBox();
  const triggerBounds = await filterMenu.boundingBox();
  const menuBounds = await panel.getByRole("menu", { name: "More conversation filters" }).boundingBox();
  const triggerRight = triggerBounds.x + triggerBounds.width;
  expect(Math.abs(toolbarBounds.x + toolbarBounds.width - triggerRight)).toBeLessThanOrEqual(4);
  expect(Math.abs(menuBounds.x + menuBounds.width - triggerRight)).toBeLessThanOrEqual(1);
  expect(menuBounds.x).toBeGreaterThanOrEqual(toolbarBounds.x);
  await filter("mentions").click();
  await expect(filter("mentions")).toHaveAttribute("aria-pressed", "true");
  await expect(directThread).toBeVisible();
  await filterMenu.click();
  await filter("pinned").click();
  await expect(teamThread).toBeVisible();
  await expect(directThread).toHaveCount(0);
  await filter("all").click();
  await expect(directThread).toBeVisible();

  const header = panel.locator(".dashboard-chat-widget-header");
  const chatMenu = header.locator('summary[aria-label="Open chat menu"]');
  const searchStrip = panel.getByRole("search", { name: "Current conversation" });
  const searchToggle = searchStrip.getByRole("button", { name: "Search messages", exact: true });
  const searchPanel = panel.locator("[data-dashboard-chat-search-panel]");
  const messageSearch = searchPanel.getByRole("searchbox", { name: "Search messages" });
  const searchNavigation = searchPanel.getByRole("group", { name: "Search result navigation" });
  const searchPosition = searchPanel.locator(".dashboard-chat-search-nav strong");
  const activeMatch = panel.locator('[data-dashboard-chat-search-active="true"]');
  const details = panel.locator(".dashboard-chat-details-panel");
  const title = header.locator(".dashboard-chat-widget-title");
  const titleText = title.locator(".dashboard-chat-header-desktop-label > span");
  await expect(title).toHaveCSS("cursor", "default");
  await expect(title.locator(".dashboard-chat-stack-avatar")).toHaveCSS("cursor", "default");
  await expect(titleText).toHaveCSS("cursor", "default");
  await titleText.hover();
  await expect(title).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await expect(title).toHaveCSS("box-shadow", "none");
  await titleText.click();
  await expect(panel.locator("[data-dashboard-chat-list]")).toHaveAttribute("data-dashboard-chat-active-thread", "team");
  await expect(header.locator(".dashboard-chat-more-menu")).not.toHaveAttribute("open", "");
  await expect(header.getByRole("button", { name: "Search messages", exact: true })).toHaveCount(0);
  await expect(searchToggle).toHaveAttribute("aria-expanded", "false");
  await expect(searchPanel).toHaveCount(0);
  await expect(header.getByRole("button", { name: "Chat info", exact: true })).toHaveCount(0);
  await expect(details).toHaveCount(0);
  const collapsedStripBounds = await searchStrip.boundingBox();
  const headerBounds = await header.boundingBox();
  const collapsedToggleBounds = await searchToggle.boundingBox();
  expect(Math.abs(collapsedStripBounds.y - headerBounds.y - headerBounds.height)).toBeLessThanOrEqual(1);
  expect(collapsedToggleBounds.x - collapsedStripBounds.x).toBeLessThan(44);
  await searchToggle.click();
  await expect(searchToggle).toHaveAttribute("aria-expanded", "true");
  await expect(messageSearch).toBeFocused();
  expect((await searchStrip.boundingBox()).height).toBeCloseTo(collapsedStripBounds.height, 0);
  expect((await searchToggle.boundingBox()).x).toBeCloseTo(collapsedToggleBounds.x, 0);
  const searchPanelBounds = await searchPanel.boundingBox();
  const searchInputBounds = await messageSearch.boundingBox();
  const emptyNavigationBounds = await searchNavigation.boundingBox();
  expect(searchInputBounds.x).toBeGreaterThanOrEqual(collapsedToggleBounds.x + collapsedToggleBounds.width);
  expect(searchInputBounds.width).toBeGreaterThan(searchPanelBounds.width * 0.7);
  expect(searchInputBounds.x + searchInputBounds.width).toBeLessThan(emptyNavigationBounds.x);
  await messageSearch.fill("Recovery");
  await expect(messageSearch).toBeFocused();
  await expect(searchPosition).toHaveText("1 / 2");
  expect((await searchNavigation.boundingBox()).x).toBeCloseTo(emptyNavigationBounds.x, 0);
  await expect(activeMatch).toHaveAttribute("data-dashboard-chat-message-id", "qa-control-first");
  await messageSearch.press("Enter");
  await expect(searchPosition).toHaveText("2 / 2");
  await expect(activeMatch).toHaveAttribute("data-dashboard-chat-message-id", "qa-control-second");
  await messageSearch.press("Shift+Enter");
  await expect(searchPosition).toHaveText("1 / 2");
  await searchPanel.getByRole("button", { name: "Next search result" }).click();
  await expect(searchPosition).toHaveText("2 / 2");
  await searchPanel.getByRole("button", { name: "Previous search result" }).click();
  await expect(searchPosition).toHaveText("1 / 2");
  await messageSearch.clear();
  await messageSearch.pressSequentially("Recovery plan");
  await expect(messageSearch).toHaveValue("Recovery plan");
  await expect(searchPosition).toHaveText("1 / 1");
  await messageSearch.fill("no matching text");
  const history = panel.locator("[data-dashboard-chat-list]");
  const emptySearch = history.locator(".dashboard-chat-conversation-empty");
  await expect(emptySearch.getByText("No matching messages", { exact: true })).toBeVisible();
  await expect(emptySearch.getByText("Try a different search term.", { exact: true })).toBeVisible();
  await expectQaChatConversationEmptyLayout(emptySearch);
  await expect(searchPosition).toHaveText("0 / 0");
  await expect(activeMatch).toHaveCount(0);
  await emptySearch.getByRole("button", { name: "Clear search", exact: true }).click();
  await expect(searchToggle).toHaveAttribute("aria-expanded", "true");
  await expect(messageSearch).toHaveValue("");
  await expect(messageSearch).toBeFocused();
  await expect(emptySearch).toHaveCount(0);
  await expect(history.locator('[data-dashboard-chat-message-id="qa-control-first"]')).toBeVisible();
  await expect(history.locator('[data-dashboard-chat-message-id="qa-control-second"]')).toBeVisible();
  await messageSearch.fill("Recovery");
  await expect(searchPosition).toHaveText("1 / 2");
  await messageSearch.press("Escape");
  await expect(searchPanel).toHaveCount(0);
  await expect(searchToggle).toBeFocused();
  await expect(searchToggle).toHaveAttribute("aria-expanded", "false");
  await expect(panel.locator('[data-dashboard-chat-message-id="qa-control-first"]')).toBeVisible();
  await expect(details).toHaveCount(0);

  await chatMenu.click();
  await expectQaChatConversationMenuActions(header, [
    ["People"],
    ["Shared items"],
    ["Conversation settings", "Notifications and access"],
  ]);
  await header.getByRole("button", { name: "People", exact: true }).click();
  const detailsHeader = details.locator(":scope > header");
  await expect(detailsHeader.getByText("People", { exact: true })).toBeVisible();
  await expect(detailsHeader).not.toContainText(/North Carolina Courage Chat|online|messages/);
  await expect(details.getByRole("tab")).toHaveCount(0);
  await expect(details.getByRole("searchbox")).toHaveCount(0);
  await expect(details.getByText("21 members", { exact: true })).toBeVisible();
  const people = details.locator(".dashboard-chat-details-people");
  const photoRow = people.getByRole("listitem").filter({ hasText: "QA Colleague" });
  const initialsRow = people.getByRole("listitem").filter({ hasText: "QA Viewer" });
  await expect(people.getByRole("listitem")).toHaveCount(21);
  await expect(people).not.toContainText(/Player Portal|Player Legacy|Guest Viewer/);
  await expect(people).not.toContainText(/not read|\bread\b|owner|coach/);
  await expect(photoRow.locator(".dashboard-chat-details-avatar img")).toBeVisible();
  await expect(initialsRow.locator(".dashboard-chat-details-avatar img")).toHaveCount(0);
  const photo = await photoRow.locator(".dashboard-chat-details-avatar").boundingBox();
  const initials = await initialsRow.locator(".dashboard-chat-details-avatar").boundingBox();
  expect(photo.width).toBeGreaterThanOrEqual(30);
  expect(photo.width).toBeLessThanOrEqual(34);
  expect(photo.height).toBeCloseTo(photo.width, 1);
  expect(initials.width).toBeCloseTo(photo.width, 1);
  expect(initials.height).toBeCloseTo(photo.height, 1);
  const initialsOffset = await initialsRow.locator(".dashboard-chat-details-avatar").evaluate((avatar) => {
    const initials = document.createRange();
    initials.selectNodeContents(avatar);
    const text = initials.getBoundingClientRect();
    const bounds = avatar.getBoundingClientRect();
    return {
      horizontal: Math.abs((text.left + text.right - bounds.left - bounds.right) / 2),
      vertical: Math.abs((text.top + text.bottom - bounds.top - bounds.bottom) / 2),
    };
  });
  expect(initialsOffset.horizontal).toBeLessThanOrEqual(1);
  expect(initialsOffset.vertical).toBeLessThanOrEqual(2);
  const detailsContent = details.locator(".dashboard-chat-details-content");
  const topOfHeader = (await detailsHeader.boundingBox()).y;
  const scrollArea = await detailsContent.evaluate((element) => ({ actual: element.scrollHeight, visible: element.clientHeight }));
  expect(scrollArea.actual).toBeGreaterThan(scrollArea.visible);
  const lastMember = people.getByRole("listitem").last();
  await lastMember.scrollIntoViewIfNeeded();
  await expect.poll(() => detailsContent.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
  const memberBounds = await lastMember.boundingBox();
  const contentBounds = await detailsContent.boundingBox();
  expect(memberBounds.y).toBeGreaterThanOrEqual(contentBounds.y);
  expect(memberBounds.y + memberBounds.height).toBeLessThanOrEqual(contentBounds.y + contentBounds.height);
  expect((await detailsHeader.boundingBox()).y).toBeCloseTo(topOfHeader, 0);
  await searchToggle.click();
  await expect(messageSearch).toHaveValue("");
  await messageSearch.fill("Recovery");
  for (const width of [950, 1440]) {
    await page.setViewportSize({ width, height: 850 });
    const bounds = await details.boundingBox();
    expect(bounds.x).toBeGreaterThanOrEqual(0);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(width);
    expect(bounds.y).toBeGreaterThanOrEqual(0);
    expect(bounds.y + bounds.height).toBeLessThanOrEqual(850);
    const chatHeader = await header.boundingBox();
    const conversation = await panel.locator(".dashboard-chat-conversation").boundingBox();
    const strip = await searchPanel.boundingBox();
    const searchBounds = await messageSearch.boundingBox();
    const navigationBounds = await searchPanel.getByRole("group", { name: "Search result navigation" }).boundingBox();
    expect(strip.x).toBeGreaterThanOrEqual(conversation.x - 1);
    expect(strip.x + strip.width).toBeLessThanOrEqual(conversation.x + conversation.width + 1);
    expect(strip.y).toBeGreaterThanOrEqual(chatHeader.y + chatHeader.height - 1);
    expect(searchBounds.x).toBeGreaterThanOrEqual(strip.x);
    expect(searchBounds.x + searchBounds.width).toBeLessThanOrEqual(navigationBounds.x);
    expect(navigationBounds.x + navigationBounds.width).toBeLessThanOrEqual(strip.x + strip.width);
    expect(searchBounds.y).toBeGreaterThanOrEqual(strip.y);
    expect(searchBounds.y + searchBounds.height).toBeLessThanOrEqual(strip.y + strip.height);
    if (width === 1440) {
      expect(bounds.y + 1).toBeGreaterThanOrEqual(chatHeader.y + chatHeader.height);
      expect(bounds.x + 1).toBeGreaterThanOrEqual(conversation.x + conversation.width);
      expect(Math.abs(bounds.y + bounds.height - conversation.y - conversation.height)).toBeLessThanOrEqual(2);
    }
    const clock = await directThread.locator(".dashboard-chat-thread-time").evaluate((time) => ({
      available: time.clientWidth,
      required: time.scrollWidth,
    }));
    expect(clock.available + 1).toBeGreaterThanOrEqual(clock.required);
  }
  await searchToggle.click();
  await expect(searchPanel).toHaveCount(0);
  await detailsContent.press("Escape");
  await expect(details).toHaveCount(0);
  await expect(chatMenu).toBeFocused();
  await chatMenu.click();
  await header.getByRole("button", { name: "Shared items", exact: true }).click();
  await expect(detailsHeader.getByText("Shared items", { exact: true })).toBeVisible();
  await expect(details.getByRole("searchbox")).toHaveCount(0);
  await expect(searchToggle).toBeVisible();
  await expect(searchPanel).toHaveCount(0);
  await expect(details.locator('a[href="https://example.com/recovery"]')).toBeVisible();
  await expect(details.getByText("Tasks", { exact: true })).toBeVisible();
  await expect(details.getByText(savedTask.title, { exact: true })).toBeVisible();
  await expect(details).not.toContainText(/Conversation assistant|Action plan|Player note/);
  await details.getByRole("button", { name: "Done", exact: true }).click();
  await details.getByRole("button", { name: "Reopen", exact: true }).click();
  await expect(details.getByRole("button", { name: "Done", exact: true })).toBeVisible();
  await details.getByRole("button", { name: "Close conversation details" }).click();
  await expect(details).toHaveCount(0);
  await expect(chatMenu).toBeFocused();
  await chatMenu.click();
  await panel.locator("[data-dashboard-chat-open-settings]").click();
  await expect(detailsHeader.getByText("Conversation settings", { exact: true })).toBeVisible();
  await expect(details.getByRole("tab")).toHaveCount(0);
  await expect(details.getByText("This conversation", { exact: true })).toBeVisible();
  await expect(details.getByText("This browser", { exact: true })).toBeVisible();
  const mute = details.getByRole("switch", { name: "Mute alerts", exact: true });
  const pin = details.getByRole("switch", { name: "Pin conversation", exact: true });
  await expect(mute).toHaveAttribute("aria-checked", "false");
  await mute.press("Space");
  await expect(mute).toHaveAttribute("aria-checked", "true");
  await expect(mute).toBeFocused();
  await mute.press("Enter");
  await expect(mute).toHaveAttribute("aria-checked", "false");
  await expect(pin).toHaveAttribute("aria-checked", "true");
  await pin.click();
  await expect(pin).toHaveAttribute("aria-checked", "false");
  await pin.click();
  await expect(pin).toHaveAttribute("aria-checked", "true");
  const browserChoice = (name) => details.getByRole("button", { name, exact: true });
  await expect(browserChoice("All")).toHaveAttribute("aria-pressed", "true");
  await browserChoice("Off").click();
  await expect(browserChoice("Off")).toHaveAttribute("aria-pressed", "true");
  await expect(browserChoice("All")).toHaveAttribute("aria-pressed", "false");
  await browserChoice("Mentions").press("Enter");
  await expect(browserChoice("Mentions")).toHaveAttribute("aria-pressed", "true");
  await expect(browserChoice("Mentions")).toBeFocused();
  await expect(browserChoice("Off")).toHaveAttribute("aria-pressed", "false");
  expect(notificationRequests).toContainEqual(expect.objectContaining({ action: "subscribe", notificationLevel: "mentions" }));
  const diagnostics = details.locator("[data-dashboard-chat-notification-diagnostics]");
  await expect(diagnostics).not.toHaveAttribute("open", "");
  await expect(diagnostics.getByRole("button", { name: "Check status" })).toBeHidden();
  const diagnosticsToggle = diagnostics.getByText("Troubleshoot notifications", { exact: true });
  await diagnosticsToggle.click();
  await expect(diagnostics.getByRole("button", { name: "Check status", exact: true })).toBeVisible();
  await expect(diagnostics.getByRole("button", { name: "Send test notification", exact: true })).toBeVisible();
  await diagnosticsToggle.click();
  await mute.press("Escape");
  await expect(details).toHaveCount(0);
  await expect(chatMenu).toBeFocused();

  const message = panel.locator('[data-dashboard-chat-message-id="qa-control-second"]');
  await message.hover();
  await message.locator('summary[aria-label="Open message actions"]').click();
  await message.getByRole("menuitem", { name: "Reply" }).click();
  const compose = panel.locator("[data-dashboard-chat-input]");
  await expect(compose).toBeFocused();
  const cancelReply = panel.getByRole("button", { name: "Cancel reply" });
  await expect(cancelReply).toBeVisible();
  await cancelReply.click();
  await expect(cancelReply).toHaveCount(0);
  await panel.locator('summary[aria-label="Open emoji picker"]').click();
  await panel.getByRole("button", { name: "Insert 👍" }).click();
  await expect(compose).toHaveValue("👍");
  await expect(compose).toBeFocused();
  await compose.clear();

  await page.setViewportSize({ width: 1165, height: 850 });
  const composerForm = panel.locator("[data-dashboard-chat-form]");
  const singleLineHeight = await expectQaDesktopChatComposerGeometry(composerForm);
  await compose.fill("First line\nSecond line\nThird line");
  const multilineHeight = await expectQaDesktopChatComposerGeometry(composerForm, { singleLine: false });
  expect(multilineHeight).toBeGreaterThan(singleLineHeight);
  await compose.clear();
  const attachmentMenu = composerForm.locator(".dashboard-chat-attachment-menu");
  const addAttachment = attachmentMenu.locator("summary");
  await expect(addAttachment).toHaveAccessibleName("Add attachment");
  for (const [kind, label, expectedAccept] of [
    ["image", "Upload image", "image/*"],
    ["document", "Attach document", ""],
  ]) {
    await addAttachment.click();
    const action = attachmentMenu.locator(`[data-dashboard-chat-attachment-trigger="${kind}"]`);
    await expect(action).toHaveAccessibleName(label);
    const chooserOpened = page.waitForEvent("filechooser", { timeout: 5_000 });
    await action.click();
    const chooser = await chooserOpened;
    expect(await chooser.element().evaluate((input) => input.accept)).toBe(expectedAccept);
    await chooser.setFiles([]);
    await expect(attachmentMenu).not.toHaveAttribute("open", "");
  }

  await searchToggle.click();
  await messageSearch.fill("Recovery");
  await directThread.click();
  await expect(title.locator(".dashboard-chat-header-desktop-label > small")).toHaveCSS("cursor", "default");
  await expect(searchPanel).toHaveCount(0);
  await searchToggle.click();
  await expect(messageSearch).toHaveValue("");
  await searchToggle.click();
  await expect(activeMatch).toHaveCount(0);
  await chatMenu.click();
  await expect(header.getByRole("button", { name: "People", exact: true })).toHaveCount(0);
  await expectQaChatConversationMenuActions(header, [
    ["Shared items"],
    ["Conversation settings", "Notifications and access"],
    ["Archive chat", "Hide from your inbox"],
    ["Delete chat for me", "Clear your copy only"],
    ["Block chat", "Remove this direct chat"],
  ]);
  await header.getByRole("button", { name: "Shared items", exact: true }).click();
  await expect(detailsHeader.getByText("Shared items", { exact: true })).toBeVisible();
  await expect(detailsHeader).not.toContainText("QA Colleague");
  await expect(details.getByRole("tab")).toHaveCount(0);
  await expect(details.getByRole("searchbox")).toHaveCount(0);
  await expect(details.getByText("No shared items yet.")).toBeVisible();
  await expectQaDesktopChatComposerGeometry(composerForm);
  await chatMenu.click();
  await panel.locator("[data-dashboard-chat-open-settings]").click();
  await expect(detailsHeader.getByText("Conversation settings", { exact: true })).toBeVisible();
  await expect(details.getByRole("button", { name: "Edit people" })).toHaveCount(0);
  await expect(details.getByRole("button", { name: "Rename group", exact: true })).toHaveCount(0);
  await expect(details.getByRole("button", { name: "Group image", exact: true })).toHaveCount(0);
  await expect(browserChoice("Mentions")).toHaveAttribute("aria-pressed", "true");
  await browserChoice("All").click();
  await expect(browserChoice("All")).toHaveAttribute("aria-pressed", "true");
  expect(notificationRequests).toContainEqual(expect.objectContaining({ action: "subscribe", notificationLevel: "all" }));
  await details.getByRole("button", { name: "Close conversation details" }).click();

  await expect(filter("unread")).toHaveText("Unread");
  await filter("unread").click();
  const emptyInbox = inbox.locator(".dashboard-chat-thread-empty");
  const emptyTitle = emptyInbox.getByText("No unread conversations", { exact: true });
  await expect(emptyTitle).toBeVisible();
  await expect(emptyInbox).toHaveCSS("box-shadow", "none");
  await expect(emptyInbox).toHaveCSS("border-top-width", "0px");
  await expect(emptyInbox).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  const emptyLayout = await emptyTitle.evaluate((title) => {
    const state = title.closest(".dashboard-chat-thread-empty");
    const listBounds = state.closest("[data-dashboard-chat-thread-list]").getBoundingClientRect();
    const titleText = document.createRange();
    titleText.selectNodeContents(title);
    const titleBounds = titleText.getBoundingClientRect();
    const contentBounds = [...state.children].map((child) => child.getBoundingClientRect()).filter(({ height }) => height > 0);
    const top = Math.min(...contentBounds.map(({ top }) => top));
    const bottom = Math.max(...contentBounds.map(({ bottom }) => bottom));
    return {
      horizontalOffset: (titleBounds.left + titleBounds.right - listBounds.left - listBounds.right) / 2,
      verticalOffset: (top + bottom - listBounds.top - listBounds.bottom) / 2,
    };
  });
  expect(Math.abs(emptyLayout.horizontalOffset)).toBeLessThanOrEqual(2);
  expect(Math.abs(emptyLayout.verticalOffset)).toBeLessThanOrEqual(2);

  const newMessage = panel.getByRole("button", { name: "New message", exact: true });
  await newMessage.click();
  const recipientPicker = panel.getByRole("dialog", { name: "New message" });
  await expect(recipientPicker.getByRole("button", { name: "QA Colleague", exact: true })).toBeVisible();
  await expect(recipientPicker).not.toContainText(/Player Portal|Player Legacy|Guest Viewer/);
  await page.keyboard.press("Escape");
  await expect(newMessage).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(panel).toHaveCount(0);
  await expect(launcher).toBeFocused();
});

test("Chat message timestamp stays inside the message bubble", async ({ page }) => {
  const serverMessages = [
    {
      id: "qa-chat-bubble-time",
      userId: "qa-colleague",
      threadId: "team",
      text: "QA older message keeps its timestamp inside the bubble.",
      createdAt: "2026-06-04T07:45:00.000Z",
      deliveredAt: "2026-06-04T07:45:00.000Z",
      readBy: ["qa-colleague", qaChatCurrentUserId],
      mentionedUserIds: [],
      status: "sent",
      author: {
        id: "qa-colleague",
        firstName: "QA",
        lastName: "Colleague",
        role: "coach",
        status: "active",
      },
    },
  ];

  await installQaChatApiAuth(page);
  await page.route("**/api/chat**", async (route) => {
    await fulfillQaChatPayload(route, serverMessages, { threadIds: ["team"] });
  });

  await bootApp(page);
  await page.locator("[data-dashboard-chat-widget-toggle]").first().click();
  await expect(page.locator(".dashboard-chat-widget.is-open")).toBeVisible();
  const message = page.locator('[data-dashboard-chat-message-id="qa-chat-bubble-time"]');
  await expect(message).toContainText("QA older message keeps its timestamp inside the bubble.");

  const timestamp = message.locator(".dashboard-chat-bubble-footer time");
  await expect(timestamp).toHaveText(/^\d{2}:\d{2}$/);
  await expect(timestamp).not.toContainText("Jun");

  const geometry = await message.evaluate((node) => {
    const surface = node.querySelector(".dashboard-chat-message-content");
    const bubble = surface.getBoundingClientRect();
    const text = surface.querySelector("p").getBoundingClientRect();
    const meta = surface.querySelector(".dashboard-chat-message-footer").getBoundingClientRect();
    const time = surface.querySelector(".dashboard-chat-bubble-footer time").getBoundingClientRect();
    return {
      bubbleWidth: bubble.width,
      rowWidth: node.getBoundingClientRect().width,
      textBottom: text.bottom,
      metaTop: meta.top,
      timeLeft: time.left,
      timeRight: time.right,
      timeBottom: time.bottom,
      bubbleLeft: bubble.left,
      bubbleRight: bubble.right,
      bubbleBottom: bubble.bottom,
    };
  });

  expect(geometry.bubbleWidth).toBeLessThan(geometry.rowWidth);
  expect(geometry.metaTop).toBeGreaterThanOrEqual(geometry.textBottom - 0.5);
  expect(geometry.timeLeft).toBeGreaterThanOrEqual(geometry.bubbleLeft);
  expect(geometry.timeRight).toBeLessThanOrEqual(geometry.bubbleRight);
  expect(geometry.timeBottom).toBeLessThanOrEqual(geometry.bubbleBottom);
});

test("Chat delivery checks stay legible inside the bubble and emoji enters the composer", async ({ page }) => {
  const serverMessages = [
    {
      id: "qa-chat-own-read-status",
      userId: qaChatCurrentUserId,
      threadId: "team",
      text: "QA own message with a read receipt.",
      createdAt: "2026-06-04T08:15:00.000Z",
      deliveredAt: "2026-06-04T08:15:00.000Z",
      readBy: [qaChatCurrentUserId, "qa-colleague"],
      mentionedUserIds: [],
      status: "sent",
      author: {
        id: qaChatCurrentUserId,
        firstName: "Mak",
        lastName: "Lind",
        role: "coach",
        status: "active",
      },
    },
  ];
  const [readMessage] = serverMessages;
  serverMessages.push(
    {
      ...readMessage,
      id: "qa-chat-own-delivered-status",
      text: "QA delivered message.",
      createdAt: "2026-06-04T08:35:00.000Z",
      readBy: [qaChatCurrentUserId],
      delivery: { status: "delivered" },
    },
    {
      ...readMessage,
      id: "qa-chat-own-sent-status",
      text: "QA sent message.",
      createdAt: "2026-06-04T08:55:00.000Z",
      readBy: [qaChatCurrentUserId],
      deliveredAt: "",
      delivery: { status: "sent" },
    },
  );

  await page.setViewportSize({ width: 1165, height: 764 });
  await installQaChatApiAuth(page);
  await page.route("**/api/chat**", async (route) => {
    await fulfillQaChatPayload(route, serverMessages, { threadIds: ["team"] });
  });

  await bootApp(page);
  await page.locator("[data-dashboard-chat-widget-toggle]").first().click();
  await expect(page.locator(".dashboard-chat-widget.is-open")).toBeVisible();

  const message = page.locator('[data-dashboard-chat-message-id="qa-chat-own-read-status"]');
  const status = message.locator('[data-dashboard-chat-message-delivery-status="read"]');
  const delivered = page.locator('[data-dashboard-chat-message-id="qa-chat-own-delivered-status"] [data-dashboard-chat-message-delivery-status="delivered"]');
  const sent = page.locator('[data-dashboard-chat-message-id="qa-chat-own-sent-status"] [data-dashboard-chat-message-delivery-status="sent"]');
  await expect(status).toHaveAttribute("aria-label", "Read by 1");
  await expect(delivered).toHaveAttribute("aria-label", "Delivered");
  await expect(sent).toHaveAttribute("aria-label", "Sent");
  const sentSvg = sent.locator("svg.dashboard-chat-check-cluster");
  const deliveredSvg = delivered.locator("svg.dashboard-chat-check-cluster");
  const readSvg = status.locator("svg.dashboard-chat-check-cluster");
  await expect(sentSvg.locator("path.dashboard-chat-check")).toHaveCount(1);
  const measureReceipt = (icon) => icon.evaluate((svg) => ({
    width: svg.getBoundingClientRect().width,
    ticks: Array.from(svg.querySelectorAll("path.dashboard-chat-check"), (path) => {
      const { left, right, width } = path.getBoundingClientRect();
      const style = getComputedStyle(path);
      return { left, right, width, fill: style.fill, stroke: style.stroke, strokeWidth: parseFloat(style.strokeWidth) };
    }),
  }));
  const sentIcon = await measureReceipt(sentSvg);
  const deliveredIcon = await measureReceipt(deliveredSvg);
  const readIcon = await measureReceipt(readSvg);
  for (const icon of [deliveredIcon, readIcon]) {
    expect(icon.ticks).toHaveLength(2);
    expect(icon.width).toBeLessThan(sentIcon.width * 1.6);
    const [first, second] = icon.ticks;
    expect(first.width).toBeGreaterThan(0);
    expect(second.width).toBeGreaterThan(0);
    expect(second.left).toBeGreaterThan(first.left);
    expect(second.left).toBeLessThan(first.right);
    expect(second.fill).toBe(first.fill);
  }
  expect(deliveredIcon.ticks[0].fill).toBe(sentIcon.ticks[0].fill);
  expect(deliveredIcon.ticks.every(({ stroke }) => stroke === "none")).toBe(true);
  expect(readIcon.ticks.every(({ fill, stroke, strokeWidth }) => strokeWidth > 0 && stroke === fill)).toBe(true);
  const [red, green, blue] = readIcon.ticks[0].fill.match(/\d+/g).map(Number);
  expect(blue - red).toBeGreaterThan(45);
  expect(blue - green).toBeGreaterThan(25);

  const statusGeometry = await message.evaluate((node) => {
    const bubble = node.querySelector(".dashboard-chat-message-content");
    const footer = bubble.querySelector(".dashboard-chat-message-footer");
    const time = footer.querySelector("time");
    const check = footer.querySelector(".dashboard-chat-check");
    const timeRect = time.getBoundingClientRect();
    const checkRect = footer.querySelector(".dashboard-chat-check-cluster").getBoundingClientRect();
    const bubbleRect = bubble.getBoundingClientRect();
    const luminance = (color) => {
      const weights = [0.2126, 0.7152, 0.0722];
      return color.match(/[\d.]+/g).slice(0, 3).reduce((sum, part, index) => {
        const channel = Number(part) / 255;
        const linear = channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
        return sum + linear * weights[index];
      }, 0);
    };
    const bubbleColor = getComputedStyle(bubble).backgroundColor;
    const timeColor = getComputedStyle(time).color;
    const checkColor = getComputedStyle(check).fill;
    const contrastOnBubble = (color) => {
      const foreground = luminance(color);
      const background = luminance(bubbleColor);
      return (Math.max(foreground, background) + 0.05) / (Math.min(foreground, background) + 0.05);
    };
    return {
      timeRight: timeRect.right,
      timeCenter: timeRect.top + timeRect.height / 2,
      checkLeft: checkRect.left,
      checkRight: checkRect.right,
      checkCenter: checkRect.top + checkRect.height / 2,
      bubbleRight: bubbleRect.right,
      timeContrast: contrastOnBubble(timeColor),
      checkContrast: contrastOnBubble(checkColor),
      timeColor,
      checkColor,
      bubbleColor,
    };
  });

  expect(statusGeometry.checkLeft).toBeGreaterThanOrEqual(statusGeometry.timeRight - 0.5);
  expect(statusGeometry.checkRight).toBeLessThanOrEqual(statusGeometry.bubbleRight);
  expect(Math.abs(statusGeometry.checkCenter - statusGeometry.timeCenter)).toBeLessThanOrEqual(3);
  expect(statusGeometry.timeContrast, `${statusGeometry.timeColor} on ${statusGeometry.bubbleColor}`).toBeGreaterThanOrEqual(4.5);
  expect(statusGeometry.checkContrast, `${statusGeometry.checkColor} on ${statusGeometry.bubbleColor}`).toBeGreaterThanOrEqual(3);

  const conversation = page.locator(".dashboard-chat-conversation");
  const emojiMenu = conversation.locator(".dashboard-chat-emoji-menu");
  const picker = emojiMenu.getByRole("menu", { name: "Insert emoji" });
  const face = picker.locator(".dashboard-chat-emoji-section.is-faces").getByRole("button", { name: "Insert 😀" });
  const stopwatch = picker.locator(".dashboard-chat-emoji-section.is-football").getByRole("button", { name: "Insert ⏱️" });
  const composer = conversation.locator("[data-dashboard-chat-input]");
  const pickerWidths = [];
  for (const width of [1165, 950]) {
    await page.setViewportSize({ width, height: 764 });
    await emojiMenu.locator("summary").click();
    await expect(picker).toBeVisible();
    await picker.evaluate((menu) => { menu.scrollTop = 0; });
    await page.mouse.move(0, 0);
    const atRest = await face.evaluate((button) => {
      const style = getComputedStyle(button);
      return {
        fontSize: parseFloat(style.fontSize),
        backgroundColor: style.backgroundColor,
        backgroundImage: style.backgroundImage,
        boxShadow: style.boxShadow,
        hasVisibleBorder: parseFloat(style.borderTopWidth) > 0 && style.borderTopColor !== "rgba(0, 0, 0, 0)",
      };
    });
    expect(atRest.fontSize).toBeGreaterThanOrEqual(22);
    expect(atRest.backgroundColor).toBe("rgba(0, 0, 0, 0)");
    expect(atRest.backgroundImage).toBe("none");
    expect(atRest.boxShadow).toBe("none");
    expect(atRest.hasVisibleBorder).toBe(false);

    const bounds = await picker.boundingBox();
    const pane = await conversation.boundingBox();
    pickerWidths.push(bounds.width);
    expect(bounds.x).toBeGreaterThanOrEqual(pane.x - 1);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(pane.x + pane.width + 1);
    expect(bounds.y).toBeGreaterThanOrEqual(pane.y - 1);
    expect(bounds.y + bounds.height).toBeLessThanOrEqual(pane.y + pane.height + 1);
    expect(bounds.height).toBeLessThanOrEqual(304);
    const scroll = await picker.evaluate((menu) => ({
      overflowsVertically: menu.scrollHeight > menu.clientHeight,
      overflowsHorizontally: menu.scrollWidth > menu.clientWidth + 1,
    }));
    expect(scroll.overflowsVertically).toBe(true);
    expect(scroll.overflowsHorizontally).toBe(false);

    await expect(stopwatch).not.toBeInViewport({ ratio: 0.99 });
    await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
    await page.mouse.wheel(0, 800);
    await expect.poll(() => picker.evaluate((menu) => menu.scrollTop)).toBeGreaterThan(0);
    await expect(stopwatch).toBeInViewport({ ratio: 0.99 });
    await stopwatch.click();
    await expect(composer).toHaveValue("⏱️");
    await expect(composer).toBeFocused();
    await expect(emojiMenu).not.toHaveAttribute("open", "");
    await composer.clear();
  }
  expect(pickerWidths[1]).toBeLessThan(pickerWidths[0]);
});

test("Chat compose send preserves drafts, mentions and mobile composer bounds", async ({ page }) => {
  const directThreadId = "dm:dev-user-mak:qa-chat-ceri";
  const now = new Date().toISOString();
  const serverMessages = [
    {
      id: "qa-chat-draft-team",
      userId: "qa-chat-ceri",
      threadId: "team",
      text: "Team draft test anchor",
      createdAt: now,
      deliveredAt: now,
      readBy: [qaChatCurrentUserId],
      mentionedUserIds: [],
      author: { id: "qa-chat-ceri", firstName: "Ceri", lastName: "Bowley", role: "scout", status: "active" },
    },
    {
      id: "qa-chat-draft-direct",
      userId: "qa-chat-ceri",
      threadId: directThreadId,
      text: "Direct draft test anchor",
      createdAt: new Date(Date.parse(now) - 1000).toISOString(),
      deliveredAt: now,
      readBy: [qaChatCurrentUserId],
      mentionedUserIds: [],
      author: { id: "qa-chat-ceri", firstName: "Ceri", lastName: "Bowley", role: "scout", status: "active" },
    },
  ];

  await installQaChatApiAuth(page);
  await page.route("**/api/chat**", async (route) => {
    await fulfillQaChatPayload(route, serverMessages, {
      threadIds: ["team", directThreadId],
      threadOptions: {
        [directThreadId]: {
          title: "Direct message",
          participants: [
            { userId: qaChatCurrentUserId, participantRole: "member" },
            { userId: "qa-chat-ceri", participantRole: "member", firstName: "Ceri", lastName: "Bowley" },
          ],
        },
      },
    });
  });

  await bootApp(page);
  await page.evaluate(() => {
    const currentUser = window.platformAuthStore.getCurrentUser?.() || {};
    window.platformAuthStore.writeUsers?.([
      {
        ...currentUser,
        id: "dev-user-mak",
        firstName: currentUser.firstName || "Mak",
        lastName: currentUser.lastName || "Lind",
        role: "team-admin",
        status: "active",
      },
      {
        id: "qa-chat-ceri",
        firstName: "Ceri",
        lastName: "Bowley",
        role: "scout",
        status: "active",
        team: currentUser.team || "North Carolina Courage",
      },
    ]);
    window.platformAuthStore.setCurrentUser?.("dev-user-mak");
  });
  await page.locator("[data-dashboard-chat-widget-toggle]").first().click();
  await expect(page.locator(".dashboard-chat-widget.is-open")).toBeVisible();

  const composer = page.locator("[data-dashboard-chat-input]");
  await composer.fill("Team conversation draft");
  await page.locator(`[data-dashboard-chat-thread="${directThreadId}"]`).click();
  await expect(composer).toHaveValue("");
  await composer.fill("Direct conversation draft");
  await page.locator('[data-dashboard-chat-thread="team"]').click();
  await expect(composer).toHaveValue("Team conversation draft");
  await page.locator(`[data-dashboard-chat-thread="${directThreadId}"]`).click();
  await expect(composer).toHaveValue("Direct conversation draft");

  await page.locator('[data-dashboard-chat-thread="team"]').click();
  await composer.fill("@Ce");
  const mentionPicker = page.locator("[data-dashboard-chat-mention-picker]");
  await expect(mentionPicker).toBeVisible();
  await expect(mentionPicker.locator("[data-dashboard-chat-mention-option]:visible").first()).toContainText("Ceri Bowley");
  await composer.press("Enter");
  await expect(composer).toHaveValue(/^@Ceri\.Bowley /);

  await page.locator(".dashboard-chat-emoji-menu summary").click();
  await page.locator('[data-dashboard-chat-emoji="⚽"]').click();
  await expect(composer).toHaveValue(/⚽$/);

  await page.setViewportSize({ width: 390, height: 844 });
  const mobileBounds = await page.locator(".dashboard-chat-widget.is-open").evaluate((widget) => {
    const root = widget.closest(".dashboard-chat-widget-root");
    const form = widget.querySelector("[data-dashboard-chat-form]");
    const textarea = widget.querySelector("[data-dashboard-chat-input]");
    const rootRect = root?.getBoundingClientRect();
    const rootStyles = root ? window.getComputedStyle(root) : null;
    const widgetRect = widget.getBoundingClientRect();
    const formRect = form?.getBoundingClientRect();
    const textareaRect = textarea?.getBoundingClientRect();
    return {
      viewportWidth: window.innerWidth,
      viewportHeight: window.innerHeight,
      rootTop: rootRect?.top || 0,
      rootBottom: rootRect?.bottom || 0,
      rootHeight: rootRect?.height || 0,
      rootStyleHeight: rootStyles?.height || "",
      rootStyleTop: rootStyles?.top || "",
      rootStyleBottom: rootStyles?.bottom || "",
      widgetLeft: widgetRect.left,
      widgetRight: widgetRect.right,
      widgetBottom: widgetRect.bottom,
      formTop: formRect?.top || 0,
      formBottom: formRect?.bottom || 0,
      textareaBottom: textareaRect?.bottom || 0,
    };
  });
  expect(mobileBounds.widgetLeft).toBeGreaterThanOrEqual(0);
  expect(mobileBounds.widgetRight).toBeLessThanOrEqual(mobileBounds.viewportWidth + 1);
  expect(mobileBounds.widgetBottom, JSON.stringify(mobileBounds)).toBeLessThanOrEqual(mobileBounds.viewportHeight + 1);
  expect(mobileBounds.formTop).toBeGreaterThanOrEqual(0);
  expect(mobileBounds.formBottom).toBeLessThanOrEqual(mobileBounds.viewportHeight + 1);
  expect(mobileBounds.textareaBottom).toBeLessThanOrEqual(mobileBounds.viewportHeight + 1);
});

test("Chat message grouping hover keeps message geometry stable", async ({ page }) => {
  const nowMs = Date.now();
  const serverMessages = Array.from({ length: 18 }, (_, index) => {
    const isOwnMessage = index % 4 === 1;
    const createdAt = new Date(nowMs + index * 1000).toISOString();
    return {
      id: `qa-chat-message-hover-${nowMs}-${index}`,
      userId: isOwnMessage ? qaChatCurrentUserId : "qa-colleague",
      threadId: "team",
      text: `QA message hover stability line ${index + 1} with enough text to make the bubble menu edge meaningful`,
      createdAt,
      deliveredAt: createdAt,
      readBy: ["qa-colleague", qaChatCurrentUserId],
      mentionedUserIds: [],
      status: "sent",
      author: {
        id: isOwnMessage ? qaChatCurrentUserId : "qa-colleague",
        firstName: isOwnMessage ? "Mak" : "QA",
        lastName: isOwnMessage ? "Lind" : "Colleague",
        role: "coach",
        status: "active",
      },
    };
  });
  const chatActionPayloads = [];

  await installQaChatApiAuth(page);
  await page.route("**/api/chat**", async (route) => {
    const request = route.request();
    if (request.method() === "POST") {
      const payload = request.postDataJSON();
      chatActionPayloads.push(payload);
      if (payload.action === "markThreadRead") {
        serverMessages.forEach((message) => {
          if (getQaChatMessageThreadId(message) === (payload.threadId || "team")) {
            message.readBy = Array.from(new Set([...(message.readBy || []), qaChatCurrentUserId]));
          }
        });
      } else if (payload.action === "addReaction" || payload.action === "removeReaction") {
        const message = serverMessages.find((candidate) => candidate.id === payload.messageId);
        if (message && payload.reaction) {
          const reactions = { ...(message.reactions || {}) };
          const currentSet = new Set(reactions[payload.reaction] || []);
          if (payload.action === "addReaction") {
            currentSet.add(qaChatCurrentUserId);
          } else {
            currentSet.delete(qaChatCurrentUserId);
          }
          reactions[payload.reaction] = Array.from(currentSet);
          message.reactions = reactions;
        }
      }
    }
    await fulfillQaChatPayload(route, serverMessages, { threadIds: ["team"] });
  });

  await bootApp(page);
  await page.locator("[data-dashboard-chat-widget-toggle]").first().click();
  await expect(page.locator(".dashboard-chat-widget.is-open")).toBeVisible();
  await expect(page.locator("[data-dashboard-chat-list]")).toContainText("QA message hover stability line 18");
  await page.waitForTimeout(120);

  const baseline = await readQaChatMessageGeometry(page);
  expect(baseline.items.length).toBeGreaterThanOrEqual(2);
  expect(baseline.listWidth).toBeGreaterThan(0);
  baseline.items.forEach((item) => {
    expect(item.transform, `${item.messageId}: baseline transform`).toBe("none");
    expect(item.width, `${item.messageId}: message card should use the row width`).toBeGreaterThan(baseline.listWidth * 0.88);
    expect(item.bubbleWidth, `${item.messageId}: message bubble should use the row width`).toBeGreaterThan(baseline.listWidth * 0.88);
  });

  const hoverTargets = baseline.items.slice(0, Math.min(4, baseline.items.length)).map((item) => ({
    messageId: item.messageId,
    x: item.left + item.width - 12,
    y: Math.min(
      baseline.listTop + baseline.listHeight - 8,
      Math.max(baseline.listTop + 8, item.top + Math.min(18, Math.max(8, item.height / 2)))
    ),
  }));
  for (const [index, target] of hoverTargets.entries()) {
    await page.mouse.move(target.x, target.y);
    await expect
      .poll(
        () =>
          page.evaluate(
            ({ x, y }) =>
              document.elementFromPoint(x, y)?.closest("[data-dashboard-chat-message-card]")?.getAttribute("data-dashboard-chat-message-id") || "",
            { x: target.x, y: target.y }
          ),
        { timeout: 2_000 }
      )
      .toBe(target.messageId);
    await page.waitForTimeout(index === 0 ? 150 : 50);
    if (index === 0) {
      let hoverActionMetrics = null;
      await expect
        .poll(
          async () => {
            const metrics = await page.evaluate((messageId) => {
              const card = document.querySelector(`[data-dashboard-chat-message-id="${messageId}"]`);
              const menu = card?.querySelector(".dashboard-chat-message-menu");
              const menuSummary = menu?.querySelector("summary");
              const menuRect = menuSummary?.getBoundingClientRect();
              return {
                menuLabel: menuSummary?.getAttribute("aria-label") || "",
                menuOpacity: Number(menu ? window.getComputedStyle(menu).opacity : 0),
                menuWidth: menuRect?.width || 0,
                menuHeight: menuRect?.height || 0,
                quickReactionPresent: Boolean(card?.querySelector(".dashboard-chat-message-reaction-menu")),
                quickReactionPanelPresent: Boolean(card?.querySelector(".dashboard-chat-message-reaction-panel .dashboard-chat-reactions")),
              };
            }, target.messageId);
            if (metrics.menuOpacity > 0.9) {
              hoverActionMetrics = metrics;
            }
            return metrics.menuOpacity;
          },
          { timeout: 2_000 }
        )
        .toBeGreaterThan(0.9);

      expect(hoverActionMetrics.menuLabel).toBe("Open message actions");
      expect(hoverActionMetrics.menuOpacity).toBeGreaterThan(0.9);
      expect(hoverActionMetrics.menuWidth).toBeLessThanOrEqual(24);
      expect(hoverActionMetrics.menuHeight).toBeLessThanOrEqual(24);
      expect(hoverActionMetrics.quickReactionPresent).toBe(false);
      expect(hoverActionMetrics.quickReactionPanelPresent).toBe(false);
    }
    const hovered = await readQaChatMessageGeometry(page);
    expectQaChatMessageGeometryStable(baseline, hovered, `message hover ${index + 1}`);
  }

  const reactionTargetId = hoverTargets[0]?.messageId || "";
  await page.locator(`[data-dashboard-chat-message-id="${reactionTargetId}"] .dashboard-chat-message-menu > summary`).click();
  const reactionButton = page
    .locator(
      `[data-dashboard-chat-message-id="${reactionTargetId}"] .dashboard-chat-menu-reaction-group [data-dashboard-message-reaction="${reactionTargetId}"][data-dashboard-reaction-key]`
    )
    .first();
  await expect(reactionButton).toBeVisible();
  const reactionKey = await reactionButton.getAttribute("data-dashboard-reaction-key");
  await reactionButton.click();
  await expect
    .poll(
      () =>
        chatActionPayloads.some(
          (payload) => payload.action === "addReaction" && payload.messageId === reactionTargetId && payload.reaction === reactionKey
        ),
      { timeout: 2_000 }
    )
    .toBe(true);

  const latest = page.locator(`[data-dashboard-chat-message-id="${serverMessages.at(-1).id}"]`);
  const latestMenu = latest.locator(".dashboard-chat-message-menu-panel");
  const menuTrigger = latest.locator(".dashboard-chat-message-menu > summary");
  const chatMenu = page.locator('summary[aria-label="Open chat menu"]');
  const details = page.locator(".dashboard-chat-details-panel");
  for (const width of [1165, 950]) {
    await page.setViewportSize({ width, height: 764 });
    if (width === 1165) {
      await chatMenu.click();
      await page.locator("[data-dashboard-chat-open-shared]").click();
      await expect(details).toBeVisible();
    }
    await latest.scrollIntoViewIfNeeded();
    await latest.hover();
    await menuTrigger.click();
    await expect(latestMenu).toBeVisible();
    const reactionRow = latestMenu.locator(".dashboard-chat-menu-reaction-group");
    await expect(reactionRow.locator("[data-dashboard-reaction-key]")).toHaveCount(4);
    for (const name of ["Seen", "Agree", "Done", "Question"]) {
      await expect(reactionRow.getByRole("button", { name, exact: true })).toBeVisible();
    }
    const menuBounds = await latestMenu.boundingBox();
    const historyBounds = await page.locator("[data-dashboard-chat-list]").boundingBox();
    const replyBounds = await latestMenu.getByRole("menuitem", { name: "Reply" }).boundingBox();
    const reactions = await reactionRow.locator("[data-dashboard-reaction-key]").evaluateAll((buttons) => buttons.map((button) => {
      const bounds = button.getBoundingClientRect();
      const x = bounds.left + bounds.width / 2;
      const y = bounds.top + bounds.height / 2;
      return { centerY: y, bottom: bounds.bottom, reachable: button.contains(document.elementFromPoint(x, y)) };
    }));
    expect(menuBounds.x).toBeGreaterThanOrEqual(historyBounds.x);
    expect(menuBounds.x + menuBounds.width).toBeLessThanOrEqual(historyBounds.x + historyBounds.width);
    expect(menuBounds.y).toBeGreaterThanOrEqual(historyBounds.y);
    expect(menuBounds.y + menuBounds.height).toBeLessThanOrEqual(historyBounds.y + historyBounds.height);
    expect(reactions.every(({ reachable }) => reachable)).toBe(true);
    const centers = reactions.map(({ centerY }) => centerY);
    expect(Math.max(...centers) - Math.min(...centers)).toBeLessThanOrEqual(1);
    expect(Math.max(...reactions.map(({ bottom }) => bottom))).toBeLessThanOrEqual(replyBounds.y);
    await expect(latestMenu.getByRole("menuitem", { name: "Create task" })).toBeVisible();
    await expect(latestMenu.getByText(/^(Promote|Review|Player note)$/)).toHaveCount(0);
    const reply = latestMenu.getByRole("menuitem", { name: "Reply" });
    await reply.focus();
    await page.keyboard.press("ArrowDown");
    await expect(latestMenu.getByRole("menuitem", { name: "Edit" })).toBeFocused();
    await page.keyboard.press("ArrowUp");
    await expect(reply).toBeFocused();
    if (width === 1165) {
      await page.keyboard.press("Tab");
      await expect(latestMenu.getByRole("menuitem", { name: "Edit" })).toBeFocused();
    }
    await page.keyboard.press("Escape");
    await expect(latestMenu).toBeHidden();
    await expect(menuTrigger).toBeFocused();
    if (width === 1165) {
      await details.getByRole("button", { name: "Close conversation details" }).click();
    }
  }
  await menuTrigger.press("Enter");
  await expect(latestMenu).toBeVisible();
  await latestMenu.getByRole("menuitem", { name: "Create task" }).click();
  await expect.poll(() => chatActionPayloads.some((payload) => (
    payload.action === "createActionItem" && payload.messageId === serverMessages.at(-1).id
  ))).toBe(true);
});

test("Chat launcher thread hover keeps conversation geometry stable", async ({ page }) => {
  test.setTimeout(90_000);
  const nowMs = Date.now();
  const threadIds = ["team", "medical", "training", "matchday", "dm:qa-austin"];
  const threadOptions = {
    team: { type: "team", title: "North Carolina Courage Chat" },
    medical: { type: "group", title: "Medical staff" },
    training: { type: "group", title: "Training planning" },
    matchday: { type: "group", title: "Matchday staff" },
    "dm:qa-austin": {
      type: "dm",
      title: "Austin Da Luz",
      participants: [{ userId: qaChatCurrentUserId }, { userId: "qa-chat-austin" }],
    },
  };
  const serverMessages = threadIds.map((threadId, index) => {
    const createdAt = new Date(nowMs + index * 1000).toISOString();
    const isOwnMessage = index === 2;
    return {
      id: `qa-chat-hover-stable-${nowMs}-${index}`,
      userId: isOwnMessage ? qaChatCurrentUserId : "qa-colleague",
      threadId,
      text: `QA hover stable message ${index + 1}`,
      createdAt,
      deliveredAt: createdAt,
      readBy: ["qa-colleague", qaChatCurrentUserId],
      mentionedUserIds: [],
      status: "sent",
      author: {
        id: isOwnMessage ? qaChatCurrentUserId : "qa-colleague",
        firstName: isOwnMessage ? "Mak" : "QA",
        lastName: isOwnMessage ? "Lind" : "Colleague",
        role: "coach",
        status: "active",
      },
    };
  });

  await installQaChatApiAuth(page);
  await page.route("**/api/chat**", async (route) => {
    const request = route.request();
    if (request.method() === "POST") {
      const payload = request.postDataJSON();
      if (payload.action === "markThreadRead") {
        serverMessages.forEach((message) => {
          if (getQaChatMessageThreadId(message) === (payload.threadId || "team")) {
            message.readBy = Array.from(new Set([...(message.readBy || []), qaChatCurrentUserId]));
          }
        });
      }
    }

    await fulfillQaChatPayload(route, serverMessages, { threadIds, threadOptions });
  });

  await bootApp(page);
  await page.locator("[data-dashboard-chat-widget-toggle]").first().click();
  await expect(page.locator(".dashboard-chat-widget.is-open")).toBeVisible();
  const threads = page.locator("[data-dashboard-chat-thread]");
  await expect(threads.nth(4)).toBeVisible();
  await page.waitForTimeout(120);

  const baseline = await readQaChatThreadGeometry(page);
  expect(baseline.items.length).toBeGreaterThanOrEqual(5);
  baseline.items.forEach((item) => {
    expect(item.transform, `${item.threadId}: baseline transform`).toBe("none");
  });

  const hoverTargets = baseline.items.slice(0, Math.min(5, baseline.items.length)).map((item) => ({
    threadId: item.threadId,
    x: item.left + item.width / 2,
    y: item.top + item.height / 2,
  }));
  for (const [index, target] of hoverTargets.entries()) {
    await page.mouse.move(target.x, target.y);
    await expect
      .poll(
        () =>
          page.evaluate(
            ({ x, y }) =>
              document.elementFromPoint(x, y)?.closest("[data-dashboard-chat-thread]")?.getAttribute("data-dashboard-chat-thread") || "",
            { x: target.x, y: target.y }
          ),
        { timeout: 2_000 }
      )
      .toBe(target.threadId);
    await page.waitForTimeout(40);
    const hovered = await readQaChatThreadGeometry(page);
    expectQaChatThreadGeometryStable(baseline, hovered, `thread hover ${index + 1}`);
  }
});

test("Chat group creator creates a focused group from New message", async ({ page }) => {
  const groupTitle = `QA Group ${Date.now()}`;
  const chatActions = [];
  const createdThreads = [];
  const groupPhoto = {
    name: "qa-group-photo.png",
    mimeType: "image/png",
    buffer: Buffer.from([
      "iVBORw0KGgoAAAANSUhEUgAAABgAAAAYCAIAAABvFaqvAAAAcklEQVR4nK3MyQ2AMAwEwHRBa/RAnymCJ5UQiYgjOLZ3bWneU5ZtTVFSlnrsCVFbEqJriUb3",
      "EoreCx8NCxn9FyYSFziaLVikLECkL97IXFyRZ7Ej52JE/kWLoGUaoYscEYsQccsY0csniixPFFx6FF+aE3U3s85GRzQjAAAAAElFTkSuQmCC",
    ].join(""), "base64"),
  };
  const expectDecodedPhoto = async (image) => {
    await expect(image).toBeVisible();
    await expect.poll(() => image.evaluate((element) => element.complete ? element.naturalWidth : 0)).toBeGreaterThan(0);
  };

  await page.setViewportSize({ width: 1165, height: 764 });
  await installQaChatApiAuth(page);
  await page.route("**/api/chat**", async (route) => {
    const request = route.request();
    if (request.method() === "GET") {
      await route.fulfill({
        contentType: "application/json",
        body: JSON.stringify({ ok: true, threads: createdThreads, messages: [], pagination: {} }),
      });
      return;
    }

    let payload = {};
    try {
      payload = request.postDataJSON();
    } catch {
      payload = {};
    }
    chatActions.push(payload);

    if (payload.action !== "createThread") {
      await route.fulfill({
        contentType: "application/json",
        body: JSON.stringify({ ok: true, threads: createdThreads, messages: [], pagination: {} }),
      });
      return;
    }

    const participantIds = Array.isArray(payload.participantIds) ? payload.participantIds : [];
    const thread = {
      id: `db-${payload.threadId || "qa-group"}`,
      threadId: payload.threadId || "qa-group",
      legacyThreadId: payload.threadId || "qa-group",
      type: payload.type || "group",
      title: payload.title || groupTitle,
      visibility: payload.visibility || "members",
      messageCount: 0,
      participants: participantIds.map((userId, index) => ({
        userId,
        participantRole: index === 0 ? "owner" : "member",
        joinedAt: new Date().toISOString(),
      })),
      permissions: { canManageParticipants: true },
      metadata: {
        legacyThreadId: payload.threadId || "qa-group",
        avatarLabel: payload.avatarLabel || "",
        avatarImage: payload.avatarImage || "",
      },
    };
    createdThreads.push(thread);

    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({ ok: true, thread, threads: [thread], messages: [], pagination: {} }),
    });
  });

  await bootApp(page);
  await page.waitForFunction(() => Boolean(window.platformAuthStore), null, { timeout: 15_000 });
  await page.evaluate(() => {
    window.platformAuthStore.getAccessToken = async () => "qa-chat-token";
    window.platformAuthStore.refreshAccessToken = async () => "qa-chat-token";
    const currentUser = window.platformAuthStore.getCurrentUser?.() || {};
    const teammates = [
      {
        ...currentUser,
        id: currentUser.id || "dev-user-mak",
        firstName: currentUser.firstName || "Mak",
        lastName: currentUser.lastName || "Lind",
        status: "active",
      },
      {
        id: "qa-chat-zoe",
        firstName: "Zoe",
        lastName: "Zimmer",
        role: "coach",
        status: "active",
        team: currentUser.team || "North Carolina Courage",
      },
      {
        id: "qa-chat-ceri",
        firstName: "Ceri",
        lastName: "Bowley",
        role: "scout",
        status: "active",
        team: currentUser.team || "North Carolina Courage",
      },
      {
        id: "qa-chat-austin",
        firstName: "Austin",
        lastName: "Da Luz",
        role: "scout",
        status: "active",
        team: currentUser.team || "North Carolina Courage",
      },
      ...Array.from({ length: 18 }, (_, index) => ({
        id: `qa-chat-staff-${index + 1}`,
        firstName: "Jamie",
        lastName: `Staff ${String(index + 1).padStart(2, "0")}`,
        role: "coach",
        status: "active",
        team: currentUser.team || "North Carolina Courage",
      })),
    ];
    window.platformAuthStore.writeUsers?.(teammates);
    window.platformAuthStore.setCurrentUser?.(currentUser.id || "dev-user-mak");
  });

  await page.locator("[data-dashboard-chat-widget-toggle]").first().click();
  await expect(page.locator(".dashboard-chat-widget.is-open")).toBeVisible();
  await page.getByRole("button", { name: "New message", exact: true }).click();
  const newGroup = page.getByRole("button", { name: "New group", exact: true });
  await expect(newGroup).toBeVisible();
  await expect(newGroup).not.toHaveCSS("font-size", "0px");
  await newGroup.click();

  const overlay = page.getByRole("dialog", { name: "New group" });
  await expect(overlay).toBeVisible();
  const groupName = overlay.getByRole("textbox", { name: "Group name" });
  const search = overlay.getByRole("searchbox", { name: "Add people" });
  const searchIcon = overlay.locator(".dashboard-chat-group-search-field .dashboard-chat-search-icon");
  const photoInput = overlay.locator("[data-dashboard-chat-group-photo-input]");
  const photoPreview = overlay.locator("[data-dashboard-chat-group-photo-preview]");
  const removePhoto = overlay.getByRole("button", { name: "Remove group photo", exact: true });
  await expect(search).toHaveAttribute("placeholder", "Search");
  await expect(searchIcon).toBeVisible();
  const searchIconRight = await searchIcon.evaluate((icon) => icon.getBoundingClientRect().right);
  const searchTextLeft = await search.evaluate((input) => input.getBoundingClientRect().left + parseFloat(getComputedStyle(input).paddingLeft));
  expect(searchIconRight).toBeLessThan(searchTextLeft);
  const rows = overlay.locator("[data-dashboard-chat-group-user-search]");
  const ceri = rows.filter({ hasText: "Ceri Bowley" });
  const zoe = rows.filter({ hasText: "Zoe Zimmer" });
  const selectedMembers = overlay.locator("[data-dashboard-chat-group-selected-list]");
  const createGroup = overlay.getByRole("button", { name: "Create group", exact: true });
  const cancel = overlay.getByRole("button", { name: "Cancel", exact: true });
  const newMessage = page.getByRole("button", { name: "New message", exact: true });
  const ceriCheckbox = ceri.getByRole("checkbox", { name: "Ceri Bowley", exact: true });

  await expect(groupName).toBeFocused();
  await expect(createGroup).toBeDisabled();
  await expect(rows).toHaveCount(21);
  await expect(rows.last()).toContainText("Zoe Zimmer");
  await groupName.fill("A");
  await groupName.press("Enter");
  await expect(search).toBeFocused();
  await search.press("Enter");
  await expect(overlay.getByRole("checkbox", { name: "Austin Da Luz" })).toBeFocused();
  await ceriCheckbox.press("Space");
  await expect(ceriCheckbox).toBeChecked();
  await expect(createGroup).toBeDisabled();
  await groupName.fill(groupTitle);
  await expect(createGroup).toBeEnabled();
  await createGroup.press("Tab");
  await expect(overlay.getByRole("button", { name: "Close new group dialog" })).toBeFocused();

  await search.fill("zimmer");
  await expect(ceri).toBeHidden();
  await expect(zoe).toBeVisible();
  await expect(selectedMembers).toContainText("Ceri Bowley");
  await zoe.click();
  await expect(selectedMembers).toContainText("Zoe Zimmer");
  await search.fill("no matching teammate");
  await expect(overlay.getByText("No teammates match your search.", { exact: true })).toBeVisible();
  await expect(overlay.getByText("2 selected", { exact: true })).toBeVisible();
  await search.clear();

  const roster = overlay.locator("[data-dashboard-chat-group-member-list]");
  const dialogBounds = await overlay.boundingBox();
  const selectedBounds = await selectedMembers.boundingBox();
  const initialCreateBounds = await createGroup.boundingBox();
  const cancelBounds = await cancel.boundingBox();
  const chipBounds = await selectedMembers.getByRole("button", { name: "Remove Ceri Bowley" }).boundingBox();
  expect(cancelBounds.height).toBeCloseTo(initialCreateBounds.height, 0);
  expect(chipBounds.height).toBeLessThan(cancelBounds.height);
  await expect.poll(() => roster.evaluate((list) => list.scrollHeight - list.clientHeight)).toBeGreaterThan(0);
  await zoe.scrollIntoViewIfNeeded();
  await expect.poll(() => roster.evaluate((list) => list.scrollTop)).toBeGreaterThan(0);
  for (const control of [selectedMembers, createGroup, cancel]) {
    const bounds = await control.boundingBox();
    expect(bounds.y).toBeGreaterThanOrEqual(dialogBounds.y);
    expect(bounds.y + bounds.height).toBeLessThanOrEqual(dialogBounds.y + dialogBounds.height + 1);
  }
  expect((await selectedMembers.boundingBox()).y).toBeCloseTo(selectedBounds.y, 0);
  expect((await createGroup.boundingBox()).y).toBeCloseTo(initialCreateBounds.y, 0);
  expect(dialogBounds.x).toBeGreaterThanOrEqual(0);
  expect(dialogBounds.x + dialogBounds.width).toBeLessThanOrEqual(1165);
  expect(dialogBounds.y).toBeGreaterThanOrEqual(0);
  expect(dialogBounds.y + dialogBounds.height).toBeLessThanOrEqual(764);

  await selectedMembers.getByRole("button", { name: "Remove Ceri Bowley" }).click();
  await expect(ceriCheckbox).not.toBeChecked();
  await expect(selectedMembers).not.toContainText("Ceri Bowley");
  await expect(search).toBeFocused();
  await expect(photoPreview).toBeHidden();
  await photoInput.setInputFiles(groupPhoto);
  await expectDecodedPhoto(photoPreview);
  await removePhoto.click();
  await expect(photoPreview).toBeHidden();
  await photoInput.setInputFiles(groupPhoto);
  await expectDecodedPhoto(photoPreview);
  await cancel.click();
  await expect(overlay).toHaveCount(0);
  await expect(newMessage).toBeFocused();
  expect(chatActions.filter((payload) => payload.action === "createThread")).toHaveLength(0);

  await newMessage.click();
  await newGroup.click();
  await expect(groupName).toHaveValue("");
  await expect(photoPreview).toBeHidden();
  await groupName.fill(groupTitle);
  await expect(createGroup).toBeDisabled();
  await ceri.click();
  await photoInput.setInputFiles(groupPhoto);
  await expectDecodedPhoto(photoPreview);
  await search.fill("zimmer");
  await zoe.click();
  await createGroup.click();

  await expect(overlay).toHaveCount(0);
  await expect(page.locator("[data-dashboard-chat-input]")).toHaveAttribute("placeholder", "Message");
  await expect(page.locator("[data-dashboard-chat-input]")).toHaveAttribute("aria-label", `Message ${groupTitle}`);
  const inbox = page.locator("[data-dashboard-chat-thread-list]");
  const groupRow = inbox.locator("[data-dashboard-chat-thread]").filter({ hasText: groupTitle });
  const headerPhoto = page.locator(".dashboard-chat-widget-title .dashboard-chat-stack-avatar > img");
  const creations = chatActions.filter((payload) => payload.action === "createThread");
  expect(creations).toHaveLength(1);
  expect(creations[0]).toMatchObject({ type: "group", title: groupTitle, visibility: "members" });
  expect([...creations[0].participantIds].sort()).toEqual([qaChatCurrentUserId, "qa-chat-ceri", "qa-chat-zoe"].sort());
  const { avatarImage } = creations[0];
  expect(avatarImage).toMatch(/^data:image\/(?:png|jpeg|webp);base64,/);
  expect(avatarImage.length).toBeLessThanOrEqual(8192);
  await expect(headerPhoto).toHaveAttribute("src", avatarImage);
  await expectDecodedPhoto(headerPhoto);
  await expect(groupRow).toHaveCount(0);
  await expect(inbox.locator('[data-dashboard-chat-thread="matchday"]')).toHaveCount(0);

  await newMessage.click();
  const picker = page.getByRole("dialog", { name: "New message" });
  await expect(picker.locator("[data-dashboard-chat-direct-user-filter]")).toBeFocused();
  await expect(picker.getByText("Rooms and groups", { exact: true })).toHaveCount(0);
  await picker.getByRole("button", { name: "Close new chat dialog" }).click();
  await expect(picker).toHaveCount(0);
  await page.locator('.dashboard-chat-thread-filter-more > summary').click();
  await page.locator('[data-dashboard-chat-thread-filter="rooms"]').click();
  await expect(groupRow).toBeVisible();
  const inboxPhoto = groupRow.locator(".dashboard-chat-thread-avatar > img");
  await expect(inboxPhoto).toHaveAttribute("src", avatarImage);
  await expectDecodedPhoto(inboxPhoto);
  await inbox.locator('[data-dashboard-chat-thread="matchday"]').click();
  await expect(page.locator("[data-dashboard-chat-input]")).toHaveAttribute("aria-label", /Message .*Matchday/i);
  await groupRow.click();
  await expect(page.locator("[data-dashboard-chat-input]")).toHaveAttribute("aria-label", `Message ${groupTitle}`);
  await expect(headerPhoto).toHaveAttribute("src", avatarImage);
  await expectDecodedPhoto(headerPhoto);
});

test("Chat direct creator finds and opens a private chat by clicking a teammate", async ({ page }) => {
  const chatActions = [];
  const createdThreads = [];
  const createFailure = "Could not open this test chat.";
  let rejectedFirstCreate = false;
  let releaseFailedCreate;
  const failedCreateResponse = new Promise((resolve) => { releaseFailedCreate = resolve; });

  await page.setViewportSize({ width: 1165, height: 764 });
  await installQaChatApiAuth(page);
  await page.route("**/api/chat**", async (route) => {
    const request = route.request();
    if (request.method() === "GET") {
      await route.fulfill({
        contentType: "application/json",
        body: JSON.stringify({ ok: true, threads: createdThreads, messages: [], pagination: {} }),
      });
      return;
    }

    let payload = {};
    try {
      payload = request.postDataJSON();
    } catch {
      payload = {};
    }
    chatActions.push(payload);

    if (payload.action !== "createThread") {
      await route.fulfill({
        contentType: "application/json",
        body: JSON.stringify({ ok: true, threads: createdThreads, messages: [], pagination: {} }),
      });
      return;
    }

    if (!rejectedFirstCreate) {
      rejectedFirstCreate = true;
      await failedCreateResponse;
      await route.fulfill({ status: 400, json: { ok: false, reason: createFailure } });
      return;
    }

    const now = new Date().toISOString();
    const participantIds = Array.isArray(payload.participantIds) ? payload.participantIds : [];
    const participants = Array.isArray(payload.participants)
      ? payload.participants.map((participant, index) => ({
          id: participant.id,
          userId: participant.id,
          name: participant.name,
          email: participant.email || "",
          username: participant.username || "",
          participantRole: index === 0 ? "owner" : "member",
          joinedAt: now,
        }))
      : participantIds.map((userId, index) => ({
          userId,
          id: userId,
          participantRole: index === 0 ? "owner" : "member",
          joinedAt: now,
        }));
    const thread = {
      id: `db-${payload.threadId || "qa-dm"}`,
      threadId: payload.threadId || "qa-dm",
      legacyThreadId: payload.threadId || "qa-dm",
      type: "dm",
      title: payload.title || "Direct message",
      visibility: "private",
      createdAt: now,
      created_at: now,
      messageCount: 0,
      participants,
      permissions: {},
      metadata: { legacyThreadId: payload.threadId || "qa-dm" },
    };
    createdThreads.push(thread);

    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({ ok: true, thread, threads: [thread], messages: [], pagination: {} }),
    });
  });

  await bootApp(page);
  await page.waitForFunction(() => Boolean(window.platformAuthStore), null, { timeout: 15_000 });
  await page.evaluate(() => {
    window.platformAuthStore.getAccessToken = async () => "qa-chat-token";
    window.platformAuthStore.refreshAccessToken = async () => "qa-chat-token";
    const currentUser = window.platformAuthStore.getCurrentUser?.() || {};
    const teammates = [
      {
        ...currentUser,
        id: currentUser.id || "dev-user-mak",
        firstName: currentUser.firstName || "Mak",
        lastName: currentUser.lastName || "Lind",
        role: "team-admin",
        status: "active",
      },
      {
        id: "qa-chat-zoe",
        firstName: "Zoë",
        lastName: "Zimmer",
        role: "coach",
        status: "active",
        team: currentUser.team || "North Carolina Courage",
      },
      {
        id: "qa-chat-ceri",
        firstName: "Ceri",
        lastName: "Bowley",
        role: "scout",
        status: "active",
        team: currentUser.team || "North Carolina Courage",
      },
      {
        id: "qa-chat-austin",
        firstName: "Austin",
        lastName: "Da Luz",
        role: "coach",
        status: "active",
        team: currentUser.team || "North Carolina Courage",
      },
      ...Array.from({ length: 18 }, (_, index) => ({
        id: `qa-chat-dm-staff-${index + 1}`,
        firstName: "Jamie",
        lastName: `Staff ${String(index + 1).padStart(2, "0")}`,
        role: "coach",
        status: "active",
        team: currentUser.team || "North Carolina Courage",
      })),
    ];
    window.platformAuthStore.writeUsers?.(teammates);
    window.platformAuthStore.setCurrentUser?.(currentUser.id || "dev-user-mak");
  });

  await page.locator("[data-dashboard-chat-widget-toggle]").first().click();
  await expect(page.locator(".dashboard-chat-widget.is-open")).toBeVisible();
  const newMessage = page.getByRole("button", { name: "New message", exact: true });
  await newMessage.click();

  const dialog = page.getByRole("dialog", { name: "New message" });
  const search = dialog.getByRole("searchbox", { name: "Search by name" });
  const results = dialog.locator("[data-dashboard-chat-direct-results]");
  const recipients = dialog.getByRole("list", { name: "Teammates" });
  const buttons = recipients.getByRole("button");
  const austin = recipients.getByRole("button", { name: "Austin Da Luz", exact: true });
  const zoe = recipients.getByRole("button", { name: "Zoë Zimmer", exact: true });
  await expect(search).toBeFocused();
  await expect(buttons).toHaveCount(21);
  await expect(buttons.first()).toHaveAccessibleName("Austin Da Luz");
  await expect(buttons.last()).toHaveAccessibleName("Zoë Zimmer");
  await search.press("ArrowDown");
  await expect(austin).toBeFocused();

  const dialogBounds = await dialog.boundingBox();
  const searchTop = (await search.boundingBox()).y;
  expect(dialogBounds.x).toBeGreaterThanOrEqual(0);
  expect(dialogBounds.x + dialogBounds.width).toBeLessThanOrEqual(1165);
  expect(dialogBounds.y).toBeGreaterThanOrEqual(0);
  expect(dialogBounds.y + dialogBounds.height).toBeLessThanOrEqual(764);
  await zoe.scrollIntoViewIfNeeded();
  await expect(zoe).toBeInViewport();
  await expect.poll(() => results.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
  expect((await search.boundingBox()).y).toBeCloseTo(searchTop, 0);

  await search.fill("unlisted teammate");
  await expect(buttons).toHaveCount(0);
  await expect(dialog.getByText("No teammates match your search.", { exact: true })).toBeVisible();
  await search.press("Enter");
  await expect(dialog).toBeVisible();
  await search.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(newMessage).toBeFocused();
  expect(chatActions.filter(({ action }) => action === "createThread")).toHaveLength(0);

  await newMessage.click();
  await expect(search).toBeFocused();
  await expect(search).toHaveValue("");
  await search.fill("  zOE  ");
  await expect(buttons).toHaveCount(1);
  try {
    await zoe.click();
    await expect(dialog.getByRole("status")).toHaveText("Opening chat with Zoë Zimmer…");
    await expect(zoe).toBeDisabled();
    await expect(search).toBeDisabled();
    await zoe.dispatchEvent("click");
  } finally {
    releaseFailedCreate();
  }
  await expect(dialog.getByRole("alert")).toHaveText(createFailure);
  await expect(search).toHaveValue("  zOE  ");
  await expect(zoe).toBeFocused();
  expect(chatActions.filter(({ action }) => action === "createThread")).toHaveLength(1);
  await zoe.click();

  await expect(dialog).toHaveCount(0);
  const composer = page.locator("[data-dashboard-chat-input]");
  await expect(composer).toHaveAttribute("aria-label", "Message Zoë Zimmer");
  await expect(composer).toBeFocused();
  const emptyConversation = page.locator("[data-dashboard-chat-list] .dashboard-chat-conversation-empty");
  await expect(emptyConversation.getByText("Start a conversation", { exact: true })).toBeVisible();
  await expect(emptyConversation.getByText("Send your first message to Zoë Zimmer.", { exact: true })).toBeVisible();
  await expectQaChatConversationEmptyLayout(emptyConversation);
  await expect(composer).toBeFocused();
  await expect(page.locator("[data-dashboard-chat-thread-list] [data-dashboard-chat-thread]").filter({ hasText: "Zoë Zimmer" })).toHaveCount(0);
  const creations = chatActions.filter(({ action }) => action === "createThread");
  expect(creations).toHaveLength(2);
  expect(creations[0]).toEqual(creations[1]);
  expect(creations[1]).toMatchObject({
    type: "dm",
    visibility: "private",
    participantIds: [qaChatCurrentUserId, "qa-chat-zoe"],
  });
});

test("Chat direct creator opens an existing private chat instead of recreating it", async ({ page }) => {
  const chatActions = [];
  const now = new Date().toISOString();
  const existingThread = {
    id: "db-dm-existing-ceri",
    threadId: "dm:dev-user-mak:qa-chat-ceri",
    legacyThreadId: "dm:dev-user-mak:qa-chat-ceri",
    type: "dm",
    title: "Direct message",
    visibility: "private",
    createdAt: now,
    created_at: now,
    messageCount: 0,
    participants: [
      { id: "dev-user-mak", userId: "dev-user-mak", name: "Mak Lind", participantRole: "owner", joinedAt: now },
      { id: "qa-chat-ceri", userId: "qa-chat-ceri", name: "Ceri Bowley", participantRole: "member", joinedAt: now },
    ],
    permissions: {},
    metadata: { legacyThreadId: "dm:dev-user-mak:qa-chat-ceri" },
  };

  await installQaChatApiAuth(page);
  await page.route("**/api/chat**", async (route) => {
    const request = route.request();
    if (request.method() !== "GET") {
      let payload = {};
      try {
        payload = request.postDataJSON();
      } catch {
        payload = {};
      }
      chatActions.push(payload);
    }
    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({ ok: true, threads: [existingThread], messages: [], pagination: {} }),
    });
  });

  await bootApp(page);
  await page.waitForFunction(() => Boolean(window.platformAuthStore), null, { timeout: 15_000 });
  await page.evaluate(() => {
    window.platformAuthStore.getAccessToken = async () => "qa-chat-token";
    window.platformAuthStore.refreshAccessToken = async () => "qa-chat-token";
    const currentUser = window.platformAuthStore.getCurrentUser?.() || {};
    window.platformAuthStore.writeUsers?.([
      {
        ...currentUser,
        id: "dev-user-mak",
        firstName: "Mak",
        lastName: "Lind",
        role: "team-admin",
        status: "active",
      },
      {
        id: "qa-chat-ceri",
        firstName: "Ceri",
        lastName: "Bowley",
        role: "scout",
        status: "active",
        team: currentUser.team || "North Carolina Courage",
      },
    ]);
    window.platformAuthStore.setCurrentUser?.("dev-user-mak");
  });

  await page.locator("[data-dashboard-chat-widget-toggle]").first().click();
  await expect(page.locator(".dashboard-chat-widget.is-open")).toBeVisible();
  await page.getByRole("button", { name: "New message", exact: true }).click();

  const dialog = page.getByRole("dialog", { name: "New message" });
  const search = dialog.getByRole("searchbox", { name: "Search by name" });
  await search.fill("Bowley");
  await expect(dialog.getByRole("button", { name: "Ceri Bowley", exact: true })).toHaveAttribute(
    "data-dashboard-chat-direct-existing-thread",
    "dm:dev-user-mak:qa-chat-ceri"
  );
  await search.press("Enter");

  await expect(dialog).toHaveCount(0);
  await expect(page.locator("[data-dashboard-chat-input]")).toHaveAttribute("aria-label", /Ceri Bowley|Direct message/i);
  await expect(page.locator("[data-dashboard-chat-thread]").filter({ hasText: "Ceri Bowley" })).toHaveCount(0);
  expect(chatActions.some((payload) => payload.action === "createThread")).toBe(false);
});

test("Chat compose send delivers inside a direct message thread", async ({ page }) => {
  const messageText = `QA direct message ${Date.now()}`;
  const chatActions = [];
  const createdThreads = [];
  const serverMessages = [];

  await installQaChatApiAuth(page);
  await page.route("**/api/chat**", async (route) => {
    const request = route.request();
    if (request.method() === "GET") {
      await route.fulfill({
        contentType: "application/json",
        body: JSON.stringify({ ok: true, threads: createdThreads, messages: serverMessages, pagination: {} }),
      });
      return;
    }

    let payload = {};
    try {
      payload = request.postDataJSON();
    } catch {
      payload = {};
    }
    chatActions.push(payload);

    if (payload.action === "createThread") {
      const now = new Date().toISOString();
      const participantIds = Array.isArray(payload.participantIds) ? payload.participantIds : [];
      const participants = Array.isArray(payload.participants)
        ? payload.participants.map((participant, index) => ({
            id: participant.id,
            userId: participant.id,
            name: participant.name,
            email: participant.email || "",
            username: participant.username || "",
            participantRole: index === 0 ? "owner" : "member",
            joinedAt: now,
          }))
        : participantIds.map((userId, index) => ({
            userId,
            id: userId,
            participantRole: index === 0 ? "owner" : "member",
            joinedAt: now,
          }));
      const thread = {
        id: `db-${payload.threadId || "qa-dm"}`,
        threadId: payload.threadId || "qa-dm",
        legacyThreadId: payload.threadId || "qa-dm",
        type: "dm",
        title: payload.title || "Direct message",
        visibility: "private",
        createdAt: now,
        created_at: now,
        messageCount: 0,
        participants,
        permissions: {},
        metadata: { legacyThreadId: payload.threadId || "qa-dm" },
      };
      createdThreads.splice(0, createdThreads.length, thread);
      await route.fulfill({
        contentType: "application/json",
        body: JSON.stringify({ ok: true, action: "createThread", thread }),
      });
      return;
    }

    if (payload.action === "sendMessage") {
      const now = new Date().toISOString();
      const thread = createdThreads.find((candidate) => candidate.threadId === payload.threadId) || createdThreads[0];
      const message = {
        id: payload.clientMessageId || payload.id || `qa-direct-sent-${Date.now()}`,
        clientMessageId: payload.clientMessageId || payload.id || "",
        userId: qaChatCurrentUserId,
        threadId: payload.threadId,
        text: payload.text,
        createdAt: now,
        deliveredAt: now,
        readBy: [qaChatCurrentUserId],
        mentionedUserIds: payload.mentionedUserIds || [],
        status: "sent",
        author: {
          id: qaChatCurrentUserId,
          firstName: "Mak",
          lastName: "Lind",
          role: "coach",
          status: "active",
        },
      };
      serverMessages.push(message);
      if (thread) {
        thread.messageCount = serverMessages.filter((item) => item.threadId === thread.threadId).length;
        thread.lastMessage = message;
        thread.lastMessageId = message.id;
        thread.lastMessageAt = now;
      }
      await route.fulfill({
        contentType: "application/json",
        body: JSON.stringify({ ok: true, action: "sendMessage", thread, message }),
      });
      return;
    }

    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({ ok: true, threads: createdThreads, messages: serverMessages, pagination: {} }),
    });
  });

  await bootApp(page);
  await page.waitForFunction(() => Boolean(window.platformAuthStore), null, { timeout: 15_000 });
  await page.evaluate(() => {
    window.platformAuthStore.getAccessToken = async () => "qa-chat-token";
    window.platformAuthStore.refreshAccessToken = async () => "qa-chat-token";
    const currentUser = window.platformAuthStore.getCurrentUser?.() || {};
    window.platformAuthStore.writeUsers?.([
      {
        ...currentUser,
        id: currentUser.id || "dev-user-mak",
        firstName: currentUser.firstName || "Mak",
        lastName: currentUser.lastName || "Lind",
        role: "team-admin",
        status: "active",
      },
      {
        id: "qa-chat-ceri",
        firstName: "Ceri",
        lastName: "Bowley",
        role: "scout",
        status: "active",
        team: currentUser.team || "North Carolina Courage",
      },
    ]);
    window.platformAuthStore.setCurrentUser?.(currentUser.id || "dev-user-mak");
  });

  await page.locator("[data-dashboard-chat-widget-toggle]").first().click();
  const chatPanel = page.locator(".dashboard-chat-widget.is-open");
  await expect(chatPanel).toBeVisible();
  const directThread = page.locator("[data-dashboard-chat-thread]").filter({ hasText: "Ceri Bowley" });
  await expect(directThread).toHaveCount(0);

  for (const width of [950, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    const layout = await chatPanel.evaluate((panel) => {
      const panelRect = panel.getBoundingClientRect();
      const inbox = panel.querySelector(".dashboard-chat-thread-list").getBoundingClientRect();
      const conversation = panel.querySelector(".dashboard-chat-conversation").getBoundingClientRect();
      return { left: panelRect.left, right: panelRect.right, inboxWidth: inbox.width, conversationWidth: conversation.width };
    });
    expect(layout.left).toBeGreaterThanOrEqual(0);
    expect(layout.right).toBeLessThanOrEqual(width);
    expect(layout.inboxWidth).toBeGreaterThan(0);
    expect(layout.conversationWidth).toBeGreaterThan(layout.inboxWidth * 2.5);
  }

  await page.getByRole("button", { name: "New message", exact: true }).click();
  const overlay = page.getByRole("dialog", { name: "New message" });
  await overlay.getByRole("button", { name: "Ceri Bowley", exact: true }).click();

  await expect(overlay).toHaveCount(0);
  await expect(page.locator("[data-dashboard-chat-input]")).toHaveAttribute("aria-label", /Ceri Bowley|Direct message/i);
  await expect(directThread).toHaveCount(0);
  await page.locator("[data-dashboard-chat-input]").fill(messageText);
  await page.locator("[data-dashboard-chat-form] button[type='submit']").click();

  await expect(page.locator("[data-dashboard-chat-list]")).toContainText(messageText);
  await expect(page.locator("[data-dashboard-chat-input]")).toHaveValue("");
  await expect(directThread).toBeVisible();
  expect(chatActions.some((payload) => (
    payload.action === "sendMessage" &&
    payload.type !== "team" &&
    payload.threadType === "dm" &&
    payload.text === messageText &&
    Array.isArray(payload.participantIds) &&
    payload.participantIds.includes("qa-chat-ceri")
  ))).toBe(true);

  await page.reload({ waitUntil: "domcontentloaded" });
  await waitForPlatformShell(page);
  await dismissDashboardModal(page);
  if (!(await page.locator(".dashboard-chat-widget.is-open").count())) {
    await page.locator("[data-dashboard-chat-widget-toggle]").first().click();
  }

  await expect(directThread).toHaveCount(1);
  await directThread.click();
  await expect(page.locator("[data-dashboard-chat-list]")).toContainText(messageText);
});

test("Chat compose send scrolls the sent message into view", async ({ page }) => {
  const messageText = `QA visible sent message ${Date.now()}`;
  const nowMs = Date.now();
  const chatActions = [];
  const serverMessages = Array.from({ length: 20 }, (_, index) => {
    const isOwnMessage = index % 4 === 1;
    const createdAt = new Date(nowMs - (20 - index) * 1000).toISOString();
    return {
      id: `qa-chat-visible-send-${nowMs}-${index}`,
      userId: isOwnMessage ? qaChatCurrentUserId : "qa-colleague",
      threadId: "team",
      text: `QA visible send history ${index + 1}`,
      createdAt,
      deliveredAt: createdAt,
      readBy: [qaChatCurrentUserId, "qa-colleague"],
      mentionedUserIds: [],
      status: "sent",
      author: {
        id: isOwnMessage ? qaChatCurrentUserId : "qa-colleague",
        firstName: isOwnMessage ? "Mak" : "QA",
        lastName: isOwnMessage ? "Lind" : "Colleague",
        role: "coach",
        status: "active",
      },
    };
  });

  await installQaChatApiAuth(page);
  await page.route("**/api/chat**", async (route) => {
    const request = route.request();
    if (request.method() !== "POST") {
      await fulfillQaChatPayload(route, serverMessages, { threadIds: ["team"] });
      return;
    }

    const payload = request.postDataJSON();
    chatActions.push(payload);
    if (payload.action === "markThreadRead") {
      serverMessages.forEach((message) => {
        if (getQaChatMessageThreadId(message) === (payload.threadId || "team")) {
          message.readBy = Array.from(new Set([...(message.readBy || []), qaChatCurrentUserId]));
        }
      });
      await fulfillQaChatPayload(route, serverMessages, { threadIds: ["team"] });
      return;
    }
    if (payload.action === "sendMessage") {
      const createdAt = new Date().toISOString();
      const message = {
        id: payload.clientMessageId || payload.id || `qa-visible-sent-${Date.now()}`,
        clientMessageId: payload.clientMessageId || payload.id || "",
        userId: qaChatCurrentUserId,
        threadId: payload.threadId || "team",
        text: payload.text,
        createdAt,
        deliveredAt: createdAt,
        readBy: [qaChatCurrentUserId],
        mentionedUserIds: payload.mentionedUserIds || [],
        status: "sent",
        author: {
          id: qaChatCurrentUserId,
          firstName: "Mak",
          lastName: "Lind",
          role: "coach",
          status: "active",
        },
      };
      serverMessages.push(message);
      await route.fulfill({
        contentType: "application/json",
        body: JSON.stringify({
          ok: true,
          message,
          messages: serverMessages,
          threads: [createQaChatThread("team", serverMessages)],
          thread: createQaChatThread("team", serverMessages),
          pagination: {},
        }),
      });
      return;
    }
    await fulfillQaChatPayload(route, serverMessages, { threadIds: ["team"] });
  });

  await bootApp(page);
  await page.locator("[data-dashboard-chat-widget-toggle]").first().click();
  await expect(page.locator(".dashboard-chat-widget.is-open")).toBeVisible();
  await expect(page.locator("[data-dashboard-chat-list]")).toContainText("QA visible send history 20");

  const chatList = page.locator("[data-dashboard-chat-list]");
  await expect(chatList.getByText("QA visible send history 20", { exact: true })).toBeInViewport();
  await page.locator("[data-dashboard-chat-input]").fill(messageText);
  await chatList.hover();
  const historyHeight = await chatList.evaluate((element) => element.scrollHeight);
  await expect.poll(async () => {
    await page.mouse.wheel(0, -historyHeight);
    return chatList.evaluate((element) => new Promise((resolve) => {
      requestAnimationFrame(() => requestAnimationFrame(() => resolve(element.scrollTop)));
    }));
  }).toBe(0);
  await expect(chatList.getByText("QA visible send history 1", { exact: true })).toBeInViewport();

  await page.locator("[data-dashboard-chat-form] button[type='submit']").click();
  await expect(page.locator("[data-dashboard-chat-input]")).toHaveValue("");
  await expect(chatList).toContainText(messageText);
  await expect
    .poll(
      () =>
        chatList.evaluate((element, expectedText) => {
          const listRect = element.getBoundingClientRect();
          const sentCard = Array.from(element.querySelectorAll("[data-dashboard-chat-message-card]"))
            .find((card) => (card.textContent || "").includes(expectedText));
          if (!sentCard) {
            return false;
          }
          const sentRect = sentCard.getBoundingClientRect();
          return sentRect.top >= listRect.top && sentRect.bottom <= listRect.bottom;
        }, messageText),
      { timeout: 5_000 }
    )
    .toBe(true);
  expect(chatActions.some((payload) => payload.action === "sendMessage" && payload.text === messageText)).toBe(true);
});

test("Chat group settings can rename, set avatar, and delete a group", async ({ page }) => {
  const groupTitle = `QA Manage Group ${Date.now()}`;
  const renamedTitle = `QA Renamed Group ${Date.now()}`;
  const avatarInitials = "RG";
  const chatActions = [];
  let createdThread = null;

  await installQaChatApiAuth(page);
  await page.route("**/api/chat**", async (route) => {
    const request = route.request();
    if (request.method() === "GET") {
      await route.fulfill({
        contentType: "application/json",
        body: JSON.stringify({
          ok: true,
          threads: createdThread && !createdThread.archivedAt ? [createdThread] : [],
          messages: [],
          pagination: {},
        }),
      });
      return;
    }

    let payload = {};
    try {
      payload = request.postDataJSON();
    } catch {
      payload = {};
    }
    chatActions.push(payload);

    if (payload.action === "createThread") {
      const now = new Date().toISOString();
      const participantIds = Array.isArray(payload.participantIds) ? payload.participantIds : [];
      createdThread = {
        id: `db-${payload.threadId || "qa-group"}`,
        threadId: payload.threadId || "qa-group",
        legacyThreadId: payload.threadId || "qa-group",
        type: payload.type || "group",
        title: payload.title || groupTitle,
        visibility: payload.visibility || "members",
        createdAt: now,
        created_at: now,
        messageCount: 0,
        participants: participantIds.map((userId, index) => ({
          userId,
          participantRole: index === 0 ? "owner" : "member",
          joinedAt: now,
        })),
        permissions: { canManageParticipants: true },
        settings: {},
        metadata: { legacyThreadId: payload.threadId || "qa-group", avatarLabel: payload.avatarLabel || "" },
      };
      await route.fulfill({
        contentType: "application/json",
        body: JSON.stringify({ ok: true, thread: createdThread, threads: [createdThread], messages: [], pagination: {} }),
      });
      return;
    }

    if (payload.action === "setThreadSettings" && createdThread) {
      createdThread = {
        ...createdThread,
        title: payload.settings?.customTitle || createdThread.title,
        settings: { ...(createdThread.settings || {}), ...(payload.settings || {}) },
      };
      await route.fulfill({
        contentType: "application/json",
        body: JSON.stringify({ ok: true, thread: createdThread, threads: [createdThread], messages: [], pagination: {} }),
      });
      return;
    }

    if (payload.action === "archiveThread" && createdThread) {
      createdThread = { ...createdThread, archivedAt: new Date().toISOString() };
      await route.fulfill({
        contentType: "application/json",
        body: JSON.stringify({ ok: true, thread: createdThread, threads: [], messages: [], pagination: {} }),
      });
      return;
    }

    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({ ok: true, threads: createdThread ? [createdThread] : [], messages: [], pagination: {} }),
    });
  });

  await bootApp(page);
  await page.waitForFunction(() => Boolean(window.platformAuthStore), null, { timeout: 15_000 });
  await page.evaluate(() => {
    window.platformAuthStore.getAccessToken = async () => "qa-chat-token";
    window.platformAuthStore.refreshAccessToken = async () => "qa-chat-token";
    const currentUser = window.platformAuthStore.getCurrentUser?.() || {};
    const teammates = [
      {
        ...currentUser,
        id: currentUser.id || "dev-user-mak",
        firstName: currentUser.firstName || "Mak",
        lastName: currentUser.lastName || "Lind",
        role: "team-admin",
        status: "active",
      },
      {
        id: "qa-chat-ceri",
        firstName: "Ceri",
        lastName: "Bowley",
        role: "scout",
        status: "active",
        team: currentUser.team || "North Carolina Courage",
      },
    ];
    window.platformAuthStore.writeUsers?.(teammates);
    window.platformAuthStore.setCurrentUser?.(currentUser.id || "dev-user-mak");
  });

  await page.locator("[data-dashboard-chat-widget-toggle]").first().click();
  await expect(page.locator(".dashboard-chat-widget.is-open")).toBeVisible();
  await page.getByRole("button", { name: "New message", exact: true }).click();
  await page.locator("[data-dashboard-chat-open-group-creator]").click();

  const overlay = page.locator(".dashboard-chat-group-create-overlay");
  await expect(overlay).toBeVisible();
  await overlay.locator("[data-dashboard-chat-group-name-input]").fill(groupTitle);
  await overlay.locator("[data-dashboard-chat-group-user-search]").filter({ hasText: "Ceri Bowley" }).click();
  await overlay.locator("[data-dashboard-chat-group-create-submit]").click();
  await expect(overlay).toHaveCount(0);

  const inbox = page.locator("[data-dashboard-chat-thread-list]");
  await expect(inbox.locator("[data-dashboard-chat-thread]").filter({ hasText: groupTitle })).toHaveCount(0);
  await inbox.locator('[data-dashboard-chat-thread="team"]').click();
  await page.locator('.dashboard-chat-thread-filter-more > summary').click();
  await page.locator('[data-dashboard-chat-thread-filter="rooms"]').click();
  await inbox.locator("[data-dashboard-chat-thread]").filter({ hasText: groupTitle }).click();
  await expect(page.locator("[data-dashboard-chat-input]")).toHaveAttribute("placeholder", "Message");
  await expect(page.locator("[data-dashboard-chat-input]")).toHaveAttribute("aria-label", `Message ${groupTitle}`);
  const header = page.locator(".dashboard-chat-widget-header");
  const chatMenu = header.locator('summary[aria-label="Open chat menu"]');
  await chatMenu.click();
  await expectQaChatConversationMenuActions(header, [
    ["People"],
    ["Shared items"],
    ["Conversation settings", "Notifications and access"],
    ["Archive chat", "Hide from your inbox"],
    ["Delete chat for me", "Clear your copy only"],
    ["Leave group", "Remove yourself"],
    ["Delete group", "Remove group for everyone"],
  ]);
  await page.locator("[data-dashboard-chat-open-people]").click();
  const details = page.locator(".dashboard-chat-details-panel");
  await expect(details).toBeVisible();
  const people = details.locator('[data-dashboard-chat-details-view="people"]');
  await expect(people.getByRole("listitem").filter({ hasText: "Ceri Bowley" })).toBeVisible();
  await expect(people.getByRole("button", { name: /^Remove/ })).toHaveCount(0);
  await people.getByRole("button", { name: "Edit people", exact: true }).click();
  const memberForm = page.locator("[data-dashboard-chat-participants-form]");
  await expect(memberForm).toBeVisible();
  await expect(memberForm).toContainText("Ceri Bowley");
  await memberForm.getByRole("button", { name: "Cancel" }).click();
  await expect(memberForm).toHaveCount(0);
  await chatMenu.click();
  await page.locator("[data-dashboard-chat-open-settings]").click();
  await expect(details.locator(":scope > header")).toContainText("Conversation settings");
  await expect(details.getByText("Group", { exact: true })).toBeVisible();
  await details.getByRole("button", { name: "Rename group", exact: true }).click();
  const settingsDialog = page.locator(".dashboard-chat-settings-dialog");
  await expect(settingsDialog).toBeVisible();
  await settingsDialog.locator("[data-dashboard-chat-settings-input]").fill(renamedTitle);
  await settingsDialog.locator("button[type='submit']").click();
  await expect(settingsDialog).toHaveCount(0);
  await expect(page.locator("header .dashboard-chat-widget-title")).toContainText(renamedTitle);
  await expect(inbox.locator("[data-dashboard-chat-thread]").filter({ hasText: renamedTitle })).toBeVisible();

  const groupImageSetting = details.getByRole("button", { name: "Group image", exact: true });
  await groupImageSetting.click();
  await expect(settingsDialog).toBeVisible();
  await settingsDialog.locator("[data-dashboard-chat-settings-input]").fill(avatarInitials);
  await settingsDialog.locator("button[type='submit']").click();
  await expect(settingsDialog).toHaveCount(0);
  await expect(groupImageSetting).toContainText(avatarInitials);

  await expect(details.getByRole("button", { name: "Delete group", exact: true })).toHaveCount(0);
  await chatMenu.click();
  await page.locator("[data-dashboard-chat-more-archive-thread]").click();
  await expect(page.locator(".dashboard-chat-confirm-card")).toBeVisible();
  await page.locator("[data-dashboard-chat-confirm-apply]").click();
  await expect(page.locator(".dashboard-chat-confirm-card")).toHaveCount(0);
  await expect(inbox.locator("[data-dashboard-chat-thread]").filter({ hasText: renamedTitle })).toHaveCount(0);
  expect(chatActions.some((payload) => payload.action === "setThreadSettings" && payload.settings?.customTitle === renamedTitle)).toBe(true);
  expect(chatActions.some((payload) => payload.action === "setThreadSettings" && payload.settings?.avatarLabel === avatarInitials)).toBe(true);
  expect(chatActions.some((payload) => payload.action === "archiveThread")).toBe(true);
});

test("Chat message grouping and latest thread sorting survive reload", async ({ page }) => {
  const baseTime = Date.now();
  const teamFirstId = `qa-chat-grouped-first-${baseTime}`;
  const teamSecondId = `qa-chat-grouped-second-${baseTime}`;
  const olderDirectId = `qa-chat-older-direct-${baseTime}`;
  const makeIso = (offsetMs) => new Date(baseTime + offsetMs).toISOString();
  const serverMessages = [
    {
      id: olderDirectId,
      userId: "qa-chat-austin",
      threadId: "dm:dev-user-mak:qa-chat-austin",
      text: "Older direct message",
      createdAt: makeIso(-120_000),
      deliveredAt: makeIso(-120_000),
      readBy: ["qa-chat-austin"],
      mentionedUserIds: [],
      author: {
        id: "qa-chat-austin",
        firstName: "Austin",
        lastName: "Da Luz",
        role: "scout",
        status: "active",
      },
    },
    {
      id: teamFirstId,
      userId: "dev-user-mak",
      threadId: "team",
      text: "QA grouped message one",
      createdAt: makeIso(-20_000),
      deliveredAt: makeIso(-20_000),
      readBy: ["dev-user-mak"],
      mentionedUserIds: [],
      author: {
        id: "dev-user-mak",
        firstName: "Mak",
        lastName: "Lind",
        role: "coach",
        status: "active",
      },
    },
    {
      id: teamSecondId,
      userId: "dev-user-mak",
      threadId: "team",
      text: "QA grouped message two",
      createdAt: makeIso(-10_000),
      deliveredAt: makeIso(-10_000),
      readBy: ["dev-user-mak"],
      mentionedUserIds: [],
      author: {
        id: "dev-user-mak",
        firstName: "Mak",
        lastName: "Lind",
        role: "coach",
        status: "active",
      },
    },
  ];
  const directParticipants = [
    { id: "dev-user-mak", userId: "dev-user-mak", participantRole: "owner" },
    { id: "qa-chat-austin", userId: "qa-chat-austin", participantRole: "member" },
  ];

  await installQaChatApiAuth(page);
  await page.route("**/api/chat**", async (route) => {
    const request = route.request();
    if (request.method() !== "GET") {
      await fulfillQaChatPayload(route, serverMessages, {
        threadIds: ["team", "dm:dev-user-mak:qa-chat-austin"],
        threadOptions: { "dm:dev-user-mak:qa-chat-austin": { participants: directParticipants } },
      });
      return;
    }

    await fulfillQaChatPayload(route, serverMessages, {
      threadIds: ["team", "dm:dev-user-mak:qa-chat-austin"],
      threadOptions: { "dm:dev-user-mak:qa-chat-austin": { participants: directParticipants } },
    });
  });

  await bootApp(page);
  await page.waitForFunction(() => Boolean(window.platformAuthStore), null, { timeout: 15_000 });
  await page.evaluate(() => {
    const currentUser = window.platformAuthStore.getCurrentUser?.() || {};
    const currentUserId = currentUser.id || "dev-user-mak";
    const teammates = [
      {
        ...currentUser,
        id: currentUserId,
        firstName: currentUser.firstName || "Mak",
        lastName: currentUser.lastName || "Lind",
        status: "active",
      },
      {
        id: "qa-chat-austin",
        firstName: "Austin",
        lastName: "Da Luz",
        role: "scout",
        status: "active",
        team: currentUser.team || "North Carolina Courage",
      },
    ];
    window.platformAuthStore.writeUsers?.(teammates);
    window.platformAuthStore.setCurrentUser?.(currentUserId);
  });

  await page.locator("[data-dashboard-chat-widget-toggle]").first().click();
  await expect(page.locator(".dashboard-chat-widget.is-open")).toBeVisible();
  await expect(page.locator("[data-dashboard-chat-thread]").first()).toHaveAttribute("data-dashboard-chat-thread", "team");
  await expect(page.locator(`[data-dashboard-chat-message-id="${teamFirstId}"]`)).toHaveClass(/is-grouped-with-next/);
  await expect(page.locator(`[data-dashboard-chat-message-id="${teamSecondId}"]`)).toHaveClass(/is-grouped-with-previous/);

  await page.reload({ waitUntil: "domcontentloaded" });
  await waitForPlatformShell(page);
  await dismissDashboardModal(page);
  const openWidgetCount = await page.locator(".dashboard-chat-widget.is-open").count();
  if (!openWidgetCount) {
    await page.locator("[data-dashboard-chat-widget-toggle]").first().click();
  }

  await expect(page.locator(".dashboard-chat-widget.is-open")).toBeVisible();
  await expect(page.locator("[data-dashboard-chat-thread]").first()).toHaveAttribute("data-dashboard-chat-thread", "team");
  await expect(page.locator(`[data-dashboard-chat-message-id="${teamSecondId}"]`)).toHaveClass(/is-grouped-with-previous/);
});

test("Chat thread click does not change latest activity sorting", async ({ page }) => {
  const baseTime = Date.now();
  const latestTeamId = `qa-chat-latest-team-${baseTime}`;
  const olderDirectId = `qa-chat-clicked-direct-${baseTime}`;
  const makeIso = (offsetMs) => new Date(baseTime + offsetMs).toISOString();
  const serverMessages = [
    {
      id: olderDirectId,
      userId: "qa-chat-austin",
      threadId: "dm:dev-user-mak:qa-chat-austin",
      text: "Older clicked thread should stay below latest team chat",
      createdAt: makeIso(-180_000),
      deliveredAt: makeIso(-180_000),
      readBy: ["qa-chat-austin"],
      mentionedUserIds: [],
      author: {
        id: "qa-chat-austin",
        firstName: "Austin",
        lastName: "Da Luz",
        role: "scout",
        status: "active",
      },
    },
    {
      id: latestTeamId,
      userId: "dev-user-mak",
      threadId: "team",
      text: "Latest team activity",
      createdAt: makeIso(-10_000),
      deliveredAt: makeIso(-10_000),
      readBy: ["dev-user-mak"],
      mentionedUserIds: [],
      author: {
        id: "dev-user-mak",
        firstName: "Mak",
        lastName: "Lind",
        role: "coach",
        status: "active",
      },
    },
  ];
  const directParticipants = [
    { id: "dev-user-mak", userId: "dev-user-mak", participantRole: "owner" },
    { id: "qa-chat-austin", userId: "qa-chat-austin", participantRole: "member" },
  ];

  await installQaChatApiAuth(page);
  await page.route("**/api/chat**", async (route) => {
    await fulfillQaChatPayload(route, serverMessages, {
      threadIds: ["team", "dm:dev-user-mak:qa-chat-austin"],
      threadOptions: { "dm:dev-user-mak:qa-chat-austin": { participants: directParticipants } },
    });
  });

  await bootApp(page);
  await page.waitForFunction(() => Boolean(window.platformAuthStore), null, { timeout: 15_000 });
  await page.evaluate(() => {
    const currentUser = window.platformAuthStore.getCurrentUser?.() || {};
    const currentUserId = currentUser.id || "dev-user-mak";
    window.platformAuthStore.writeUsers?.([
      {
        ...currentUser,
        id: currentUserId,
        firstName: currentUser.firstName || "Mak",
        lastName: currentUser.lastName || "Lind",
        status: "active",
      },
      {
        id: "qa-chat-austin",
        firstName: "Austin",
        lastName: "Da Luz",
        role: "scout",
        status: "active",
        team: currentUser.team || "North Carolina Courage",
      },
    ]);
    window.platformAuthStore.setCurrentUser?.(currentUserId);
  });

  await page.locator("[data-dashboard-chat-widget-toggle]").first().click();
  await expect(page.locator(".dashboard-chat-widget.is-open")).toBeVisible();
  await expect(page.locator("[data-dashboard-chat-thread]").first()).toHaveAttribute("data-dashboard-chat-thread", "team");

  const olderDirectThread = page.locator("[data-dashboard-chat-thread]").filter({ hasText: "Austin Da Luz" }).first();
  await expect(olderDirectThread).toBeVisible();
  await olderDirectThread.click();
  await expect(page.locator("[data-dashboard-chat-thread]").first()).toHaveAttribute("data-dashboard-chat-thread", "team");

  await page.reload({ waitUntil: "domcontentloaded" });
  await waitForPlatformShell(page);
  await dismissDashboardModal(page);
  const openWidgetCount = await page.locator(".dashboard-chat-widget.is-open").count();
  if (!openWidgetCount) {
    await page.locator("[data-dashboard-chat-widget-toggle]").first().click();
  }

  await expect(page.locator(".dashboard-chat-widget.is-open")).toBeVisible();
  await expect(page.locator("[data-dashboard-chat-thread]").first()).toHaveAttribute("data-dashboard-chat-thread", "team");
});

test("Chat thread click keeps long histories scrollable during background sync", async ({ page }) => {
  const baseTime = Date.now();
  const directThreadId = "dm:dev-user-mak:qa-chat-ceri";
  const pageErrors = [];
  const makeIso = (offsetMs) => new Date(baseTime + offsetMs).toISOString();
  const makeAuthor = (id, firstName, lastName, role = "coach") => ({
    id,
    firstName,
    lastName,
    role,
    status: "active",
  });
  const teamMessages = Array.from({ length: 80 }, (_, index) => {
    const isOwn = index % 3 === 0;
    const createdAt = makeIso(120_000 + index * 1000);
    return {
      id: `qa-chat-long-team-${baseTime}-${index + 1}`,
      userId: isOwn ? qaChatCurrentUserId : "qa-chat-ceri",
      threadId: "team",
      text: `QA long team thread message ${index + 1}`,
      createdAt,
      deliveredAt: createdAt,
      readBy: isOwn ? [qaChatCurrentUserId] : [],
      mentionedUserIds: [],
      author: isOwn
        ? makeAuthor(qaChatCurrentUserId, "Mak", "Lind", "team-admin")
        : makeAuthor("qa-chat-ceri", "Ceri", "Bowley", "scout"),
    };
  });
  const directMessages = Array.from({ length: 55 }, (_, index) => {
    const isOwn = index % 2 === 0;
    const createdAt = makeIso(index * 1000);
    return {
      id: `qa-chat-long-dm-${baseTime}-${index + 1}`,
      userId: isOwn ? qaChatCurrentUserId : "qa-chat-ceri",
      threadId: directThreadId,
      text: `QA long DM thread message ${index + 1}`,
      createdAt,
      deliveredAt: createdAt,
      readBy: isOwn ? [qaChatCurrentUserId] : [],
      mentionedUserIds: [],
      author: isOwn
        ? makeAuthor(qaChatCurrentUserId, "Mak", "Lind", "team-admin")
        : makeAuthor("qa-chat-ceri", "Ceri", "Bowley", "scout"),
    };
  });
  const serverMessages = [...directMessages, ...teamMessages];
  const directParticipants = [
    { id: qaChatCurrentUserId, userId: qaChatCurrentUserId, participantRole: "owner" },
    { id: "qa-chat-ceri", userId: "qa-chat-ceri", participantRole: "member" },
  ];
  let directHistoryReads = 0;
  let olderHistoryReads = 0;
  let releaseDirectHistory;
  let releaseOlderHistory;
  const heldDirectHistory = new Promise((resolve) => { releaseDirectHistory = resolve; });
  const heldOlderHistory = new Promise((resolve) => { releaseOlderHistory = resolve; });

  await page.setViewportSize({ width: 1165, height: 764 });
  page.on("pageerror", (error) => {
    pageErrors.push(error.message);
  });
  await installQaChatApiAuth(page);
  await page.route("**/api/chat**", async (route) => {
    const request = route.request();
    if (request.method() === "POST") {
      const payload = request.postDataJSON();
      if (payload.action === "markThreadRead") {
        const threadId = getQaChatMessageThreadId({ threadId: payload.threadId });
        serverMessages.forEach((message) => {
          if (getQaChatMessageThreadId(message) === threadId) {
            message.readBy = Array.from(new Set([...(message.readBy || []), qaChatCurrentUserId]));
          }
        });
      }
      await route.fulfill({ json: { ok: true } });
      return;
    }
    const summary = createQaChatPayload(serverMessages, {
      threadIds: ["team", directThreadId],
      threadOptions: {
        [directThreadId]: {
          title: "Ceri Bowley",
          participants: directParticipants,
        },
      },
    });
    const query = new URL(request.url()).searchParams;
    const requestedThread = summary.threads.find((thread) => thread.threadId === query.get("threadId"));
    if (!requestedThread || query.get("view") === "threads") {
      await route.fulfill({ json: { ...summary, messages: [] } });
      return;
    }
    if (requestedThread.threadId === directThreadId) {
      const earlier = query.has("cursor");
      if (earlier) {
        olderHistoryReads += 1;
        await heldOlderHistory;
      } else {
        directHistoryReads += 1;
        await heldDirectHistory;
      }
      await route.fulfill({
        json: {
          ...summary,
          thread: requestedThread,
          messages: earlier ? directMessages.slice(0, -3) : directMessages.slice(-3),
          nextCursor: earlier ? null : undefined,
        },
      });
      return;
    }
    await route.fulfill({
      json: { ...summary, thread: requestedThread, messages: teamMessages, nextCursor: null },
    });
  });

  const readThreadViewState = () =>
    page.locator("[data-dashboard-chat-list]").evaluate((list) => {
      const listRect = list.getBoundingClientRect();
      const visibleText = Array.from(list.querySelectorAll("[data-dashboard-chat-message-card]"))
        .filter((item) => {
          const rect = item.getBoundingClientRect();
          return rect.bottom > listRect.top && rect.top < listRect.bottom;
        })
        .map((item) => item.textContent || "")
        .join("\n");
      const styles = window.getComputedStyle(list);
      return {
        activeThread: list.getAttribute("data-dashboard-chat-active-thread") || "",
        display: styles.display,
        scrollBehavior: styles.scrollBehavior,
        scrollTop: list.scrollTop,
        maxScrollTop: Math.max(0, list.scrollHeight - list.clientHeight),
        visibleText,
      };
    });

  const boot = await bootApp(page);
  await page.waitForFunction(() => Boolean(window.platformAuthStore), null, { timeout: 15_000 });
  await page.evaluate(() => {
    const currentUser = window.platformAuthStore.getCurrentUser?.() || {};
    window.platformAuthStore.writeUsers?.([
      {
        ...currentUser,
        id: "dev-user-mak",
        firstName: currentUser.firstName || "Mak",
        lastName: currentUser.lastName || "Lind",
        role: "team-admin",
        status: "active",
      },
      {
        id: "qa-chat-ceri",
        firstName: "Ceri",
        lastName: "Bowley",
        role: "scout",
        status: "active",
        team: currentUser.team || "North Carolina Courage",
      },
    ]);
    window.platformAuthStore.setCurrentUser?.("dev-user-mak");
  });

  await page.locator("[data-dashboard-chat-widget-toggle]").first().click();
  await expect(page.locator(".dashboard-chat-widget.is-open")).toBeVisible();
  await expect(page.locator("[data-dashboard-chat-thread]").first()).toHaveAttribute("data-dashboard-chat-thread", "team");
  await expect
    .poll(async () => (await readThreadViewState()).visibleText, { timeout: 7_000 })
    .toContain("QA long team thread message 80");
  await expect(page.locator("[data-dashboard-chat-list] [data-dashboard-chat-message-card]")).toHaveCount(80);

  await expect
    .poll(
      async () => {
        const state = await readThreadViewState();
        return {
          activeThread: state.activeThread,
          display: state.display,
          scrollBehavior: state.scrollBehavior,
          isScrolled: state.scrollTop > 0,
          hasLongHistory: state.maxScrollTop > 400,
        };
      },
      { timeout: 7_000 }
    )
    .toEqual({
      activeThread: "team",
      display: "flex",
      scrollBehavior: "auto",
      isScrolled: true,
      hasLongHistory: true,
    });

  const idleMutationCount = await page.evaluate(async () => {
    const root = document.querySelector(".dashboard-chat-widget");
    let count = 0;
    const observer = new MutationObserver((records) => {
      count += records.reduce(
        (total, record) => total + record.addedNodes.length + record.removedNodes.length + (record.type === "attributes" ? 1 : 0),
        0
      );
    });
    observer.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ["aria-current", "class"] });
    await new Promise((resolve) => window.setTimeout(resolve, 4200));
    observer.disconnect();
    return count;
  });
  expect(idleMutationCount).toBeLessThanOrEqual(60);

  await page.locator("[data-dashboard-chat-list]").evaluate((list) => {
    list.scrollTo({ top: 0, behavior: "auto" });
  });
  await expect.poll(async () => (await readThreadViewState()).scrollTop, { timeout: 3_000 }).toBeLessThan(4);
  await page.locator("[data-dashboard-chat-list]").hover();
  await page.mouse.wheel(0, 900);
  await expect.poll(async () => (await readThreadViewState()).scrollTop, { timeout: 3_000 }).toBeGreaterThan(80);

  const directThread = page.locator(`[data-dashboard-chat-thread="${directThreadId}"]`).first();
  await expect(directThread).toBeVisible();
  await expect(directThread).toContainText("QA long DM thread message 55");
  const history = page.locator("[data-dashboard-chat-list]");
  const historyLoader = history.locator("[data-dashboard-chat-history-loading]");
  try {
    await directThread.click();
    await expect.poll(() => directHistoryReads).toBeGreaterThan(0);
    await expect(history).toHaveAttribute("data-dashboard-chat-active-thread", directThreadId);
    await expect(history).toHaveAttribute("aria-busy", "true");
    await expect(historyLoader).toHaveText("Loading messages…");
    await expect(history.locator("[data-dashboard-chat-message-card]")).toHaveCount(0);
    await expect(directThread).toContainText("QA long DM thread message 55");
    releaseDirectHistory();
    await expect.poll(() => olderHistoryReads).toBeGreaterThan(0);
    await expect(historyLoader).toHaveText("Loading messages…");
    await expect(history.locator("[data-dashboard-chat-message-card]")).toHaveCount(0);
  } finally {
    releaseDirectHistory();
    releaseOlderHistory();
  }
  await expect
    .poll(async () => (await readThreadViewState()).activeThread, { timeout: 7_000 })
    .toBe(directThreadId);
  await expect
    .poll(async () => (await readThreadViewState()).visibleText, { timeout: 7_000 })
    .toContain("QA long DM thread message 55");
  await expect(page.locator("[data-dashboard-chat-list] [data-dashboard-chat-message-card]")).toHaveCount(55);
  await expect(historyLoader).toHaveCount(0);
  await expect(history).not.toHaveAttribute("aria-busy", "true");
  await expect(history.locator(".dashboard-chat-message.is-preview")).toHaveCount(0);

  const directState = await readThreadViewState();
  expect(directState.scrollTop).toBeGreaterThan(0);
  expect(directState.maxScrollTop).toBeGreaterThan(400);
  expect(directState.visibleText).not.toContain("QA long team thread message 80");
  expect(pageErrors).toEqual([]);
  expect(boot.pageErrors).toEqual([]);
});

test("Chat delete message does not resurrect after reload", async ({ page }) => {
  const messageId = `qa-chat-delete-${Date.now()}`;
  const messageText = `QA delete stays deleted ${Date.now()}`;
  const deleteActions = [];
  const now = new Date().toISOString();
  const serverMessages = [
    {
      id: messageId,
      userId: "dev-user-mak",
      threadId: "team",
      text: messageText,
      createdAt: now,
      deliveredAt: now,
      readBy: ["dev-user-mak"],
      mentionedUserIds: [],
      author: {
        id: "dev-user-mak",
        firstName: "Mak",
        lastName: "Lind",
        role: "admin",
        status: "active",
      },
    },
  ];

  await installQaChatApiAuth(page);
  await page.route("**/api/chat**", async (route) => {
    const request = route.request();
    if (request.method() !== "POST") {
      await fulfillQaChatPayload(route, serverMessages, { threadIds: ["team"] });
      return;
    }

    const payload = request.postDataJSON();
    if (payload.action === "deleteMessage") {
      deleteActions.push(payload);
      serverMessages.splice(0, serverMessages.length);
      await fulfillQaChatPayload(route, serverMessages, { threadIds: ["team"] });
      return;
    }

    await fulfillQaChatPayload(route, serverMessages, { threadIds: ["team"] });
  });

  await bootApp(page);
  await page.waitForFunction(() => Boolean(window.platformAuthStore), null, { timeout: 15_000 });
  await page.evaluate(() => {
    const currentUser = window.platformAuthStore.getCurrentUser?.() || {};
    window.platformAuthStore.getAccessToken = async () => "qa-chat-token";
    window.platformAuthStore.refreshAccessToken = async () => "qa-chat-token";
    window.platformAuthStore.writeUsers?.([
      {
        ...currentUser,
        id: "dev-user-mak",
        firstName: currentUser.firstName || "Mak",
        lastName: currentUser.lastName || "Lind",
        role: "admin",
        status: "active",
      },
    ]);
    window.platformAuthStore.setCurrentUser?.("dev-user-mak");
  });

  await page.locator("[data-dashboard-chat-widget-toggle]").first().click();
  await expect(page.locator(".dashboard-chat-widget.is-open")).toBeVisible();
  await expect(page.locator(`[data-dashboard-chat-message-id="${messageId}"]`)).toBeVisible();

  const message = page.locator(`[data-dashboard-chat-message-id="${messageId}"]`);
  await message.locator(".dashboard-chat-message-menu > summary").click();
  const removeMessageButton = page.locator(`[data-dashboard-remove-message="${messageId}"]`);
  await expect(removeMessageButton).toBeHidden();
  await message.locator(".dashboard-chat-message-menu-panel").getByText("Delete…", { exact: true }).click();
  await expect(removeMessageButton).toBeVisible();
  await removeMessageButton.click();
  await expect(page.locator(".dashboard-chat-confirm-card")).toBeVisible();
  await page.locator("[data-dashboard-chat-confirm-apply]").click();

  await expect(page.locator(`[data-dashboard-chat-message-id="${messageId}"]`)).toHaveCount(0);
  await expect(page.locator("[data-dashboard-chat-list]")).not.toContainText(messageText);
  expect(deleteActions.some((payload) => payload.action === "deleteMessage" && payload.messageId === messageId)).toBe(true);

  await page.reload({ waitUntil: "domcontentloaded" });
  await waitForPlatformShell(page);
  await dismissDashboardModal(page);
  const openWidgetCount = await page.locator(".dashboard-chat-widget.is-open").count();
  if (!openWidgetCount) {
    await page.locator("[data-dashboard-chat-widget-toggle]").first().click();
  }

  await expect(page.locator(".dashboard-chat-widget.is-open")).toBeVisible();
  await expect(page.locator(`[data-dashboard-chat-message-id="${messageId}"]`)).toHaveCount(0);
  await expect(page.locator("[data-dashboard-chat-list]")).not.toContainText(messageText);
});

test("Chat clears only the confirmed thread and reports a failed attempt", async ({ page }) => {
  await page.setViewportSize({ width: 1165, height: 764 });
  const colleague = { id: "qa-chat-ceri", firstName: "Ceri", lastName: "Bowley", role: "coach", status: "active" };
  const directThreadId = `dm:${qaChatCurrentUserId}:${colleague.id}`;
  const threadOptions = {
    team: { id: "11111111-1111-4111-8111-111111111111", permissions: { canManage: true } },
    [directThreadId]: {
      id: "22222222-2222-4222-8222-222222222222",
      title: "Ceri Bowley",
      participants: [{ userId: qaChatCurrentUserId }, { userId: colleague.id }],
    },
  };
  const chatOptions = { threadIds: ["team", directThreadId], threadOptions };
  const serverMessages = [
    { id: "qa-clear-team-first", threadId: "team", text: "First team message to clear" },
    { id: "qa-clear-team-latest", threadId: "team", text: "Latest team message to clear" },
    { id: "qa-clear-direct", threadId: directThreadId, text: "Other conversation stays", userId: colleague.id, author: colleague },
  ].map((message, index) => ({
    ...message,
    userId: message.userId || qaChatCurrentUserId,
    createdAt: new Date(Date.now() - (3 - index) * 60_000).toISOString(),
    readBy: [qaChatCurrentUserId],
  }));
  const clearActions = [];
  const { promise: directReadReceipt, resolve: finishDirectReadReceipt } = Promise.withResolvers();

  await installQaChatApiAuth(page);
  await page.route("**/api/chat**", async (route) => {
    const request = route.request();
    if (request.method() === "GET") {
      const requestedThreadId = new URL(request.url()).searchParams.get("threadId");
      if (chatOptions.threadIds.includes(requestedThreadId)) {
        const threadMessages = serverMessages.filter((message) => message.threadId === requestedThreadId);
        const summary = createQaChatPayload(threadMessages, { ...chatOptions, threadIds: [requestedThreadId] });
        const thread = { ...summary.threads[0], historyComplete: true };
        await route.fulfill({ json: { ...summary, thread, threads: [thread], nextCursor: "" } });
      } else {
        const summaries = createQaChatPayload(serverMessages, chatOptions);
        await route.fulfill({ json: { ...summaries, messages: [] } });
      }
      return;
    }
    const payload = request.postDataJSON();
    if (payload.action === "markThreadRead" && payload.threadId === directThreadId) {
      // Acknowledge the incidental receipt after the history check so it cannot invalidate the in-flight read.
      await directReadReceipt;
      await route.fulfill({ json: { ok: true } });
      return;
    }
    if (payload.action !== "clearThread") {
      await fulfillQaChatPayload(route, serverMessages, chatOptions);
      return;
    }

    clearActions.push(payload);
    if (payload.threadId !== "team" || payload.threadType !== "team") {
      await route.fulfill({ status: 404, json: { ok: false, reason: "QA thread not found" } });
      return;
    }
    if (clearActions.length === 1) {
      await route.fulfill({ status: 409, json: { ok: false, reason: "QA temporary clear failure" } });
      return;
    }
    serverMessages.splice(0, serverMessages.length, ...serverMessages.filter((message) => message.threadId !== "team"));
    await route.fulfill({
      json: { ok: true, action: "clearThread", clearedAt: new Date().toISOString(), auditId: "qa-clear-audit" },
    });
  });

  await bootApp(page);
  await page.evaluate(({ userId, colleague }) => {
    const auth = window.platformAuthStore;
    const currentUser = auth.getCurrentUser();
    auth.writeUsers([
      { ...currentUser, id: userId, role: "admin", status: "active" },
      { ...colleague, team: currentUser.team },
    ]);
    auth.setCurrentUser(userId);
  }, { userId: qaChatCurrentUserId, colleague });

  await page.locator("[data-dashboard-chat-widget-toggle]").first().click();
  const widget = page.locator(".dashboard-chat-widget.is-open");
  const history = widget.locator("[data-dashboard-chat-list]");
  const inbox = widget.locator("[data-dashboard-chat-thread-list]");
  const team = inbox.locator('[data-dashboard-chat-thread="team"]');
  const direct = inbox.locator(`[data-dashboard-chat-thread="${directThreadId}"]`);
  await team.click();
  await expect(history.getByText("First team message to clear")).toBeVisible();
  await expect(history.getByText("Latest team message to clear")).toBeVisible();
  await expect(direct).toContainText("Other conversation stays");

  const more = widget.locator('summary[aria-label="Open chat menu"]');
  const deleteChat = widget.getByRole("button", { name: "Delete Chat", exact: true });
  const confirmation = widget.getByRole("dialog", { name: "Delete chat history?", exact: true });
  const confirmDelete = confirmation.getByRole("button", { name: "Delete Chat", exact: true });
  const openConfirmation = async () => {
    await more.click();
    await deleteChat.click();
    await expect(confirmation).toBeVisible();
  };
  await more.click();
  await expect(deleteChat).toHaveAttribute("data-dashboard-chat-clear-thread", "team");
  await expectQaChatConversationMenuActions(widget, [["Delete Chat", "Delete messages for everyone"]]);
  const trashIcon = deleteChat.locator('svg[aria-hidden="true"]');
  await expect(trashIcon).toHaveAttribute("width", "16");
  await expect(trashIcon).toHaveAttribute("height", "16");
  const redEmphasis = await deleteChat.evaluate((button) => {
    const [red, green, blue] = getComputedStyle(button).color.match(/[\d.]+/g).map(Number);
    return red - Math.max(green, blue);
  });
  expect(redEmphasis).toBeGreaterThan(30);
  await deleteChat.click();
  await expect(confirmation).toBeVisible();
  await expect(confirmation).toHaveAccessibleDescription(/(?:deletes.*messages|messages.*deleted).*for everyone/i);
  await expect(confirmation).toHaveAccessibleDescription(/conversation.*(?:remains|stays) available/i);
  await expect(confirmDelete).toBeVisible();
  expect(clearActions).toHaveLength(0);
  await confirmation.getByRole("button", { name: "Cancel" }).click();
  await expect(confirmation).toBeHidden();
  await expect(history.getByText("Latest team message to clear")).toBeVisible();
  expect(clearActions).toHaveLength(0);

  await openConfirmation();
  await confirmDelete.click();
  await expect(confirmation).toBeHidden();
  await expect(page.getByText("Could not clear this conversation. Try again.", { exact: true })).toBeVisible();
  await expect(history.getByText("First team message to clear")).toBeVisible();
  await expect(history.getByText("Latest team message to clear")).toBeVisible();
  expect(clearActions).toHaveLength(1);

  await openConfirmation();
  const refreshedClearedHistory = page.waitForResponse(async (response) => {
    const url = new URL(response.url());
    if (url.pathname !== "/api/chat" || url.searchParams.get("threadId") !== "team" ||
        response.request().method() !== "GET" || !response.ok()) {
      return false;
    }
    const payload = await response.json();
    return payload.thread?.historyComplete === true && payload.messages?.length === 0;
  });
  await confirmDelete.click();
  await expect(page.getByText("Conversation cleared.", { exact: true })).toBeVisible();
  await refreshedClearedHistory;
  await expect(history.getByText("No messages yet")).toBeVisible();
  await expect(history).not.toHaveAttribute("aria-busy", "true");
  await expect(history.locator("[data-dashboard-chat-message-id]")).toHaveCount(0);
  await expect(team).not.toContainText("Latest team message to clear");
  const expectedAction = expect.objectContaining({ action: "clearThread", threadId: "team", threadType: "team" });
  expect(clearActions).toEqual([expectedAction, expectedAction]);

  try {
    await direct.click();
    await expect(history).toHaveAttribute("data-dashboard-chat-active-thread", directThreadId);
    await expect(history.getByText("Other conversation stays")).toBeVisible();
  } finally {
    finishDirectReadReceipt();
  }
  await team.click();
  await expect(history.getByText("No messages yet")).toBeVisible();
  await expect(history.locator("[data-dashboard-chat-message-id]")).toHaveCount(0);
});

test("Chat compose send clears input and keeps sent message after reload", async ({ page }) => {
  const stamp = Date.now();
  const normalMessages = [`QA first quiet send ${stamp}`, `QA second quiet send ${stamp}`];
  const retryText = `QA retry after failure ${stamp}`;
  const failureReason = "QA send requires a retry";
  const chatActions = [];
  const serverMessages = [];
  const confirmations = new Map(normalMessages.map((messageText) => {
    let confirm;
    const pending = new Promise((resolve) => { confirm = resolve; });
    return [messageText, { pending, confirm }];
  }));
  let rejectedFirstAttempt = false;

  await installQaChatApiAuth(page);
  await page.route("**/api/chat**", async (route) => {
    const request = route.request();
    if (request.method() !== "POST") {
      await fulfillQaChatPayload(route, serverMessages, { threadIds: ["team"] });
      return;
    }

    const payload = request.postDataJSON();
    chatActions.push(payload);
    if (payload.action !== "sendMessage") {
      await fulfillQaChatPayload(route, serverMessages, { threadIds: ["team"] });
      return;
    }
    await confirmations.get(payload.text)?.pending;
    if (payload.text === retryText && !rejectedFirstAttempt) {
      rejectedFirstAttempt = true;
      await route.fulfill({ status: 409, json: { ok: false, reason: failureReason } });
      return;
    }

    const now = new Date().toISOString();
    const message = {
      id: payload.clientMessageId || payload.id || `qa-sent-${Date.now()}`,
      clientMessageId: payload.clientMessageId || payload.id || "",
      userId: "dev-user-mak",
      threadId: payload.threadId || "team",
      text: payload.text,
      createdAt: now,
      deliveredAt: now,
      readBy: ["dev-user-mak"],
      mentionedUserIds: payload.mentionedUserIds || [],
      status: "sent",
      author: {
        id: "dev-user-mak",
        firstName: "Mak",
        lastName: "Lind",
        role: "coach",
        status: "active",
      },
    };
    serverMessages.push(message);

    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({
        ok: true,
        message,
        messages: serverMessages,
        thread: {
          id: "team",
          threadId: "team",
          legacyThreadId: "team",
          type: "team",
          title: "North Carolina Courage Chat",
          messageCount: serverMessages.length,
          unreadCount: 0,
          lastMessage: message,
          lastMessageAt: now,
        },
        threads: [createQaChatThread("team", serverMessages)],
        pagination: {},
      }),
    });
  });

  await bootApp(page);
  await page.waitForFunction(() => Boolean(window.platformAuthStore), null, { timeout: 15_000 });
  await page.evaluate(() => {
    const currentUser = window.platformAuthStore.getCurrentUser?.() || {};
    const currentUserId = currentUser.id || "dev-user-mak";
    window.platformAuthStore.getAccessToken = async () => "qa-chat-token";
    window.platformAuthStore.refreshAccessToken = async () => "qa-chat-token";
    window.platformAuthStore.writeUsers?.([
      {
        ...currentUser,
        id: currentUserId,
        firstName: currentUser.firstName || "Mak",
        lastName: currentUser.lastName || "Lind",
        role: currentUser.role || "coach",
        status: "active",
      },
    ]);
    window.platformAuthStore.setCurrentUser?.(currentUserId);
  });

  await page.locator("[data-dashboard-chat-widget-toggle]").first().click();
  const chat = page.locator(".dashboard-chat-widget.is-open");
  const composer = chat.locator("[data-dashboard-chat-input]");
  const send = chat.getByRole("button", { name: "Send message", exact: true });
  const history = chat.locator("[data-dashboard-chat-list]");
  const overlay = chat.locator("[data-dashboard-chat-status-overlay]");
  const toast = chat.locator("[data-dashboard-chat-widget-toast]");
  const messageCard = (text) => history.locator("[data-dashboard-chat-message-card]").filter({ hasText: text });
  const deliveryStatus = (message, status) => message.locator(`[data-dashboard-chat-message-delivery-status="${status}"]`);
  const submitMessage = async (text) => {
    await composer.fill(text);
    await send.click();
    await expect(composer).toHaveValue("");
  };

  await expect(chat).toBeVisible();
  await expect(history.getByText("No messages yet", { exact: true })).toBeVisible();
  await expect(overlay).toHaveCount(0);
  for (const text of normalMessages) {
    const message = messageCard(text);
    try {
      await submitMessage(text);
      await expect.poll(() => chatActions.some((payload) => payload.action === "sendMessage" && payload.text === text)).toBe(true);
      await expect(deliveryStatus(message, "pending")).toBeVisible();
      await expect(overlay).toHaveCount(0);
      await expect(toast).toBeHidden();
    } finally {
      confirmations.get(text).confirm();
    }
    await expect(deliveryStatus(message, "sent")).toBeVisible();
    await expect(overlay).toHaveCount(0);
    await expect(toast).toBeHidden();
    await expect(message).toHaveCount(1);
  }

  await submitMessage(retryText);
  const failedMessage = messageCard(retryText);
  await expect(deliveryStatus(failedMessage, "failed")).toBeVisible();
  await expect(toast).toContainText(failureReason);
  await expect(toast).toBeVisible();
  await failedMessage.locator('.dashboard-chat-message-menu > summary').click();
  const retry = failedMessage.getByRole("menuitem", { name: "Retry send", exact: true });
  await expect(retry).toBeVisible();
  await retry.click();
  await expect(deliveryStatus(failedMessage, "sent")).toBeVisible();
  await expect(failedMessage).toHaveCount(1);
  const sends = chatActions.filter((payload) => payload.action === "sendMessage");
  expect(sends.map((payload) => payload.text)).toEqual([...normalMessages, retryText, retryText]);
  expect(sends[3].clientMessageId).toBe(sends[2].clientMessageId);

  await page.reload({ waitUntil: "domcontentloaded" });
  await waitForPlatformShell(page);
  await dismissDashboardModal(page);
  if (!(await chat.count())) {
    await page.locator("[data-dashboard-chat-widget-toggle]").first().click();
  }

  await expect(chat).toBeVisible();
  await expect(composer).toHaveValue("");
  for (const text of [...normalMessages, retryText]) {
    await expect(messageCard(text)).toBeVisible();
    await expect(messageCard(text)).toHaveCount(1);
  }
});

test("Chat attachment composer captures and sends a camera photo", async ({ page }) => {
  const attachmentId = "qa-camera-attachment";
  const sentMessageId = "qa-camera-photo-message";
  const draftText = "Draft kept while taking a photo";
  const incomingId = "qa-camera-incoming";
  const nextDraft = "A new draft while the photo is being sent";
  let releaseSend;
  const heldSend = new Promise((resolve) => { releaseSend = resolve; });
  let releaseHistory;
  const heldHistory = new Promise((resolve) => { releaseHistory = resolve; });
  const chatActions = [];
  const serverMessages = [];
  const uploads = [];
  let uploadType;
  let attachment;
  let sendAuthorization;
  let releaseUpload;
  const heldUpload = new Promise((resolve) => { releaseUpload = resolve; });
  await page.setViewportSize({ width: 1165, height: 764 });
  await installQaChatApiAuth(page);
  await page.route("**/api/chat**", async (route) => {
    const request = route.request();
    if (request.method() !== "POST") {
      const query = new URL(request.url()).searchParams;
      if (query.get("threadId") === "team" && query.get("view") !== "threads") await heldHistory;
      await fulfillQaChatPayload(route, serverMessages, { threadIds: ["team"] });
      return;
    }
    if (request.headers()["content-type"]?.startsWith("multipart/form-data")) {
      uploadType = request.headers()["content-type"];
      uploads.push(request.postDataBuffer());
      await heldUpload;
      await route.fulfill({ json: { ok: true } });
      return;
    }
    const payload = request.postDataJSON();
    chatActions.push(payload);
    if (payload.action === "createAttachmentIntent") {
      const { fileName, mimeType, byteSize } = payload;
      attachment = { id: attachmentId, metadata: { fileName, mimeType, byteSize } };
      await route.fulfill({ json: { ok: true, attachment } });
      return;
    }
    if (payload.action === "sendMessage") {
      await heldSend;
      sendAuthorization = request.headers().authorization;
      const message = {
        id: sentMessageId,
        clientMessageId: payload.clientMessageId,
        threadId: payload.threadId,
        userId: qaChatCurrentUserId,
        text: payload.text,
        createdAt: new Date().toISOString(),
        status: "sent",
        readBy: [qaChatCurrentUserId],
        attachments: payload.attachmentIds?.includes(attachmentId) ? [attachment] : [],
      };
      serverMessages.push(message);
      const response = createQaChatPayload(serverMessages, { threadIds: ["team"] });
      await route.fulfill({ json: { ...response, thread: response.threads[0], message } });
      return;
    }
    await route.fulfill({ json: { ok: true } });
  });

  await bootApp(page);
  await page.evaluate(() => {
    const camera = { allowed: false, requests: [], tracks: [] };
    window.qaChatCamera = camera;
    Object.defineProperty(navigator.mediaDevices, "getUserMedia", {
      configurable: true,
      value: async (constraints) => {
        camera.requests.push(constraints);
        if (!camera.allowed) throw new DOMException("Test camera permission denied", "NotAllowedError");
        const canvas = document.createElement("canvas");
        canvas.width = 320;
        canvas.height = 180;
        const context = canvas.getContext("2d");
        const stream = canvas.captureStream(12);
        const [track] = stream.getVideoTracks();
        camera.tracks.push(track);
        const draw = (frame) => {
          if (track.readyState === "ended") return;
          context.fillStyle = frame % 2 === 0 ? "#176b58" : "#0f172a";
          context.fillRect(0, 0, canvas.width, canvas.height);
          requestAnimationFrame(() => draw(frame + 1));
        };
        draw(0);
        return stream;
      },
    });
  });

  await page.locator("[data-dashboard-chat-widget-toggle]").first().click();
  const chat = page.locator(".dashboard-chat-widget.is-open");
  const addAttachment = chat.locator(".dashboard-chat-attachment-menu > summary");
  const takePhoto = chat.locator("[data-dashboard-chat-take-photo]");
  const camera = page.getByRole("dialog", { name: "Take photo" });
  const preview = camera.locator("[data-dashboard-chat-camera-preview]");
  const photo = camera.locator("img[data-dashboard-chat-camera-photo]");
  const capture = camera.getByRole("button", { name: "Capture photo", exact: true });
  const attachPhoto = camera.getByRole("button", { name: "Attach photo", exact: true });
  const trackStates = () => page.evaluate(() => window.qaChatCamera.tracks.map((track) => track.readyState));
  const composer = chat.locator("[data-dashboard-chat-input]");
  const openCamera = async () => {
    await addAttachment.click();
    await takePhoto.click();
    await expect(camera).toBeVisible();
  };

  await composer.fill(draftText);
  // Finish the initial history read between opening + and choosing the camera.
  try {
    await addAttachment.click();
    await takePhoto.focus();
    await expect(takePhoto).toBeFocused();
    serverMessages.push({
      id: incomingId, userId: "qa-chat-ceri", threadId: "team", text: "Incoming while choosing a photo",
      createdAt: new Date().toISOString(), readBy: [qaChatCurrentUserId],
    });
  } finally {
    releaseHistory();
  }
  await expect(chat.locator(`[data-dashboard-chat-message-id="${incomingId}"]`)).toBeVisible();
  await expect(takePhoto).toBeVisible();
  await expect(takePhoto).toBeFocused();
  await expect(composer).toHaveValue(draftText);
  await takePhoto.click();
  await expect(camera).toBeVisible();
  const chooseImage = camera.getByRole("button", { name: "Choose image", exact: true });
  await expect(camera.getByText(/camera.*(permission|denied|blocked)|allow.*camera/i)).toBeVisible();
  await expect(camera.getByRole("button", { name: "Try again", exact: true })).toBeVisible();
  await expect(camera.getByRole("button", { name: "Cancel", exact: true })).toBeVisible();
  await expect(chooseImage).toBeVisible();
  const chooserOpened = page.waitForEvent("filechooser", { timeout: 5_000 });
  await chooseImage.click();
  const chooser = await chooserOpened;
  expect(await chooser.element().evaluate((input) => input.accept)).toBe("image/*");
  await chooser.setFiles([]);
  await expect(camera).toBeHidden();
  await expect(composer).toHaveValue(draftText);
  expect(uploads).toHaveLength(0);

  await page.evaluate(() => { window.qaChatCamera.allowed = true; });
  await openCamera();
  await expect(preview).toHaveJSProperty("videoWidth", 320);
  await camera.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(camera).toBeHidden();
  await expect(addAttachment).toBeFocused();
  await expect(composer).toHaveValue(draftText);
  await expect.poll(trackStates).toEqual(["ended"]);
  expect(uploads).toHaveLength(0);

  await openCamera();
  for (const attempt of [1, 2]) {
    await expect(preview).toHaveJSProperty("videoWidth", 320);
    await expect(photo).toBeHidden();
    await expect(attachPhoto).toBeHidden();
    await capture.click();
    await expect(preview).toBeHidden();
    await expect(photo).toBeVisible();
    await expect(photo).toHaveJSProperty("naturalWidth", 320);
    await expect.poll(trackStates).toEqual(Array(attempt + 1).fill("ended"));
    await expect(attachPhoto).toBeEnabled();
    await expect(composer).toHaveValue(draftText);
    expect(uploads).toHaveLength(0);
    expect(chatActions.some(({ action }) => action === "createAttachmentIntent" || action === "sendMessage")).toBe(false);
    if (attempt === 1) await camera.getByRole("button", { name: "Retake", exact: true }).click();
  }
  const edit = camera.locator("[data-dashboard-chat-camera-edit]");
  await expect(edit).toHaveAccessibleName("Add text");
  await edit.click();
  const background = camera.getByRole("button", { name: "Text background", exact: true });
  await expect(background).toHaveAttribute("aria-pressed", "true");
  const caption = camera.locator("[data-dashboard-chat-camera-caption]");
  await caption.fill("Press together");
  const overlay = camera.locator("canvas");
  await expect(overlay).toBeVisible();
  // Measure only yellow glyphs so the background and white default text cannot pass.
  const yellowText = () => overlay.evaluate(canvas => {
    const { width, height } = canvas;
    const { data } = canvas.getContext("2d").getImageData(0, 0, width, height);
    let left = width, right = -1, top = height, bottom = -1;
    // On the solid camera frame only the dark backing lowers the green channel.
    let hasBacking = false;
    for (let i = 0; i < width * height; i++) {
      if (data[i * 4 + 1] < data[1] - 8) hasBacking = true;
      if (data[i * 4] < 200 || data[i * 4 + 1] < 155 || data[i * 4 + 2] > 160) continue;
      const x = i % width, y = Math.floor(i / width);
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
    }
    if (right < left) return null;
    return { hasBacking, span: right - left + 1, x: (left + right) / (2 * width), y: (top + bottom) / (2 * height) };
  });
  expect(await yellowText()).toBeNull();
  await camera.getByRole("button", { name: "Yellow", exact: true }).click();
  const size = camera.getByRole("slider", { name: "Text size" });
  await expect(size).toHaveValue("100");
  await expect.poll(yellowText).not.toBeNull();
  const original = await yellowText();
  await size.press("ArrowRight");
  await expect(size).toHaveValue("105");
  await expect.poll(async () => (await yellowText())?.span).toBeGreaterThan(original.span);
  expect((await yellowText()).hasBacking).toBe(true);
  await background.click();
  await expect(background).toHaveAttribute("aria-pressed", "false");
  await caption.press("Enter");
  await expect(caption).toBeHidden();
  await expect(composer).toHaveValue(draftText);
  expect(uploads).toHaveLength(0);
  expect(chatActions.some(({ action }) => action === "createAttachmentIntent" || action === "sendMessage")).toBe(false);
  await expect(overlay).toBeVisible();
  const frame = await overlay.evaluate(canvas => {
    const rect = canvas.getBoundingClientRect();
    const scale = Math.min(rect.width / canvas.width, rect.height / canvas.height);
    const width = canvas.width * scale, height = canvas.height * scale;
    return { x: rect.x + (rect.width - width) / 2, y: rect.y + (rect.height - height) / 2, width, height };
  });
  const beforeDrag = await yellowText();
  expect(beforeDrag.hasBacking).toBe(false);
  expect(beforeDrag.span).toBeGreaterThan(original.span);
  expect(beforeDrag.x).toBeCloseTo(.5, 1);
  expect(beforeDrag.y).toBeCloseTo(.61, 1);
  await page.mouse.move(frame.x + frame.width * .5, frame.y + frame.height * .61);
  await page.mouse.down();
  await page.mouse.move(frame.x + frame.width * .3, frame.y + frame.height * .35, { steps: 8 });
  await page.mouse.up();
  await expect.poll(yellowText).toMatchObject({ hasBacking: false, x: expect.closeTo(.3, 1), y: expect.closeTo(.35, 1) });
  expect((await yellowText()).span).toBeGreaterThan(original.span);
  await edit.click();
  await background.click();
  await camera.getByRole("button", { name: "Background color", exact: true }).click();
  await camera.getByLabel("Custom background color", { exact: true }).fill("#7925b8");
  const opacity = camera.getByRole("slider", { name: "Background opacity", exact: true });
  await opacity.press("End");
  await expect(opacity).toHaveValue("100");
  // Locate opaque backing pixels first. The simulated camera alternates between two solid colors.
  const backing = await overlay.evaluate(canvas => {
    const { data } = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height);
    const pixels = [];
    for (let i = 0; i < data.length; i += 4) {
      if (data[i] === 121 && data[i + 1] === 37 && data[i + 2] === 184) pixels.push(i);
    }
    const half = [121, 37, 184].map((channel, i) => (channel + data[i]) / 2);
    return { pixels, half };
  });
  expect(backing.pixels.length).toBeGreaterThan(150);
  await opacity.fill("50");
  await expect(opacity).toHaveValue("50");
  await caption.click();
  await expect(size).toHaveValue("105");
  await caption.press("Enter");
  expect(await yellowText()).toMatchObject({ x: expect.closeTo(.3, 1), y: expect.closeTo(.35, 1) });
  const expectedPhoto = await overlay.evaluate(canvas => canvas.toDataURL("image/jpeg", .88).split(",")[1]);
  const send = chat.getByRole("button", { name: "Send message", exact: true });
  try {
    await attachPhoto.click();
    await expect(camera).toBeHidden();
    await expect.poll(() => uploads.length).toBe(1);
    await expect(chat.getByText("Uploading file", { exact: true })).toBeVisible();
    await expect(send).toBeDisabled();
    await composer.press("Enter");
    await expect(composer).toHaveValue(draftText);
  } finally {
    releaseUpload();
  }
  await expect(chat.getByText("File ready", { exact: true })).toBeVisible();
  await expect(send).toBeEnabled();
  await expect(composer).toHaveValue(draftText);
  await expect.poll(trackStates).toEqual(["ended", "ended", "ended"]);
  const requests = await page.evaluate(() => window.qaChatCamera.requests);
  expect(requests).toHaveLength(4);
  for (const constraints of requests) {
    expect(constraints).toMatchObject({ audio: false, video: { width: { ideal: 1280 }, height: { ideal: 720 } } });
  }
  const intents = chatActions.filter(({ action }) => action === "createAttachmentIntent");
  expect(intents).toHaveLength(1);
  expect(intents[0]).toMatchObject({
    threadId: "team",
    fileName: expect.stringMatching(/\.jpe?g$/i),
    mimeType: "image/jpeg",
  });
  expect(intents[0].byteSize).toBeGreaterThan(0);
  expect(uploads).toHaveLength(1);
  expect(uploads[0].includes(Buffer.from("uploadAttachmentObject"))).toBe(true);
  expect(uploads[0].includes(Buffer.from(attachmentId))).toBe(true);
  expect(uploads[0].includes(Buffer.from([0xff, 0xd8, 0xff]))).toBe(true);
  const upload = await new Response(uploads[0], { headers: { "Content-Type": uploadType } }).formData();
  const uploadedPhoto = Buffer.from(await upload.get("file").arrayBuffer());
  expect(uploadedPhoto.equals(Buffer.from(expectedPhoto, "base64"))).toBe(true);
  // Verify the same pixels now contain the 50% blend, allowing for JPEG compression.
  const blendedPixels = await page.evaluate(async ({ encoded, pixels, half }) => {
    const photo = new Image();
    photo.src = "data:image/jpeg;base64," + encoded;
    await photo.decode();
    const canvas = document.createElement("canvas");
    canvas.width = photo.naturalWidth;
    canvas.height = photo.naturalHeight;
    const ctx = canvas.getContext("2d");
    ctx.drawImage(photo, 0, 0);
    const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
    return pixels.filter(i => half.every((value, c) => Math.abs(data[i + c] - value) < 15)).length;
  }, { encoded: uploadedPhoto.toString("base64"), ...backing });
  expect(blendedPixels).toBeGreaterThan(150);
  expect(chatActions.some(({ action }) => action === "sendMessage")).toBe(false);

  try {
    await send.click();
    await expect.poll(() => chatActions.filter(({ action }) => action === "sendMessage").length).toBe(1);
    await expect(composer).toHaveValue("");
    await composer.fill(nextDraft);
    await expect(send).toBeDisabled();
    await composer.press("Enter");
    await expect(composer).toHaveValue(nextDraft);
  } finally {
    releaseSend();
  }
  const sentMessage = chat.locator(`[data-dashboard-chat-message-id="${sentMessageId}"]`);
  await expect(sentMessage).toContainText(draftText);
  await expect(sentMessage).toContainText(intents[0].fileName);
  await expect(chat.locator(".dashboard-chat-attachment-draft")).toHaveCount(0);
  await expect(composer).toHaveValue(nextDraft);
  await expect(send).toBeEnabled();
  expect(sendAuthorization).toBe("Bearer qa-chat-token");
  const sends = chatActions.filter(({ action }) => action === "sendMessage");
  expect(sends).toHaveLength(1);
  expect(sends[0]).toMatchObject({
    threadId: "team",
    text: draftText,
    attachmentIds: [attachmentId],
  });
});

test("Chat compose send records, stages and explicitly sends a voice message", async ({ page }) => {
  const attachmentId = "qa-voice-attachment";
  const sentMessageId = "qa-voice-message";
  // A short silent WebM/Opus sample for both the simulated recorder and playback.
  const recordedBytes = Buffer.from([
    "GkXfo59ChoEBQveBAULygQRC84EIQoKEd2VibUKHgQRChYECGFOAZwEAAAAAAAEGEU2bdLhNu4tTq4QVSalmU6yBbk27i1OrhBZUrmtTrIGTTbuLU6uEH0O2dVOsgddNu4tTq4QcU7trU6yB9Oyv",
    "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAVSalmoCrXsYMPQkBEiYQ/gAAATYCGQ2hyb21lV0GGQ2hyb21lFlSua7+uvdeBAXPFh+a2WQQ/DZyDgQKGhkFfT1BVU2Oik09wdXNIZWFk",
    "AQIAAIC7AAAAAADhjbWERzuAAJ+BAmJkgSAfQ7Z1AQAAAAAAABHngQCjjIEAAID/A//+//7//hxTu2uNu4uzgQC3hveBAfGB1w==",
  ].join(""), "base64");
  const audioPath = "/qa/chat-voice-message.webm";
  const chatActions = [];
  const serverMessages = [];
  const uploads = [];
  let attachment;
  let releaseUpload;
  const heldUpload = new Promise((resolve) => { releaseUpload = resolve; });
  await page.setViewportSize({ width: 1165, height: 764 });
  await installQaChatApiAuth(page);
  await page.addInitScript((bytes) => {
    const microphone = { allowed: false, requests: [], tracks: [] };
    window.qaChatMicrophone = microphone;
    Object.defineProperty(navigator.mediaDevices, "getUserMedia", {
      configurable: true,
      value: async (constraints) => {
        microphone.requests.push(constraints);
        if (!microphone.allowed) throw new DOMException("Test microphone permission denied", "NotAllowedError");
        const track = { stopped: false, stop() { this.stopped = true; } };
        microphone.tracks.push(track);
        return { getTracks: () => [track] };
      },
    });

    window.MediaRecorder = class SimulatedMediaRecorder extends EventTarget {
      static isTypeSupported(mimeType) { return mimeType === "audio/webm"; }
      mimeType = "audio/webm;codecs=opus";
      state = "inactive";

      start() { this.state = "recording"; }

      stop() {
        this.state = "inactive";
        queueMicrotask(() => {
          const data = new Blob([Uint8Array.from(bytes)], { type: this.mimeType });
          this.dispatchEvent(new BlobEvent("dataavailable", { data }));
          this.dispatchEvent(new Event("stop"));
        });
      }
    };
  }, [...recordedBytes]);
  await page.route(`**${audioPath}`, (route) => route.fulfill({ contentType: "audio/webm", body: recordedBytes }));
  await page.route("**/api/chat**", async (route) => {
    const request = route.request();
    if (request.method() !== "POST") {
      await fulfillQaChatPayload(route, serverMessages, { threadIds: ["team"] });
      return;
    }
    if (request.headers()["content-type"]?.startsWith("multipart/form-data")) {
      uploads.push(request.postDataBuffer());
      await heldUpload;
      await route.fulfill({ json: { ok: true } });
      return;
    }
    const payload = request.postDataJSON();
    chatActions.push(payload);
    if (payload.action === "createAttachmentIntent") {
      const { fileName, mimeType, byteSize } = payload;
      attachment = { id: attachmentId, metadata: { fileName, mimeType, byteSize } };
      await route.fulfill({ json: { ok: true, attachment } });
      return;
    }
    if (payload.action === "sendMessage") {
      const message = {
        id: sentMessageId,
        clientMessageId: payload.clientMessageId,
        threadId: payload.threadId,
        userId: qaChatCurrentUserId,
        text: payload.text,
        createdAt: new Date().toISOString(),
        readBy: [qaChatCurrentUserId],
        attachments: [{ ...attachment, bucket: "chat-attachments", path: "qa/chat-voice-message.webm", status: "ready" }],
      };
      serverMessages.push(message);
      const response = createQaChatPayload(serverMessages, { threadIds: ["team"] });
      await route.fulfill({ json: { ...response, thread: response.threads[0], message } });
      return;
    }
    await route.fulfill({ json: { ok: true } });
  });

  await bootApp(page);
  await page.evaluate((path) => {
    window.platformAuthStore.getSupabaseClient = () => ({
      storage: { from: () => ({ createSignedUrl: async () => ({ data: { signedUrl: path } }) }) },
    });
  }, audioPath);
  await page.locator(".dashboard-chat-launcher").click();
  const chat = page.locator(".dashboard-chat-widget.is-open");
  const form = chat.locator("[data-dashboard-chat-form]");
  const composer = form.locator("[data-dashboard-chat-input]");
  const draftAttachment = chat.locator(".dashboard-chat-attachment-draft");
  const record = form.getByRole("button", { name: "Record voice message", exact: true });
  const send = form.getByRole("button", { name: "Send message", exact: true });
  await expect(record).toBeVisible();
  await expectQaDesktopChatComposerGeometry(form);
  await composer.fill("  ");
  await expect(record).toBeVisible();
  await expect(send).toBeHidden();
  await composer.fill("Text to send");
  await expect(send).toBeVisible();
  await expect(record).toBeHidden();
  await expectQaDesktopChatComposerGeometry(form);
  await composer.clear();

  const dialog = page.getByRole("dialog", { name: "Voice message", exact: true });
  const status = dialog.getByRole("status");
  const cancel = dialog.getByRole("button", { name: "Cancel", exact: true });
  const stop = dialog.getByRole("button", { name: "Stop recording", exact: true });
  const add = dialog.getByRole("button", { name: "Add recording", exact: true });
  const trackStates = () => page.evaluate(() => window.qaChatMicrophone.tracks.map(({ stopped }) => stopped));
  await record.click();
  await expect(page.getByText("Microphone blocked. Set Microphone to Allow in this site's browser settings.", { exact: true })).toBeVisible();
  await expect(dialog).toBeHidden();
  await page.evaluate(() => { window.qaChatMicrophone.allowed = true; });
  await record.click();
  await expect(status).toHaveText("Recording");
  await cancel.click();
  await expect(dialog).toBeHidden();
  await expect(record).toBeFocused();
  await expect.poll(trackStates).toEqual([true]);
  expect(chatActions.filter(({ action }) => action === "createAttachmentIntent")).toHaveLength(0);

  await record.click();
  await stop.click();
  await expect(status).toHaveText("Listen to your recording.");
  const recording = dialog.locator('audio[aria-label="Recorded voice message"]');
  await expect(dialog.getByRole("button", { name: "Play voice message" })).toBeVisible();
  await expect(dialog.getByRole("slider", { name: "Seek in voice message" })).toBeEnabled();
  await expect(recording).toHaveAttribute("src", /^blob:/);
  await expect.poll(() => recording.evaluate((audio) => audio.readyState)).toBeGreaterThanOrEqual(1);
  await expect.poll(trackStates).toEqual([true, true]);
  const requests = await page.evaluate(() => window.qaChatMicrophone.requests);
  expect(requests).toEqual(Array.from({ length: 3 }, () => ({ audio: true, video: false })));

  try {
    await add.click();
    await expect(dialog).toBeHidden();
    await expect.poll(() => uploads.length).toBe(1);
    await expect(form.locator('button[type="submit"]:enabled:visible')).toHaveCount(0);
    await composer.press("Enter");
  } finally {
    releaseUpload();
  }
  await expect(send).toBeEnabled();
  await expect(draftAttachment).toBeVisible();
  expect(chatActions.filter(({ action }) => action === "createAttachmentIntent")).toEqual([
    expect.objectContaining({ threadId: "team", fileName: "Voice message.webm", mimeType: "audio/webm", byteSize: recordedBytes.length }),
  ]);
  expect(uploads[0].includes(recordedBytes)).toBe(true);
  expect(uploads[0].includes(Buffer.from(attachmentId))).toBe(true);
  expect(uploads[0].includes(Buffer.from("Content-Type: audio/webm"))).toBe(true);
  expect(chatActions.filter(({ action }) => action === "sendMessage")).toHaveLength(0);

  await send.click();
  const message = chat.locator(`[data-dashboard-chat-message-id="${sentMessageId}"]`);
  const play = message.getByRole("button", { name: "Play voice message", exact: true });
  await expect(play).toBeEnabled();
  await expect(message).not.toContainText("Attachment:");
  await expect(record).toBeVisible();
  await expect(draftAttachment).toHaveCount(0);
  expect(chatActions.filter(({ action }) => action === "sendMessage")).toEqual([
    expect.objectContaining({ threadId: "team", attachmentIds: [attachmentId] }),
  ]);
  await play.click();
  const inlineAudio = message.locator("audio");
  await expect(inlineAudio).toHaveAttribute("src", /^blob:/);
  await expect.poll(() => inlineAudio.evaluate(audio => audio.readyState)).toBeGreaterThanOrEqual(2);
  await expect.poll(() => inlineAudio.evaluate(audio => audio.played.length)).toBeGreaterThan(0);
  await expect(page.locator(".dashboard-chat-attachment-preview")).toBeHidden();
  await message.getByRole("button", { name: "Open audio preview" }).click();
  const attachmentPreview = page.locator(".dashboard-chat-attachment-preview");
  const audio = attachmentPreview.locator("audio");
  await expect(attachmentPreview).toBeVisible();
  await expect(audio).toBeVisible();
  await expect(audio).toHaveJSProperty("controls", true);
  await expect.poll(() => audio.evaluate((element) => element.readyState)).toBeGreaterThanOrEqual(2);
});

test("Chat attachment preview renders PDF pages under the production CSP", async ({ page }) => {
  const messageId = `qa-chat-attachment-${Date.now()}`;
  const attachmentName = "qa-match-recovery-brief.pdf";
  const nextAttachmentName = "qa-next.svg";
  const streams = ["1 0 0 rg", "0 0 1 rg"].map((color) => `${color}\n40 30 240 120 re f\n`);
  const pdfObjects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>",
    ...streams.map((_, index) => `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 320 180] /Resources << >> /Contents ${index + 5} 0 R >>`),
    ...streams.map((stream) => `<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}endstream`),
  ];
  let pdf = "%PDF-1.4\n";
  const offsets = pdfObjects.map((object, index) => {
    const offset = Buffer.byteLength(pdf);
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
    return `${String(offset).padStart(10, "0")} 00000 n \n`;
  });
  const xref = Buffer.byteLength(pdf);
  pdf += `xref\n0 ${offsets.length + 1}\n0000000000 65535 f \n${offsets.join("")}trailer\n<< /Size ${offsets.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  const signedUrls = {
    [`qa/${attachmentName}`]: `/qa/${attachmentName}`,
    [`qa/${nextAttachmentName}`]: `/qa/${nextAttachmentName}`,
  };
  const now = new Date().toISOString();
  const serverMessages = [
    {
      id: messageId,
      userId: "dev-user-mak",
      threadId: "team",
      text: `Attachment: ${attachmentName}`,
      createdAt: now,
      deliveredAt: now,
      readBy: ["dev-user-mak"],
      mentionedUserIds: [],
      author: {
        id: "dev-user-mak",
        firstName: "Mak",
        lastName: "Lind",
        role: "coach",
        status: "active",
      },
      attachments: [attachmentName, nextAttachmentName].map((fileName, index) => ({
        id: `${messageId}-file-${index}`,
        bucket: "chat-attachments",
        path: `qa/${fileName}`,
        fileName,
        mimeType: index === 0 ? "application/pdf" : "image/svg+xml",
        byte_size: 2048,
        status: "ready",
      })),
    },
  ];

  await page.setViewportSize({ width: 1165, height: 764 });
  await installQaChatApiAuth(page);
  const vercel = JSON.parse(readFileSync(new URL("../vercel.json", import.meta.url), "utf8"));
  const productionCsp = vercel.headers.flatMap((rule) => rule.headers)
    .find((header) => header.key === "Content-Security-Policy").value;
  await page.route((url) => url.pathname === "/", async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, headers: { ...response.headers(), "content-security-policy": productionCsp } });
  });
  let pdfRequests = 0;
  await page.route(`**/qa/${attachmentName}`, async (route) => {
    pdfRequests += 1;
    if (pdfRequests === 1) {
      await route.fulfill({ status: 404, body: "Fixture unavailable" });
      return;
    }
    await route.fulfill({ contentType: "application/pdf", body: Buffer.from(pdf) });
  });
  await page.route(`**/qa/${nextAttachmentName}`, (route) => route.fulfill({
    contentType: "image/svg+xml",
    body: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 180"><rect width="320" height="180" fill="green"/></svg>',
  }));
  await page.route("**/api/chat**", async (route) => {
    await fulfillQaChatPayload(route, serverMessages, { threadIds: ["team"] });
  });

  await bootApp(page);
  await page.waitForFunction(() => Boolean(window.platformAuthStore), null, { timeout: 15_000 });
  await page.evaluate((previewUrls) => {
    window.platformAuthStore.getAccessToken = async () => "qa-chat-token";
    window.platformAuthStore.refreshAccessToken = async () => "qa-chat-token";
    window.platformAuthStore.getSupabaseClient = () => ({
      storage: {
        from: () => ({
          createSignedUrl: async (path) => ({ data: { signedUrl: previewUrls[path] } }),
        }),
      },
      channel: () => ({
        on() {
          return this;
        },
        subscribe() {
          return this;
        },
      }),
      removeChannel: () => {},
    });
  }, signedUrls);

  await page.locator("[data-dashboard-chat-widget-toggle]").first().click();
  await expect(page.locator(".dashboard-chat-widget.is-open")).toBeVisible();

  const message = page.locator(`[data-dashboard-chat-message-id="${messageId}"]`);
  const attachmentButton = message.getByRole("button", { name: `Preview ${attachmentName}`, exact: true });
  const tooltip = attachmentButton.locator(".dashboard-chat-attachment-filename");
  await expect(attachmentButton).toBeEnabled({ timeout: 6_000 });
  await expect(message).not.toContainText(`Attachment: ${attachmentName}`);
  await expect(attachmentButton.getByText("PDF", { exact: true })).toBeVisible();
  await expect(tooltip).toBeHidden();
  const attachmentBounds = await attachmentButton.boundingBox();
  expect(attachmentBounds.width).toBeLessThanOrEqual(64);
  expect(attachmentBounds.height).toBeLessThanOrEqual(64);
  await attachmentButton.hover();
  await expect(tooltip).toBeVisible();
  await expect(tooltip).toHaveText(attachmentName);
  expect((await attachmentButton.boundingBox()).width).toBeCloseTo(attachmentBounds.width, 0);
  await page.mouse.move(0, 0);
  await expect(tooltip).toBeHidden();
  await attachmentButton.press("Tab");
  await page.keyboard.press("Shift+Tab");
  await expect(attachmentButton).toBeFocused();
  await expect(tooltip).toBeVisible();
  await attachmentButton.press("Enter");

  const preview = page.locator(".dashboard-chat-attachment-preview");
  await expect(preview).toBeVisible();
  await expect(page.locator("[data-chat-attachment-preview-title]")).toContainText(attachmentName);
  await expect(page.locator("[data-chat-attachment-preview-body]")).toBeVisible();
  await expect(page.locator("[data-chat-attachment-preview-download]")).toBeVisible();
  await expect(page.locator("[data-chat-attachment-preview-save]")).toBeVisible();
  await expect(preview.getByRole("link", { name: "Open tab" })).toHaveAttribute("href", new RegExp(`/qa/${attachmentName}$`));
  await expect(preview.getByRole("button", { name: "Close attachment preview" })).toBeFocused();
  const retry = preview.getByRole("button", { name: "Retry attachment preview" });
  await expect(preview.getByText(/^The attachment could not be loaded\./)).toBeVisible();
  await expect(retry).toBeVisible();
  await expect(preview.locator("canvas.dashboard-chat-pdf-page")).toHaveCount(0);
  await retry.click();

  const expectPdfPage = async (pageNumber, pixel) => {
    const pageLabel = `Page ${pageNumber} of 2`;
    const canvas = preview.getByRole("img", { name: pageLabel, exact: true });
    await expect(preview.getByText(pageLabel, { exact: true })).toBeVisible();
    await expect(canvas).toBeVisible();
    await expect(canvas).toHaveClass(/dashboard-chat-pdf-page/);
    await expect.poll(() => canvas.evaluate((element) => {
      const x = Math.floor(element.width / 2);
      const y = Math.floor(element.height / 2);
      return Array.from(element.getContext("2d").getImageData(x, y, 1, 1).data);
    })).toEqual(pixel);
  };
  const previousPage = preview.getByRole("button", { name: "Previous PDF page" });
  const nextPage = preview.getByRole("button", { name: "Next PDF page" });
  await expectPdfPage(1, [255, 0, 0, 255]);
  await expect(previousPage).toBeDisabled();
  await nextPage.click();
  await expectPdfPage(2, [0, 0, 255, 255]);
  await expect(nextPage).toBeDisabled();
  await previousPage.click();
  await expectPdfPage(1, [255, 0, 0, 255]);
  await expect(preview.locator("[data-chat-attachment-preview-title]")).toHaveText(attachmentName);

  await preview.getByRole("button", { name: "Next attachment" }).click();
  await expect(preview.locator("[data-chat-attachment-preview-title]")).toHaveText(nextAttachmentName);
  await expect(preview.getByRole("img", { name: nextAttachmentName })).toBeVisible();
  await preview.getByRole("button", { name: "Previous attachment" }).click();
  await expect(preview.locator("[data-chat-attachment-preview-title]")).toHaveText(attachmentName);
  await expectPdfPage(1, [255, 0, 0, 255]);
  await page.keyboard.press("ArrowRight");
  await expect(preview.locator("[data-chat-attachment-preview-count]")).toHaveText("2 of 2");

  await page.keyboard.press("Escape");
  await expect(preview).toHaveCount(0);
  await expect(attachmentButton).toBeFocused();

  await page.locator('summary[aria-label="Open chat menu"]').click();
  await page.locator("[data-dashboard-chat-open-shared]").click();
  const details = page.locator(".dashboard-chat-details-panel");
  const sharedAttachment = details.locator("[data-dashboard-chat-attachment-preview]").filter({ hasText: nextAttachmentName });
  await sharedAttachment.click();
  await expect(preview.locator("[data-chat-attachment-preview-title]")).toHaveText(nextAttachmentName);
  await expect(preview.locator("[data-chat-attachment-preview-count]")).toHaveText(/^[12] of 2$/);
  await preview.getByRole("button", { name: "Next attachment" }).click();
  await expect(preview.locator("[data-chat-attachment-preview-title]")).toHaveText(attachmentName);
  await preview.getByRole("button", { name: "Close attachment preview" }).click();
  await expect(preview).toHaveCount(0);
  await expect(sharedAttachment).toBeFocused();
});

test("Schedule edits persist after refresh", async ({ page }) => {
  const title = `QA Schedule ${Date.now()}`;
  await bootApp(page);
  await openWorkspace(page, "schedule");

  const targetDay = page.locator(".schedule-planner-day:not(.has-events)").first();
  const targetDate = await targetDay.getAttribute("data-schedule-date");
  expect(targetDate).toBeTruthy();
  await targetDay.dblclick();
  const addInput = page.locator(`[data-schedule-planner-add-date="${targetDate}"] [name="plannerTitle"]`);
  await expect(addInput).toBeFocused();
  await addInput.fill(title);
  await addInput.press("Enter");
  await expect(page.locator(`.schedule-planner-day[data-schedule-date="${targetDate}"]`)).toContainText(title);
  await expectStorageContains(page, scheduleKey, title);

  await page.reload({ waitUntil: "domcontentloaded" });
  await waitForPlatformShell(page);
  await openWorkspace(page, "schedule");
  await expectStorageContains(page, scheduleKey, title);
  await expect(page.locator(`.schedule-planner-day[data-schedule-date="${targetDate}"]`)).toContainText(title);
});

test("Schedule Today anchors Planner to the real current date", async ({ page }) => {
  await page.addInitScript(({ key }) => {
    const realDate = Date;
    const fixedNow = new realDate("2026-05-09T12:00:00-04:00").getTime();
    class FixedDate extends realDate {
      constructor(...args) {
        super(...(args.length ? args : [fixedNow]));
      }
      static now() {
        return fixedNow;
      }
    }
    FixedDate.UTC = realDate.UTC;
    FixedDate.parse = realDate.parse;
    FixedDate.prototype = realDate.prototype;
    window.Date = FixedDate;
    window.localStorage.setItem(
      key,
      JSON.stringify({
        selectedYear: 2026,
        selectedMonthIndex: 0,
        selectedDate: "2026-01-15",
        viewMode: "overview",
        overviewSpan: 6,
        importVersion: "ncc-2026-numbers-v1",
        events: [],
      })
    );
  }, { key: scheduleKey });

  await bootApp(page);
  await openWorkspace(page, "schedule");
  await page.locator("#scheduleTodayButton").click();

  await expect(page.locator("#scheduleOverviewViewButton")).toHaveCount(0);
  await expect(page.locator("#schedulePlannerViewButton")).toHaveCount(0);
  await expect(page.locator("#schedulePlannerGrid")).toBeVisible();
  await expect(page.locator(".schedule-planner-month h3").first()).toHaveText("May");
  await expect(page.locator('.schedule-planner-day.is-selected[data-schedule-date="2026-05-09"]')).toBeVisible();
  await expect
    .poll(() =>
      page.evaluate((key) => {
        const state = JSON.parse(window.localStorage.getItem(key) || "{}");
        return {
          selectedDate: state.selectedDate,
          selectedMonthIndex: state.selectedMonthIndex,
        };
      }, scheduleKey)
    )
    .toEqual({
      selectedDate: "2026-05-09",
      selectedMonthIndex: 4,
    });
});

test("Home keeps the day timeline below the calendar and opens the correct match selections", async ({ page }) => {
  const lineupSlotIds = ["gk", "lb", "lcb", "rcb", "rb", "lcm", "cm", "rcm", "lw", "st", "rw"];
  const lineupPlayers = lineupSlotIds.map((slotId, index) => ({
    id: `home-lineup-${index + 1}`,
    name:
      index === 0
        ? "Avery Stone"
        : index === 1
          ? "Blake River"
          : index === 2
            ? "Casey Vale"
            : index === 3
              ? "Drew Lane"
              : `${slotId.toUpperCase()} Player`,
    number: String(index + 1),
    primaryRole: index === 0 ? "Goalkeeper" : "",
    birthDate:
      index === 0
        ? "2001-05-12"
        : index === 1
          ? "2000-05-14"
          : index === 2
            ? "2003-05-18"
            : index === 3
              ? "1999-06-02"
              : "",
  }));
  const lineupAssignments = Object.fromEntries(
    lineupSlotIds.map((slotId, index) => [slotId, lineupPlayers[index].id])
  );
  await page.addInitScript(({ key, profilesKey, presentationStorageKey, players, assignments }) => {
    const realDate = Date;
    const fixedNow = new realDate("2026-05-09T12:00:00-04:00").getTime();
    class FixedDate extends realDate {
      constructor(...args) {
        super(...(args.length ? args : [fixedNow]));
      }
      static now() {
        return fixedNow;
      }
    }
    FixedDate.UTC = realDate.UTC;
    FixedDate.parse = realDate.parse;
    FixedDate.prototype = realDate.prototype;
    window.Date = FixedDate;
    window.localStorage.setItem(
      key,
      JSON.stringify({
        selectedYear: 2026,
        selectedMonthIndex: 4,
        selectedDate: "2026-05-09",
        viewMode: "overview",
        overviewSpan: 6,
        importVersion: "ncc-2026-numbers-v1",
        events: [
          { id: "home-schedule-past-match", date: "2026-05-02", time: "18:00", type: "match", title: "NCC - Orlando" },
          { id: "home-schedule-match", date: "2026-05-16", time: "19:00", type: "match", title: "NCC - Boston" },
        ],
      })
    );
    window.localStorage.setItem(
      profilesKey,
      JSON.stringify({
        rosterVersion: "qa-home-lineup-v1",
        schemaVersion: 3,
        selectedPlayerId: players[0].id,
        players,
        removedPlayerIds: [],
      })
    );
    window.localStorage.setItem(
      presentationStorageKey,
      JSON.stringify({
        decks: {
          "2026-05-01": {
            updatedAt: "2026-05-01T15:00:00.000Z",
            infoSlides: [
              { layout: "starting-xi", formation: "4-3-3", lineup: assignments },
            ],
          },
          "2026-05-02": {
            updatedAt: "2026-05-02T08:00:00.000Z",
            infoSlides: [
              { layout: "match-squad", matchSquadPlayerIds: players.map((player) => player.id) },
            ],
          },
          "2026-05-15": {
            updatedAt: "2026-05-15T15:00:00.000Z",
            infoSlides: [
              { layout: "starting-xi", formation: "4-3-3", lineup: assignments },
            ],
          },
          "2026-05-16": {
            updatedAt: "2026-05-16T08:00:00.000Z",
            infoSlides: [
              { layout: "match-squad", matchSquadPlayerIds: players.map((player) => player.id) },
            ],
          },
        },
      })
    );
  }, {
    key: scheduleKey,
    profilesKey: playerProfilesKey,
    presentationStorageKey: presentationKey,
    players: lineupPlayers,
    assignments: lineupAssignments,
  });

  await bootApp(page);
  await openWorkspace(page, "home");

  const presentationBand = page.locator(".dashboard-presentation-band");
  await expect(presentationBand.locator(".dashboard-presentation-card")).toHaveCount(2);
  await expect(presentationBand.locator("#dashboardSchedulePreview")).toBeVisible();
  await expect(presentationBand.locator(".dashboard-birthday-card, .home-birthday-row")).toHaveCount(0);
  const birthdayCalendar = presentationBand.getByRole("button", { name: "Upcoming birthdays" });
  await expect(birthdayCalendar).toHaveCount(0);
  const birthdayModal = page.locator("[data-dashboard-birthday-modal]");
  const coachDay = presentationBand.locator(".home-coach-day");
  const column = coachDay.locator(".home-coach-column");
  const calendarStack = coachDay.locator(".dashboard-calendar-stack");
  const timeline = calendarStack.locator(".home-timeline");
  await expect(column.locator(".home-feature .home-banner")).toBeVisible();
  await expect(timeline).toBeVisible();
  await expect(timeline).toContainText(/Day schedule/i);
  const calendar = calendarStack.locator("#dashboardSchedulePreview");
  const [columnBox, calendarBox, timelineBox, teamBox, staffBox, lineupBox, clubBox] = await Promise.all([
    column, calendar, timeline, column.locator(".dashboard-presentation-card.is-team"),
    column.locator(".dashboard-presentation-card.is-technical"), column.locator(".dashboard-upcoming-lineup-card"),
    column.locator(".home-club-tools"),
  ].map((element) => element.boundingBox()));
  expect(columnBox.width).toBeGreaterThan(calendarBox.width);
  expect(calendarBox.width).toBeGreaterThan(320);
  expect(calendarBox.x).toBeGreaterThanOrEqual(columnBox.x + columnBox.width - 1);
  expect(Math.abs(calendarBox.y - columnBox.y)).toBeLessThanOrEqual(3);
  expect(Math.abs(calendarBox.x - timelineBox.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(calendarBox.width - timelineBox.width)).toBeLessThanOrEqual(1);
  expect(timelineBox.y).toBeGreaterThanOrEqual(calendarBox.y + calendarBox.height - 1);
  expect(Math.abs(teamBox.y - staffBox.y)).toBeLessThanOrEqual(1);
  expect(Math.abs(teamBox.width - staffBox.width)).toBeLessThanOrEqual(1);
  expect(staffBox.x).toBeGreaterThanOrEqual(teamBox.x + teamBox.width - 1);
  const activityBox = await column.locator(".home-feature").boundingBox();
  expect(Math.abs(lineupBox.y - activityBox.y)).toBeLessThanOrEqual(1);
  expect(Math.abs(lineupBox.width - activityBox.width)).toBeLessThanOrEqual(1);
  expect(lineupBox.x).toBeGreaterThan(activityBox.x + activityBox.width);
  expect(calendarBox.x).toBeGreaterThan(lineupBox.x + lineupBox.width);
  expect(Math.abs(clubBox.x - activityBox.x)).toBeLessThanOrEqual(1);
  expect(clubBox.y).toBeGreaterThan(activityBox.y + activityBox.height);
  expect(Math.abs(clubBox.width - activityBox.width)).toBeLessThanOrEqual(1);
  expect(clubBox.x + clubBox.width).toBeLessThan(lineupBox.x);
  expect(Math.abs(lineupBox.x + lineupBox.width - columnBox.x - columnBox.width)).toBeLessThanOrEqual(1);
  const stableHomeCardLocator = column.locator(".dashboard-presentation-card, .dashboard-upcoming-lineup-card");
  const stableHomeCardHeightsBefore = await stableHomeCardLocator.evaluateAll((cards) =>
    cards.map((card) => card.getBoundingClientRect().height)
  );
  expect(stableHomeCardHeightsBefore).toHaveLength(3);
  const meetingButtons = column.locator(".dashboard-presentation-card [data-dashboard-open-presentation]");
  await expect(meetingButtons).toHaveCount(2);
  for (const button of await meetingButtons.all()) {
    await expect(button.locator("svg").first()).toBeVisible();
    const bounds = await button.evaluate((node) => {
      const card = node.closest(".dashboard-presentation-card").getBoundingClientRect();
      const rect = node.getBoundingClientRect();
      return {
        fits: rect.left >= card.left - 1 && rect.right <= card.right + 1 && node.scrollWidth <= node.clientWidth + 1,
        width: rect.width, height: rect.height,
      };
    });
    expect(bounds.fits).toBe(true);
    expect(bounds.width).toBeGreaterThan(48);
    expect(bounds.height).toBeGreaterThanOrEqual(40);
  }
  const lineupPanel = presentationBand.locator(".dashboard-upcoming-lineup-card");
  await expect(lineupPanel.locator(".dashboard-match-team strong")).toHaveText(["NCC", "Boston"]);
  await expect(lineupPanel.locator(".dashboard-match-time")).toContainText("Sat 16 May 2026");
  await expect(lineupPanel.locator(".dashboard-match-time strong")).toHaveText("19:00");
  await expect(lineupPanel).toContainText("11 selected");
  await expect(lineupPanel).toContainText("11/11");
  await expect(lineupPanel).toContainText("4-3-3");
  await expect(lineupPanel.locator(".dashboard-lineup-pitch, .dashboard-lineup-slot")).toHaveCount(0);
  await expect(lineupPanel).not.toContainText("Avery Stone");
  await expect(lineupPanel.getByRole("heading", { name: /NCC - Boston.*Sat 16 May 2026.*19:00/ })).toHaveCount(1);
  await expect(lineupPanel.locator(".dashboard-match-selection-actions")).not.toContainText(/\bMD\b|15 May|16 May|2026-/i);
  await expect(lineupPanel.locator(".dashboard-match-selection-actions [data-dashboard-open-match-selection]")).toHaveCount(2);
  await expect(
    lineupPanel.locator('.dashboard-match-selection-actions [data-match-selection-target="match-squad"]')
  ).toHaveAttribute("data-match-selection-date", "2026-05-16");
  await expect(
    lineupPanel.locator('.dashboard-match-selection-actions [data-match-selection-target="starting-xi"]')
  ).toHaveAttribute("data-match-selection-date", "2026-05-15");
  const calendarDaySize = await calendar.locator(".dashboard-schedule-day").first().boundingBox();
  expect(calendarDaySize.width).toBeGreaterThanOrEqual(24);
  expect(calendarDaySize.height).toBeGreaterThanOrEqual(24);

  await expect(calendar.locator("[data-dashboard-schedule-prev]")).toBeVisible();
  await expect(calendar.locator("[data-dashboard-schedule-today]")).toBeVisible();
  await expect(calendar.locator("[data-dashboard-schedule-next]")).toBeVisible();

  await calendar.locator("[data-dashboard-schedule-next]").click();
  await expect(calendar.locator("h2")).toHaveText("June 2026");
  await calendar.locator("[data-dashboard-schedule-prev]").click();
  await expect(calendar.locator("h2")).toHaveText("May 2026");
  await calendar.locator("[data-dashboard-schedule-next]").click();
  await calendar.locator("[data-dashboard-schedule-today]").click();
  await expect(calendar.locator("h2")).toHaveText("May 2026");
  await expect(calendar.locator('[data-dashboard-select-schedule-date="2026-05-09"]')).toHaveAttribute("aria-pressed", "true");
  const calendarHeight = await calendar.evaluate((element) => element.getBoundingClientRect().height);
  const stableHomeCardHeightsAfter = await stableHomeCardLocator.evaluateAll((cards) =>
    cards.map((card) => card.getBoundingClientRect().height)
  );
  expect(Math.abs(calendarHeight - calendarBox.height)).toBeLessThanOrEqual(1.5);
  stableHomeCardHeightsAfter.forEach((height, index) => {
    expect(Math.abs(height - stableHomeCardHeightsBefore[index])).toBeLessThanOrEqual(1.5);
  });
  const birthday = timeline.locator(".home-day-list > .home-birthday-row:first-child");
  await calendar.locator('[data-dashboard-select-schedule-date="2026-05-12"]').click();
  await expect(birthday).toContainText("Avery Stone");
  await expect(birthday).toContainText("Turns 25");
  await birthdayCalendar.click();
  await expect(birthdayModal).toBeVisible();
  await expect(birthdayModal).toContainText("Avery Stone");
  await expect(birthdayModal).toContainText("Blake River");
  await expect(birthdayModal).toContainText("Casey Vale");
  await expect(birthdayModal).toContainText("Drew Lane");
  await page.keyboard.press("Escape");
  await expect(birthdayModal).toHaveCount(0);
  await birthday.click();
  await expect(birthdayModal).toContainText("Tue 12 May 2026");
  await expect(birthdayModal).not.toContainText(/Today|Blake River/);
  await page.keyboard.press("Escape");
  await expect(birthday).toBeFocused();
  await calendar.locator('[data-dashboard-select-schedule-date="2026-05-14"]').click();
  await expect(birthday).toContainText("Blake River");
  await expect(birthday).toContainText("Turns 26");
  await expect(birthdayCalendar).toBeVisible();
  const matchDay = calendar.locator('[data-dashboard-select-schedule-date="2026-05-16"]');
  await matchDay.click();
  await expect(page.locator('[data-workspace-view="home"].is-active')).toBeVisible();
  await expect(matchDay).toHaveAttribute("aria-pressed", "true");
  await expect(matchDay).toHaveAccessibleName(/NCC - Boston/);
  await expect(calendar.locator(".dashboard-schedule-day-panel")).toHaveCount(0);
  // The local fixture has a platform match but no authenticated team calendar.
  await expect(timeline).toContainText("Team agenda unavailable.");
  await expect(timeline.locator(".home-row")).toHaveCount(0);
  await expect(column.locator(".home-banner h2")).toHaveText("NCC - Boston");
  await expect(birthday).toHaveCount(0);
  await expect(birthdayCalendar).toHaveCount(0);
  await expect(matchDay).toHaveAttribute("aria-pressed", "true");
  await matchDay.press("Escape");
  await expect(matchDay).toHaveAttribute("aria-pressed", "false");
  await expect(matchDay).toBeFocused();
  await expect(timeline.locator(".home-row")).toHaveCount(0);

  await lineupPanel.getByRole("button", { name: "Go to match day" }).click();
  await expect(matchDay).toHaveAttribute("aria-pressed", "true");
  await expect(timeline).not.toContainText("NCC - Boston");
  await expect(column.locator(".home-banner h2")).toHaveText("NCC - Boston");
  await lineupPanel.getByRole("button", { name: "View match day schedule" }).click();
  await expect(page.locator('[data-workspace-view="schedule"].is-active')).toBeVisible();
  await expect(page.locator("#scheduleOverviewViewButton")).toHaveCount(0);
  await expect(page.locator("#schedulePlannerViewButton")).toHaveCount(0);
  await expect(page.locator("#schedulePlannerGrid")).toBeVisible();
  await expect(page.locator('.schedule-planner-day.is-selected[data-schedule-date="2026-05-16"]')).toBeVisible();

  await openWorkspace(page, "home");
  const homeLineupPanel = page.locator(".dashboard-upcoming-lineup-card");
  await homeLineupPanel.locator(".dashboard-match-history summary").click();
  const pastMatch = homeLineupPanel.locator(".dashboard-match-history-item", { hasText: "NCC - Orlando" });
  await expect(pastMatch).toBeVisible();
  const historyActions = pastMatch.locator(".dashboard-match-history-actions > .dashboard-match-selection-row");
  await expect(historyActions).toHaveCount(2);
  const measureHistoryLayout = () => pastMatch.evaluate((item) => {
    const header = item.querySelector("header")?.getBoundingClientRect();
    const actionElements = Array.from(item.querySelectorAll(".dashboard-match-history-actions > .dashboard-match-selection-row"));
    const actions = actionElements.map((action) => action.getBoundingClientRect());
    return {
      headerBottom: header?.bottom || 0,
      firstTop: actions[0]?.top || 0,
      secondTop: actions[1]?.top || 0,
      firstRight: actions[0]?.right || 0,
      secondLeft: actions[1]?.left || 0,
      actionWidths: actions.map((action) => action.width),
      labelsFit: actionElements.every((action) => {
        const label = action.querySelector(".dashboard-match-selection-copy strong");
        return !label || label.scrollWidth <= label.clientWidth;
      }),
    };
  });
  const historyLayout = await measureHistoryLayout();
  expect(historyLayout.firstTop).toBeGreaterThanOrEqual(historyLayout.headerBottom - 1);
  expect(Math.abs(historyLayout.firstTop - historyLayout.secondTop)).toBeLessThanOrEqual(1);
  expect(Math.abs(historyLayout.firstRight - historyLayout.secondLeft)).toBeLessThanOrEqual(1);
  expect(historyLayout.labelsFit).toBe(true);
  await page.setViewportSize({ width: 390, height: 844 });
  const mobileHistoryLayout = await measureHistoryLayout();
  const mobileMatchFits = await homeLineupPanel.evaluate((panel) => {
    const bounds = panel.getBoundingClientRect();
    return bounds.left >= 0 && bounds.right <= innerWidth && panel.scrollWidth <= panel.clientWidth + 1;
  });
  expect(Math.abs(mobileHistoryLayout.firstTop - mobileHistoryLayout.secondTop)).toBeLessThanOrEqual(1);
  expect(Math.abs(mobileHistoryLayout.firstRight - mobileHistoryLayout.secondLeft)).toBeLessThanOrEqual(1);
  expect(Math.min(...mobileHistoryLayout.actionWidths)).toBeGreaterThan(120);
  expect(mobileHistoryLayout.labelsFit).toBe(true);
  expect(mobileMatchFits).toBe(true);
  await page.setViewportSize({ width: 1280, height: 720 });
  await pastMatch.locator('[data-match-selection-target="starting-xi"]').click();
  const presentation = page.locator("#presentationModeRoot");
  await expect(presentation).toBeVisible();
  await expect(presentation.locator(".presentation-lineup-layout")).toBeVisible();
  await expect(presentation).toContainText("Starting XI vs NCC - Orlando");
  await presentation.getByRole("button", { name: "Close presentation" }).click();
  if (await pastMatch.isVisible()) await homeLineupPanel.locator(".dashboard-match-history summary").click();

  await homeLineupPanel
    .locator('.dashboard-match-selection-actions [data-match-selection-target="starting-xi"]')
    .click();
  await expect(presentation).toBeVisible();
  await expect(presentation.locator(".presentation-lineup-layout")).toBeVisible();
  await expect(presentation).toContainText("Starting XI vs NCC - Boston");
  await expect(presentation.locator("[data-presentation-date-input]")).toHaveValue("2026-05-15");
});

test("Home highlights a birthday today and Team Meeting opens the generated birthday slide", async ({ page }) => {
  await page.addInitScript(({ profilesKey }) => {
    const realDate = Date;
    const fixedNow = new realDate("2026-09-12T12:00:00-04:00").getTime();
    class FixedDate extends realDate {
      constructor(...args) {
        super(...(args.length ? args : [fixedNow]));
      }
      static now() {
        return fixedNow;
      }
    }
    FixedDate.UTC = realDate.UTC;
    FixedDate.parse = realDate.parse;
    FixedDate.prototype = realDate.prototype;
    window.Date = FixedDate;
    window.localStorage.setItem(
      profilesKey,
      JSON.stringify({
        rosterVersion: "qa-home-birthday-v1",
        schemaVersion: 3,
        selectedPlayerId: "birthday-player-1",
        players: [
          {
            id: "birthday-player-1",
            name: "Evelyn Ijeh",
            birthDate: "2001-09-12",
            countsInSquad: true,
            rosterType: "squad",
            rosterOrder: 1,
          },
        ],
        removedPlayerIds: [],
      })
    );
  }, { profilesKey: playerProfilesKey });

  await bootApp(page);
  await openWorkspace(page, "home");

  const birthdayCard = page.locator(".home-day-list > .home-birthday-row:first-child");
  await expect(page.locator(".home-timeline-head .home-birthday-calendar")).toBeVisible();
  await expect(birthdayCard).toContainText("Evelyn Ijeh");
  await expect(birthdayCard).toContainText("Turns 25");
  await expect(birthdayCard.locator(".dashboard-birthday-avatar")).toHaveText("EI");
  await birthdayCard.click();
  const birthdayDialog = page.locator("[data-dashboard-birthday-modal]");
  await expect(birthdayDialog).toBeVisible();
  const today = birthdayDialog.locator(".dashboard-birthday-modal-item", { hasText: "Evelyn Ijeh" });
  await expect(today).toContainText("Sep 12");
  await expect(today).toContainText("Today");
  await expect(today).toContainText("25 years");
  await birthdayDialog.getByRole("button", { name: "Close birthdays" }).click();
  await expect(birthdayDialog).toBeHidden();

  await page
    .locator('.dashboard-presentation-card[data-dashboard-presentation-type="team"] [data-dashboard-open-presentation]')
    .click();
  const presentation = page.locator("#presentationModeRoot");
  await expect(presentation).toBeVisible();
  await expect(presentation.locator('[data-presentation-goto="1"]')).toContainText("Birthday");
  await expect(presentation.locator('[data-presentation-goto="1"]')).toHaveAttribute("draggable", "false");
  await presentation.locator('[data-presentation-goto="1"]').click();
  const birthdaySlide = presentation.locator(".presentation-info-sheet.is-system-birthday");
  await expect(birthdaySlide).toBeVisible();
  await expect(birthdaySlide).toContainText("Happy Birthday, Evelyn Ijeh!");
  await expect(birthdaySlide).toContainText("Evelyn Ijeh turns 25 today.");
  await expect(birthdaySlide.locator('[contenteditable="true"]')).toHaveCount(0);
  await expect(presentation.locator("[data-presentation-send-slide-menu]")).toHaveCount(0);
  await expect(presentation.locator(".presentation-slide-fixed-note")).toHaveText("This slide is read-only.");
  await expect(presentation.locator("[data-presentation-delete-slide]")).toHaveCount(0);
  await expect(presentation).not.toContainText("Generated from player profiles");
  await birthdaySlide.click({ button: "right" });
  await expect(presentation.locator("[data-presentation-context-menu]")).toHaveCount(0);
  await presentation.getByRole("button", { name: "Close presentation" }).click();

  await page.setViewportSize({ width: 390, height: 844 });
  await birthdayCard.click();
  await expect(today).toBeVisible();
  const mobileBounds = await today.evaluate((element) => {
    const row = element.getBoundingClientRect();
    const age = element.querySelector(".dashboard-birthday-modal-age").getBoundingClientRect();
    return { left: row.left, right: row.right, ageLeft: age.left, ageRight: age.right };
  });
  expect(mobileBounds.ageLeft).toBeGreaterThan(mobileBounds.left);
  expect(mobileBounds.ageRight).toBeLessThanOrEqual(mobileBounds.right + 1);
  expect(mobileBounds.right).toBeLessThanOrEqual(390);
  await page.keyboard.press("Escape");
  await expect(birthdayDialog).toBeHidden();

  await page.setViewportSize({ width: 1280, height: 720 });
  await page
    .locator('.dashboard-presentation-card[data-dashboard-presentation-type="technical"] [data-dashboard-open-presentation]')
    .click();
  await expect(presentation).toBeVisible();
  await expect(presentation.locator(".presentation-info-sheet.is-system-birthday")).toHaveCount(0);
  await expect(presentation.locator(".presentation-slide-tabs")).not.toContainText("Birthday");
});

test("Schedule Planner copies and pastes selected days with command shortcuts", async ({ page }) => {
  await page.addInitScript(({ key }) => {
    window.localStorage.setItem(
      key,
      JSON.stringify({
        selectedYear: 2026,
        selectedMonthIndex: 4,
        selectedDate: "2026-05-09",
        viewMode: "overview",
        overviewSpan: 3,
        importVersion: "ncc-2026-numbers-v1",
        events: [
          {
            id: "copy-source-training",
            date: "2026-05-09",
            time: "10:00",
            type: "training",
            title: "Copied Training",
            note: "Overview copy source",
          },
          {
            id: "copy-source-meeting",
            date: "2026-05-09",
            time: "13:00",
            type: "meeting",
            title: "Copied Meeting",
            note: "Second source plan",
          },
          {
            id: "paste-target-existing",
            date: "2026-05-12",
            time: "09:00",
            type: "off",
            title: "Existing Target",
            note: "Should be replaced",
          },
        ],
      })
    );
  }, { key: scheduleKey });

  await bootApp(page);
  await openWorkspace(page, "schedule");
  await expect(page.locator("#schedulePlannerGrid")).toBeVisible();
  await page.locator('.schedule-planner-date[data-schedule-date="2026-05-09"]').click();
  await expect(page.locator('.schedule-planner-day[data-schedule-date="2026-05-09"]')).toContainText("Copied Training");

  await page.evaluate(() => {
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "c", metaKey: true, bubbles: true, cancelable: true }));
  });
  await page.locator('.schedule-planner-date[data-schedule-date="2026-05-12"]').click();
  await expect(page.locator('.schedule-planner-day.is-selected[data-schedule-date="2026-05-12"]')).toBeVisible();

  await page.evaluate(() => {
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "v", metaKey: true, bubbles: true, cancelable: true }));
  });

  const targetDay = page.locator('.schedule-planner-day[data-schedule-date="2026-05-12"]');
  await expect(targetDay).toContainText("Existing Target");
  await confirmPlatformDialog(page);
  await expect(targetDay).toContainText("Copied Training");
  await expect(targetDay).toContainText("Copied Meeting");
  await expect(targetDay).not.toContainText("Existing Target");
  await expect
    .poll(() =>
      page.evaluate((key) => {
        const state = JSON.parse(window.localStorage.getItem(key) || "{}");
        return state.events
          .filter((event) => event.date === "2026-05-12")
          .map((event) => event.title)
          .sort();
      }, scheduleKey)
    )
    .toEqual(["Copied Meeting", "Copied Training"]);
});

test("Schedule Planner supports modifier multi-select and confirms every delete", async ({ page }) => {
  await page.addInitScript(({ key }) => {
    window.localStorage.setItem(
      key,
      JSON.stringify({
        selectedYear: 2026,
        selectedMonthIndex: 4,
        selectedDate: "2026-05-09",
        viewMode: "planner",
        overviewSpan: 3,
        importVersion: "ncc-2026-numbers-v1",
        dayNotes: { "2026-05-11": "Keep this note until deletion is confirmed" },
        events: [
          { id: "multi-first", date: "2026-05-09", time: "10:00", type: "training", title: "First plan" },
          { id: "multi-second", date: "2026-05-10", time: "13:00", type: "meeting", title: "Second plan" },
          { id: "multi-third", date: "2026-05-11", time: "15:00", type: "travel", title: "Third plan" },
        ],
      })
    );
  }, { key: scheduleKey });

  await bootApp(page);
  await openWorkspace(page, "schedule");

  const first = page.locator('[data-planner-event-id="multi-first"]');
  const second = page.locator('[data-planner-event-id="multi-second"]');
  const third = page.locator('[data-planner-event-id="multi-third"]');

  await first.click();
  await second.click({ modifiers: ["Meta"] });
  await expect(first).toHaveAttribute("aria-pressed", "true");
  await expect(second).toHaveAttribute("aria-pressed", "true");

  await third.evaluate((element) => {
    element.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, ctrlKey: true }));
  });
  await expect(page.locator(".schedule-planner-event-chip.is-selected")).toHaveCount(3);

  await second.click();
  await expect(page.locator(".schedule-planner-event-chip.is-selected")).toHaveCount(1);
  await expect(second).toHaveAttribute("aria-pressed", "true");

  await first.click();
  await second.click({ modifiers: ["Meta"] });
  await expect(page.locator(".schedule-planner-event-chip.is-selected")).toHaveCount(2);
  await page.evaluate(() => {
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "c", metaKey: true, bubbles: true, cancelable: true }));
  });
  await expect(page.locator("[data-schedule-feedback-portal]")).toContainText("Copied 2 plans");

  await page.keyboard.press("Delete");
  const deleteDialog = page.locator(".platform-confirm-dialog");
  await expect(deleteDialog.locator("h2")).toHaveText("Delete 2 plans?");
  await deleteDialog.locator("[data-platform-confirm-cancel]").last().click();
  await expect(deleteDialog).toHaveCount(0);
  await expect(first).toBeVisible();
  await expect(second).toBeVisible();
  await expect
    .poll(() =>
      page.evaluate((key) => JSON.parse(window.localStorage.getItem(key) || "{}").events?.map((event) => event.id), scheduleKey)
    )
    .toEqual(["multi-first", "multi-second", "multi-third"]);

  await page.keyboard.press("Delete");
  await confirmPlatformDialog(page, "Delete 2 plans?");
  await expect(first).toHaveCount(0);
  await expect(second).toHaveCount(0);
  await expect(third).toBeVisible();
  await expect
    .poll(() =>
      page.evaluate((key) => JSON.parse(window.localStorage.getItem(key) || "{}").events?.map((event) => event.id), scheduleKey)
    )
    .toEqual(["multi-third"]);

  const noteDay = page.locator('.schedule-planner-date[data-schedule-date="2026-05-11"]');
  await noteDay.click({ button: "right" });
  await page.locator('.schedule-planner-context-menu [data-open-schedule-day-note="2026-05-11"]').click();
  await page.locator('[data-clear-schedule-day-note="2026-05-11"]').click();
  await expect(page.locator(".platform-confirm-dialog h2")).toHaveText("Clear note?");
  await page.locator(".platform-confirm-dialog [data-platform-confirm-cancel]").last().click();
  await expect(page.locator('[data-schedule-day-note="2026-05-11"]')).toHaveValue(
    "Keep this note until deletion is confirmed"
  );

  await page.locator('[data-clear-schedule-day-note="2026-05-11"]').click();
  await confirmPlatformDialog(page, "Clear note?");
  await expect(page.locator('[data-schedule-planner-note-dialog="2026-05-11"]')).toHaveCount(0);
  await expect
    .poll(() =>
      page.evaluate((key) => JSON.parse(window.localStorage.getItem(key) || "{}").dayNotes?.["2026-05-11"], scheduleKey)
    )
    .toBeUndefined();
});

test("Schedule note resize preserves a draft and an in-progress clear confirmation click", async ({ page }) => {
  const date = "2026-05-11";
  const saved = "Keep this note until deletion is confirmed";
  await page.addInitScript(({ key, date, saved }) => {
    localStorage.setItem(key, JSON.stringify({
      selectedYear: 2026, selectedMonthIndex: 4, selectedDate: date,
      viewMode: "planner", overviewSpan: 3, importVersion: "ncc-2026-numbers-v1",
      dayNotes: { [date]: saved }, events: [],
    }));
  }, { key: scheduleKey, date, saved });
  await bootApp(page);
  await openWorkspace(page, "schedule");
  await page.locator(`.schedule-planner-date[data-schedule-date="${date}"]`).click({ button: "right" });
  await page.locator(`.schedule-planner-context-menu [data-open-schedule-day-note="${date}"]`).click();
  const note = page.locator(`[data-schedule-day-note="${date}"]`);
  const clear = page.locator(`[data-clear-schedule-day-note="${date}"]`);
  await note.fill("Unsaved note draft");
  await page.clock.install();
  const original = await clear.elementHandle();
  await clear.evaluate((element) => element.addEventListener("pointerdown", () => {
    element.dataset.resizeWhilePressed = "true";
    window.dispatchEvent(new Event("resize"));
  }, { once: true }));
  // Keep Playwright's hit-target checks while the real resize debounce runs during the press.
  await clear.click({ delay: 250 });
  expect(await original.getAttribute("data-resize-while-pressed")).toBe("true");
  await expect(page.locator(".platform-confirm-dialog h2")).toHaveText("Clear note?");
  expect(await original.evaluate((element) => element.isConnected)).toBe(true);
  await page.locator(".platform-confirm-dialog [data-platform-confirm-cancel]").last().click();
  await expect(page.locator(".platform-confirm-dialog")).toHaveCount(0);
  await expect(note).toHaveValue("Unsaved note draft");
  expect(await page.evaluate(({ key, date }) => JSON.parse(localStorage.getItem(key)).dayNotes[date],
    { key: scheduleKey, date })).toBe(saved);

  await note.focus();
  await page.setViewportSize({ width: 800, height: 720 });
  await page.clock.runFor(200);
  await expect(note).toBeFocused();
  await expect(note).toHaveValue("Unsaved note draft");
  expect(await original.evaluate((element) => element.isConnected)).toBe(true);
  await clear.click();
  await confirmPlatformDialog(page, "Clear note?");
  await expect(note).toHaveCount(0);
  await expect(page.locator("#schedulePlannerGrid")).toHaveAttribute("data-months", "2");
  expect(await page.evaluate(({ key, date }) => JSON.parse(localStorage.getItem(key)).dayNotes[date],
    { key: scheduleKey, date })).toBeUndefined();
});

test("Schedule Planner confirms a duplicate merge before edit removes a plan", async ({ page }) => {
  await page.addInitScript(({ key }) => {
    window.localStorage.setItem(
      key,
      JSON.stringify({
        selectedYear: 2026,
        selectedMonthIndex: 4,
        selectedDate: "2026-05-14",
        viewMode: "planner",
        overviewSpan: 3,
        importVersion: "ncc-2026-numbers-v1",
        events: [
          { id: "merge-existing", date: "2026-05-14", time: "10:00", type: "training", title: "Training" },
          { id: "merge-editing", date: "2026-05-14", time: "10:00", type: "meeting", title: "Meeting" },
        ],
      })
    );
  }, { key: scheduleKey });

  await bootApp(page);
  await openWorkspace(page, "schedule");

  await page.locator('[data-planner-event-id="merge-editing"]').dblclick();
  const editor = page.locator('[data-schedule-planner-edit-event="merge-editing"] [name="plannerTitle"]');
  await editor.fill("Training");
  await editor.press("Enter");

  const dialog = page.locator(".platform-confirm-dialog");
  await expect(dialog.locator("h2")).toHaveText("Merge duplicate plans?");
  await dialog.locator("[data-platform-confirm-cancel]").last().click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator('[data-planner-event-id="merge-existing"]')).toBeVisible();
  await expect
    .poll(() =>
      page.evaluate((key) => JSON.parse(window.localStorage.getItem(key) || "{}").events?.map((event) => event.id), scheduleKey)
    )
    .toEqual(["merge-existing", "merge-editing"]);

  await editor.press("Enter");
  await confirmPlatformDialog(page, "Merge duplicate plans?");
  await expect(page.locator('[data-planner-event-id="merge-existing"]')).toBeVisible();
  await expect(page.locator('[data-planner-event-id="merge-editing"]')).toHaveCount(0);
});

test("Schedule Planner migrates legacy state and removes duplicate plans", async ({ page }) => {
  await page.addInitScript(({ scheduleKey, sessionPlannerKey, periodizationKey }) => {
    const realDate = Date;
    const fixedNow = new realDate("2026-05-09T12:00:00-04:00").getTime();
    class FixedDate extends realDate {
      constructor(...args) {
        super(...(args.length ? args : [fixedNow]));
      }
      static now() {
        return fixedNow;
      }
    }
    FixedDate.UTC = realDate.UTC;
    FixedDate.parse = realDate.parse;
    FixedDate.prototype = realDate.prototype;
    window.Date = FixedDate;
    window.localStorage.setItem(
      scheduleKey,
      JSON.stringify({
        selectedYear: 2026,
        selectedMonthIndex: 4,
        selectedDate: "2026-05-09",
        viewMode: "month",
        overviewSpan: 6,
        importVersion: "ncc-2026-numbers-v1",
        events: [
          {
            id: "qa-week-training",
            date: "2026-05-09",
            time: "10:00",
            type: "training",
            title: "Training",
            note: "QA week operations",
          },
          {
            id: "qa-week-training-duplicate",
            date: "2026-05-09",
            time: "10:00",
            type: "training",
            title: "Training",
            note: "Same imported training with a slightly different note",
          },
        ],
      })
    );
    window.localStorage.setItem(
      sessionPlannerKey,
      JSON.stringify({
        selectedDate: "2026-05-09",
        sessions: {
          "2026-05-09": {
            id: "session-2026-05-09",
            date: "2026-05-09",
            title: "Training Session",
            theme: "QA operations",
            selectedBlockId: "warm-up",
            blocks: [
              {
                id: "warm-up",
                label: "Warm Up",
                title: "Activation",
                focus: "Ready the group",
                minutes: 15,
                intensity: 2,
                pitchSize: "20m x 20m",
                diagram: "build-up",
              },
            ],
          },
        },
      })
    );
    window.localStorage.setItem(
      periodizationKey,
      JSON.stringify({
        selectedYear: 2026,
        selectedMonthIndex: 4,
        selectedDate: "2026-05-09",
        importVersion: "ncc-2026-periodization-v1",
        days: {
          "2026-05-09": {
            seasonPhase: "Competition",
            daySchedule: "Training",
            matchDay: "MD-1",
            matchPhases: ["In Possession"],
            subPhases: ["Build-up"],
          },
        },
      })
    );
  }, { scheduleKey, sessionPlannerKey, periodizationKey });

  await bootApp(page);
  await openWorkspace(page, "schedule");

  await expect(page.locator("#scheduleOverviewViewButton")).toHaveCount(0);
  await expect(page.locator("#schedulePlannerViewButton")).toHaveCount(0);
  await expect(page.locator("#schedulePlannerGrid")).toBeVisible();
  const selectedDay = page.locator('.schedule-planner-day.is-selected[data-schedule-date="2026-05-09"]');
  await expect(selectedDay).toBeVisible();
  const trainingChip = selectedDay.locator(".schedule-planner-event-chip");
  await expect(trainingChip).toHaveCount(1);
  await expect(trainingChip).toContainText("Training");
});

test("Schedule migrates legacy Week state while the selected day shows all plans", async ({ page }) => {
  await page.addInitScript(({ scheduleKey, sessionPlannerKey, periodizationKey }) => {
    const realDate = Date;
    const fixedNow = new realDate("2026-05-10T12:00:00-04:00").getTime();
    class FixedDate extends realDate {
      constructor(...args) {
        super(...(args.length ? args : [fixedNow]));
      }
      static now() {
        return fixedNow;
      }
    }
    FixedDate.UTC = realDate.UTC;
    FixedDate.parse = realDate.parse;
    FixedDate.prototype = realDate.prototype;
    window.Date = FixedDate;
    window.localStorage.setItem(
      scheduleKey,
      JSON.stringify({
        selectedYear: 2026,
        selectedMonthIndex: 4,
        selectedDate: "2026-05-10",
        viewMode: "week",
        overviewSpan: 6,
        importVersion: "ncc-2026-numbers-v1",
        events: [
          {
            id: "qa-layer-training",
            date: "2026-05-10",
            time: "10:00",
            type: "training",
            title: "Training",
            note: "Layer QA",
          },
          {
            id: "qa-layer-match",
            date: "2026-05-10",
            time: "10:00",
            type: "match",
            title: "QA Match",
            note: "Same slot",
          },
          {
            id: "qa-layer-off",
            date: "2026-05-10",
            type: "off",
            title: "Off",
            note: "Conflict seed",
          },
        ],
      })
    );
    window.localStorage.setItem(
      sessionPlannerKey,
      JSON.stringify({
        selectedDate: "2026-05-10",
        sessions: {},
      })
    );
    window.localStorage.setItem(
      periodizationKey,
      JSON.stringify({
        selectedYear: 2026,
        selectedMonthIndex: 4,
        selectedDate: "2026-05-10",
        importVersion: "ncc-2026-periodization-v1",
        days: {
          "2026-05-10": {
            daySchedule: "Off",
          },
        },
      })
    );
  }, { scheduleKey, sessionPlannerKey, periodizationKey });

  await bootApp(page);
  await openWorkspace(page, "schedule");

  await expect(page.locator("#scheduleOverviewViewButton")).toHaveCount(0);
  await expect(page.locator("#schedulePlannerViewButton")).toHaveCount(0);
  await expect(page.locator("#schedulePlannerGrid")).toBeVisible();
  await expect(page.locator('[data-schedule-layer]')).toHaveCount(0);
  const selectedDay = page.locator('.schedule-planner-day.is-selected[data-schedule-date="2026-05-10"]');
  await expect(selectedDay).toHaveClass(/is-main-match/);
  await expect(selectedDay).not.toContainText("alert");
  await expect(selectedDay).toContainText("Training");
  await expect(selectedDay).toContainText("QA Match");
  await expect(selectedDay).toContainText("Off");
});

test("Periodization Today opens the real current date", async ({ page }) => {
  await page.addInitScript(({ key }) => {
    const realDate = Date;
    const fixedNow = new realDate("2026-05-09T12:00:00-04:00").getTime();
    class FixedDate extends realDate {
      constructor(...args) {
        super(...(args.length ? args : [fixedNow]));
      }
      static now() {
        return fixedNow;
      }
    }
    FixedDate.UTC = realDate.UTC;
    FixedDate.parse = realDate.parse;
    FixedDate.prototype = realDate.prototype;
    window.Date = FixedDate;
    window.localStorage.setItem(
      key,
      JSON.stringify({
        selectedYear: 2026,
        selectedMonthIndex: 0,
        selectedDate: "2026-01-15",
        importVersion: "ncc-2026-periodization-v1",
        days: {
          "2026-05-04": {
            seasonPhase: "Competition",
            daySchedule: "Recovery",
            matchDay: "MD+1",
            physicalLoad: "Low",
            pitchSize: "SSG",
            matchPhases: ["Defensive Transition"],
            subPhases: ["Immediate reaction after loss"],
          },
          "2026-05-05": {
            seasonPhase: "Competition",
            daySchedule: "Main tactical day",
            matchDay: "MD-4",
            physicalLoad: "Medium-High",
            pitchSize: "Half pitch",
            matchPhases: ["In Possession"],
            subPhases: ["Build-up"],
          },
          "2026-05-06": {
            seasonPhase: "Competition",
            daySchedule: "Load day",
            matchDay: "MD-3",
            physicalLoad: "High",
            pitchSize: "BSG",
            matchPhases: ["Transition"],
            subPhases: ["Counter-press"],
          },
          "2026-05-09": {
            seasonPhase: "Competition",
            daySchedule: "Matchday",
            matchDay: "MD",
            physicalLoad: "Match Load",
            pitchSize: "Full pitch",
            matchPhases: ["Full match"],
            subPhases: ["All game states"],
            sessionNotes: "QA today anchor",
          },
        },
      })
    );
  }, { key: periodizationKey });

  await bootApp(page);
  await openWorkspace(page, "periodization");
  await page.locator("#periodizationTodayButton").click();

  await expect(page.locator("#periodizationHeading")).toHaveText("May 2026");
  const selectedCard = page.locator('[data-periodization-date="2026-05-09"]');
  await expect(selectedCard).toHaveClass(/is-selected/);
  await expect(selectedCard.locator(".periodization-day-md")).toHaveText("MD +1");
  await expect(selectedCard.locator(".periodization-day-md")).toHaveAttribute("title", "Match Day +1");
  await expect(selectedCard.locator(".periodization-day-main")).toHaveText("Matchday");
  const cardContentPositions = await selectedCard.evaluate((element) => ({
    activityY: element.querySelector(".periodization-day-main")?.getBoundingClientRect().y,
    matchDayY: element.querySelector(".periodization-day-md")?.getBoundingClientRect().y,
  }));
  expect(cardContentPositions.activityY ?? Number.POSITIVE_INFINITY).toBeLessThan(
    cardContentPositions.matchDayY ?? 0
  );
  const microcycle = page.locator('[data-periodization-week-start="2026-05-04"]');
  await expect(microcycle.locator(".periodization-microcycle-load-rail")).toBeVisible();
  await expect(microcycle.locator(".periodization-microcycle-load-day")).toHaveCount(7);
  await expect(page.locator("[data-periodization-overlay]")).toHaveCount(0);

  await selectedCard.click();
  await expect(page.locator("[data-periodization-overlay]")).toBeVisible();
  await expect(page.locator("[data-periodization-overlay] h2").first()).toHaveText("Saturday, May 9");
  await expect(page.locator("[data-periodization-overlay] .periodization-view-microcycle")).toBeVisible();
  await expect
    .poll(() =>
      page.evaluate((key) => {
        const state = JSON.parse(window.localStorage.getItem(key) || "{}");
        return {
          selectedDate: state.selectedDate,
          selectedMonthIndex: state.selectedMonthIndex,
          note: state.days?.["2026-05-09"]?.sessionNotes || "",
        };
      }, periodizationKey)
    )
    .toEqual({
      selectedDate: "2026-05-09",
      selectedMonthIndex: 4,
      note: "QA today anchor",
    });
});

test("Periodization Today scrolls to the selected day without opening overlay", async ({ page }) => {
  await page.addInitScript(({ key }) => {
    const realDate = Date;
    const fixedNow = new realDate("2026-05-30T12:00:00-04:00").getTime();
    class FixedDate extends realDate {
      constructor(...args) {
        super(...(args.length ? args : [fixedNow]));
      }
      static now() {
        return fixedNow;
      }
    }
    FixedDate.UTC = realDate.UTC;
    FixedDate.parse = realDate.parse;
    FixedDate.prototype = realDate.prototype;
    window.Date = FixedDate;
    window.localStorage.setItem(
      key,
      JSON.stringify({
        selectedYear: 2026,
        selectedMonthIndex: 0,
        selectedDate: "2026-01-15",
        importVersion: "ncc-2026-periodization-v1",
        days: {},
      })
    );
  }, { key: periodizationKey });

  await bootApp(page);
  await openWorkspace(page, "periodization");
  await page.locator("#periodizationTodayButton").click();

  const selectedCard = page.locator('[data-periodization-date="2026-05-30"]');
  await expect(page.locator("#periodizationHeading")).toHaveText("May 2026");
  await expect(selectedCard).toHaveClass(/is-selected/);
  await expect(page.locator("[data-periodization-overlay]")).toHaveCount(0);
  await expect
    .poll(() =>
      selectedCard.evaluate((element) => {
        const rect = element.getBoundingClientRect();
        return rect.top >= 80 && rect.bottom <= window.innerHeight - 20;
      })
    )
    .toBe(true);
});

test("Periodization derives match day tags from schedule while preserving manual overrides", async ({ page }) => {
  await page.addInitScript(({ scheduleKey, periodizationKey }) => {
    if (window.localStorage.getItem("qa-periodization-auto-matchday-seeded") === "1") {
      return;
    }
    window.localStorage.setItem("qa-periodization-auto-matchday-seeded", "1");
    window.localStorage.setItem(
      scheduleKey,
      JSON.stringify({
        selectedYear: 2026,
        selectedMonthIndex: 4,
        selectedDate: "2026-05-08",
        viewMode: "month",
        overviewSpan: 6,
        visibleEventTypes: ["training", "match", "meeting", "travel", "recovery", "off"],
        importVersion: "ncc-2026-numbers-v1",
        events: [
          { id: "qa-auto-training", date: "2026-05-08", time: "10:00", type: "training", title: "Training", note: "" },
          { id: "qa-auto-match", date: "2026-05-10", time: "19:00", type: "match", title: "QA Match", note: "" },
        ],
      })
    );
    window.localStorage.setItem(
      periodizationKey,
      JSON.stringify({
        selectedYear: 2026,
        selectedMonthIndex: 4,
        selectedDate: "2026-05-08",
        importVersion: "ncc-2026-periodization-v1",
        days: {
          "2026-05-08": {
            daySchedule: "Training",
            sessionType: "Training",
          },
          "2026-05-07": {
            daySchedule: "Training",
            matchDay: "Match Day +3",
            fieldUpdatedAt: {
              matchDay: "2026-05-01T12:00:00.000Z",
            },
          },
          "2026-05-11": {
            daySchedule: "Off",
            sessionType: "Off",
            physicalLoad: "Off",
          },
          "2026-05-12": {
            daySchedule: "Off",
            sessionType: "Off",
            physicalLoad: "Off",
            matchDay: "Match Day +2",
            fieldUpdatedAt: {
              matchDay: "2026-05-01T12:00:00.000Z",
            },
          },
        },
      })
    );
  }, { scheduleKey, periodizationKey });

  await bootApp(page);
  await openWorkspace(page, "periodization");

  await expect(page.locator('[data-periodization-date="2026-05-08"] .periodization-day-md')).toHaveText("MD -2");
  await expect(page.locator('[data-periodization-date="2026-05-07"] .periodization-day-md')).toHaveText("MD +3");
  await expect(page.locator('[data-periodization-date="2026-05-11"] .periodization-day-md')).toHaveCount(0);
  await expect(page.locator('[data-periodization-date="2026-05-12"] .periodization-day-md')).toHaveText("MD +2");

  await page.locator('[data-periodization-date="2026-05-08"]').click();
  await expect(page.locator("[data-periodization-overlay]")).toBeVisible();
  await page.locator("[data-periodization-edit-selected]").click();
  const matchDayField = page.locator('input[data-periodization-field="matchDay"]').first();
  await expect(matchDayField).toHaveValue("Match Day -2");
  await matchDayField.fill("Match Day +1");
  await matchDayField.blur();
  await expect
    .poll(() =>
      page.evaluate((key) => {
        const day = JSON.parse(window.localStorage.getItem(key) || "{}").days?.["2026-05-08"] || {};
        return {
          matchDay: day.matchDay || "",
          hasManualTimestamp: Boolean(day.fieldUpdatedAt?.matchDay),
        };
      }, periodizationKey)
    )
    .toEqual({ matchDay: "Match Day +1", hasManualTimestamp: true });

  await page.reload({ waitUntil: "domcontentloaded" });
  await waitForPlatformShell(page);
  await openWorkspace(page, "periodization");
  await expect(page.locator('[data-periodization-date="2026-05-08"] .periodization-day-md')).toHaveText("MD +1");
});

test("Periodization day notes persist after refresh", async ({ page }) => {
  const note = `QA Periodization ${Date.now()}`;
  await bootApp(page);
  await openWorkspace(page, "periodization");

  await page.locator("#periodizationTodayButton").click();
  await expect(page.locator("[data-periodization-overlay]")).toHaveCount(0);
  await page.locator(".periodization-day-card[data-periodization-date]").first().click();
  await expect(page.locator("[data-periodization-overlay]")).toBeVisible();
  await page.locator("[data-periodization-edit-selected]").click();
  await page.locator('[data-edit-section="blocks"] summary').click();
  const notesField = page.locator('textarea[data-periodization-field="sessionNotes"]').first();
  await expect(notesField).toBeVisible();
  await notesField.fill(note);
  await notesField.blur();
  await expectStorageContains(page, periodizationKey, note);
  await expect
    .poll(() =>
      page.evaluate((key) => {
        const state = JSON.parse(window.localStorage.getItem(key) || "{}");
        const selectedDate = state.selectedDate || "";
        return Boolean(state.days?.[selectedDate]?.fieldUpdatedAt?.sessionNotes);
      }, periodizationKey)
    )
    .toBe(true);

  await page.reload({ waitUntil: "domcontentloaded" });
  await waitForPlatformShell(page);
  await expectStorageContains(page, periodizationKey, note);
});

test("Periodization edit overlay keeps scroll position while saving fields", async ({ page }) => {
  const note = `QA Periodization Scroll ${Date.now()}`;
  await bootApp(page);
  await openWorkspace(page, "periodization");

  await page.locator("#periodizationTodayButton").click();
  await expect(page.locator("[data-periodization-overlay]")).toHaveCount(0);
  await page.locator(".periodization-day-card[data-periodization-date]").first().click();
  await expect(page.locator("[data-periodization-overlay]")).toBeVisible();
  await page.locator("[data-periodization-edit-selected]").click();
  const panel = page.locator("[data-periodization-overlay] .periodization-day-panel").first();
  await expect(panel).toBeVisible();
  await panel.locator('[data-edit-section="blocks"] summary').click();
  await panel.evaluate((element) => {
    element.scrollTop = element.scrollHeight;
  });
  await expect.poll(() => panel.evaluate((element) => Math.round(element.scrollTop))).toBeGreaterThan(120);

  const notesField = page.locator('textarea[data-periodization-field="sessionNotes"]').first();
  await notesField.fill(note);
  await notesField.blur();
  await expectStorageContains(page, periodizationKey, note);
  await expect.poll(() => panel.evaluate((element) => Math.round(element.scrollTop))).toBeGreaterThan(120);
});

test("Session Planner block edits persist after refresh", async ({ page }) => {
  const value = `QA Session ${Date.now()}`;
  await seedQaSessionPlannerTrainingSession(page);
  await bootApp(page);
  await openWorkspace(page, "session-planner");
  const sessionPlannerWorkspace = await waitForSessionPlannerWorkspace(page);

  let field = sessionPlannerWorkspace.locator('[data-session-field="objective"]:visible').first();
  if ((await field.count()) === 0) {
    field = sessionPlannerWorkspace.locator("[data-session-field]:visible").first();
  }
  await expect(field).toBeVisible();
  await field.fill(value);
  await field.blur();
  await expectStorageContains(page, sessionPlannerKey, value);

  await page.reload({ waitUntil: "domcontentloaded" });
  await waitForPlatformShell(page);
  await expectStorageContains(page, sessionPlannerKey, value);
});

test("Session Planner save feedback stays hidden until a real change", async ({ page }) => {
  const value = `QA saved feedback ${Date.now()}`;
  await seedQaSessionPlannerTrainingSession(page);
  await bootApp(page);
  await openWorkspace(page, "session-planner");
  const sessionPlannerWorkspace = await waitForSessionPlannerWorkspace(page);
  const autosaveStatus = page.locator("[data-platform-autosave-status]");

  await expect(autosaveStatus).toHaveClass(/is-idle/);
  await expect(autosaveStatus).not.toBeVisible();

  let field = sessionPlannerWorkspace.locator('[data-session-field="objective"]:visible').first();
  if ((await field.count()) === 0) {
    field = sessionPlannerWorkspace.locator("[data-session-field]:visible").first();
  }
  await field.fill(value);
  await expect(autosaveStatus).not.toBeVisible();
  await field.blur();

  await expect(autosaveStatus).toBeVisible();
  await expect(autosaveStatus).toContainText(/Saving|Saved/);
});

test("Session Planner restores a typed local draft after reload before it becomes shared data", async ({ page }) => {
  const value = `QA local draft ${Date.now()}`;
  const revised = `${value} and a later edit`;
  const draftKey = "football-session-planner-text-drafts-v1";
  await seedQaSessionPlannerTrainingSession(page);
  await bootApp(page);
  await openWorkspace(page, "session-planner");
  const sessionPlannerWorkspace = await waitForSessionPlannerWorkspace(page);
  const field = sessionPlannerWorkspace.locator('[data-session-field="objective"]:visible').first();
  const readDraft = () => page.evaluate(key => {
    const { entries = [] } = JSON.parse(window.sessionStorage.getItem(key) || "{}");
    return entries.find(entry => entry.field === "objective") ?? null;
  }, draftKey);
  const reloadPlanner = async () => {
    await page.reload({ waitUntil: "domcontentloaded" });
    await waitForPlatformShell(page);
    await openWorkspace(page, "session-planner");
  };
  const isShared = () => page.evaluate(({ key, text }) => window.localStorage.getItem(key)?.includes(text) ?? false, {
    key: sessionPlannerKey,
    text: value,
  });

  await field.fill(value);
  expect(await isShared()).toBe(false);
  await reloadPlanner();
  await expect(field).toHaveValue(value);
  await sessionPlannerWorkspace.evaluate(node => node.append(document.createComment("QA workspace update")));
  expect(await readDraft()).toMatchObject({ date: qaSessionPlannerTrainingDate, blockId: "qa-block-1", value, baseValue: "" });
  expect(await isShared()).toBe(false);

  await field.fill(revised);
  await reloadPlanner();
  await expect(field).toHaveValue(revised);
  expect(await isShared()).toBe(false);
  expect(await readDraft()).toMatchObject({ value: revised, baseValue: "" });

  await field.focus();
  await field.blur();
  await expectStorageContains(page, sessionPlannerKey, revised);
  expect(await readDraft()).toBeNull();
});

test("Session Planner date and block browsing does not persist view-only selection", async ({ page }) => {
  const state = createQaSessionPlannerState();
  state.sessions[qaSessionPlannerTrainingDate].blocks.push({
    ...state.sessions[qaSessionPlannerTrainingDate].blocks[0],
    id: "qa-block-2",
    label: "Block 2",
    title: "QA Game",
  });
  await page.addInitScript(
    ({ storageKey, nextState }) => {
      window.localStorage.setItem(storageKey, JSON.stringify(nextState));
    },
    { storageKey: sessionPlannerKey, nextState: state }
  );

  await bootApp(page);
  await openWorkspace(page, "session-planner");
  const sessionPlannerWorkspace = await waitForSessionPlannerWorkspace(page);
  const persistedBeforeBrowsing = await page.evaluate(
    (storageKey) => window.localStorage.getItem(storageKey),
    sessionPlannerKey
  );

  await sessionPlannerWorkspace.locator('[data-session-date="2026-05-20"]').click();
  await expect(sessionPlannerWorkspace.locator('[data-session-date="2026-05-20"]')).toHaveClass(/is-active/);
  await expect.poll(() =>
    page.evaluate((storageKey) => window.localStorage.getItem(storageKey), sessionPlannerKey)
  ).toBe(persistedBeforeBrowsing);

  const persistedAfterDateBrowsing = JSON.parse(persistedBeforeBrowsing);
  expect(persistedAfterDateBrowsing.sessions["2026-05-20"]).toBeUndefined();

  await sessionPlannerWorkspace.locator(`[data-session-date="${qaSessionPlannerTrainingDate}"]`).click();
  await sessionPlannerWorkspace.locator('[data-session-block-id="qa-block-2"]').click();
  await expect(sessionPlannerWorkspace.locator('[data-session-block-id="qa-block-2"]')).toHaveClass(/is-active/);
  await expect.poll(() =>
    page.evaluate((storageKey) => window.localStorage.getItem(storageKey), sessionPlannerKey)
  ).toBe(persistedBeforeBrowsing);
});

test("Session Planner post-session notes stay attached to library exercises", async ({ page }) => {
  const note = `QA post-session review ${Date.now()}`;
  const exerciseId = "qa-library-review-exercise";
  await page.addInitScript(
    ({ sessionKey, libraryKey, exerciseId }) => {
      const dateValue = "2026-05-19";
      window.localStorage.setItem(
        sessionKey,
        JSON.stringify({
          selectedDate: dateValue,
          sessions: {
            [dateValue]: {
              id: `session-${dateValue}`,
              date: dateValue,
              title: "QA Training",
              theme: "QA review notes",
              selectedBlockId: "qa-review-block",
              blocks: [
                {
                  id: "qa-review-block",
                  label: "Block 1",
                  title: "QA Library Exercise",
                  focus: "Review attachment",
                  phase: "In Possession",
                  subPhase: "Build Up",
                  minutes: 18,
                  intensity: 3,
                  pitchSize: "SSG",
                  material: "",
                  objective: "",
                  why: "",
                  organization: "",
                  principles: "",
                  diagram: "empty",
                  libraryExerciseId: exerciseId,
                  postSessionNotes: "",
                  tacticalElements: [],
                  playerBoardPositions: {},
                  playerBoardColors: {},
                },
              ],
            },
          },
        })
      );
      window.localStorage.setItem(
        libraryKey,
        JSON.stringify([
          {
            id: exerciseId,
            label: "Library Exercise",
            title: "QA Library Exercise",
            focus: "Review attachment",
            phase: "In Possession, Out of Possession",
            subPhase: "High Press vs GK & High Press",
            minutes: 18,
            intensity: 3,
            pitchSize: "SSG",
            material: "",
            objective: "",
            why: "",
            organization: "",
            principles: "",
            diagram: "empty",
            tags: [],
            versions: [],
            reviewNotes: [],
            createdAt: "2026-05-01T12:00:00.000Z",
            updatedAt: "2026-05-01T12:00:00.000Z",
          },
        ])
      );
    },
    { sessionKey: sessionPlannerKey, libraryKey: sessionPlannerLibraryKey, exerciseId }
  );

  await bootApp(page);
  await openWorkspace(page, "session-planner");
  const sessionPlannerWorkspace = await waitForSessionPlannerWorkspace(page);
  const postNotesCard = sessionPlannerWorkspace.locator(".session-post-notes-card").first();
  await expect(postNotesCard).not.toHaveAttribute("open", "");
  await expect(postNotesCard.locator("summary")).toContainText("Ready after training");
  await postNotesCard.locator("[data-session-post-notes-toggle]").click();
  const notesField = sessionPlannerWorkspace.locator('[data-session-field="postSessionNotes"]').first();
  const visiblePlaceholder = notesField.and(page.locator(":placeholder-shown"));
  await expect(visiblePlaceholder).toBeVisible();
  await notesField.fill(note);
  await expect(visiblePlaceholder).toHaveCount(0);
  await notesField.blur();
  await expectStorageContains(page, sessionPlannerKey, note);
  await expect
    .poll(() =>
      page.evaluate(
        ({ libraryKey, exerciseId }) => {
          const library = JSON.parse(window.localStorage.getItem(libraryKey) || "[]");
          const exercise = Array.isArray(library)
            ? library.find((candidate) => candidate.id === exerciseId)
            : null;
          const reviewNote = exercise?.reviewNotes?.[0] || null;
          return reviewNote
            ? {
                notes: reviewNote.notes,
                sessionDate: reviewNote.sessionDate,
                blockId: reviewNote.blockId,
              }
            : null;
        },
        { libraryKey: sessionPlannerLibraryKey, exerciseId }
      )
    )
    .toEqual({
      notes: note,
      sessionDate: "2026-05-19",
      blockId: "qa-review-block",
    });

  const libraryButton = sessionPlannerWorkspace.locator("[data-session-open-library]");
  const idleBackground = await libraryButton.evaluate(button => getComputedStyle(button).backgroundColor);
  await libraryButton.hover();
  await expect.poll(() => libraryButton.evaluate(button => getComputedStyle(button).backgroundColor)).not.toBe(idleBackground);
  await libraryButton.click();
  const libraryModal = page.locator(".session-library-modal").first();
  await expect(libraryModal).toBeVisible();
  const folders = libraryModal.getByRole("complementary", { name: "Exercise folders" });
  await expect(folders.getByRole("heading", { name: "Folders" })).toBeVisible();
  const newFolder = folders.locator(".session-library-folder-create summary");
  const folderName = folders.getByRole("textbox", { name: "New folder name" });
  await expect(folderName).toBeHidden();
  await newFolder.press("Enter");
  await expect(folderName).toBeVisible();
  await folderName.fill("QA coaching folder");
  const search = libraryModal.getByPlaceholder("Find exercise...");
  await search.fill("unmatched");
  await expect(folderName).toHaveValue("QA coaching folder");
  await search.clear();
  await folders.getByRole("button", { name: "Create", exact: true }).click();
  const createdFolder = folders.locator(".session-library-folder-card-main").filter({ hasText: "QA coaching folder" });
  await expect(createdFolder).toHaveAttribute("aria-pressed", "true");
  await expect(folderName).toBeHidden();
  await folders.getByRole("button", { name: /^All Exercises/ }).click();
  const phase = libraryModal.locator('[data-session-library-filter-toggle="phase"]');
  await phase.press("Enter");
  const phaseOptions = libraryModal.getByRole("group", { name: "Phase options", exact: true });
  const reset = phaseOptions.getByRole("button", { name: "Clear selection" });
  await expect(reset).toBeHidden();
  const inPossession = phaseOptions.getByRole("button", { name: "In Possession", exact: true });
  await phase.press("Tab");
  await expect(inPossession).toBeFocused();
  await inPossession.press("Space");
  await expect(inPossession).toBeFocused();
  await expect(inPossession).toHaveAttribute("aria-pressed", "true");
  const outOfPossession = phaseOptions.getByRole("button", { name: "Out of Possession", exact: true });
  await outOfPossession.click();
  await expect(phase).toHaveText("2 selected");
  await expect(outOfPossession).toHaveAttribute("aria-pressed", "true");
  await reset.click();
  await expect(phase).toBeFocused();
  await expect(phase).toHaveText("All phases");
  await phase.press("Enter");

  const viewport = page.viewportSize();
  await page.setViewportSize({ width: 390, height: 640 });
  const subPhase = libraryModal.locator('[data-session-library-filter-toggle="subPhase"]');
  await subPhase.click();
  const subPhaseOptions = libraryModal.getByRole("group", { name: "Sub-phase options", exact: true });
  const longOption = subPhaseOptions.getByRole("button", { name: "High Press vs GK & High Press", exact: true });
  await expect(longOption).toBeVisible();
  await expect(longOption.locator("span")).toHaveCSS("white-space", "normal");
  expect(await subPhaseOptions.evaluate((menu) => menu.scrollWidth - menu.clientWidth)).toBeLessThanOrEqual(1);
  expect(await libraryModal.evaluate((modal) => modal.scrollWidth - modal.clientWidth)).toBeLessThanOrEqual(1);
  await longOption.click();
  await page.setViewportSize(viewport);

  const mine = folders.getByRole("button", { name: /^Mine/ });
  await mine.click();
  await phase.click();
  await inPossession.click();
  const sort = libraryModal.getByRole("combobox", { name: "Sort exercises" });
  await sort.selectOption("title");
  await search.fill("unmatched");
  const resetSearch = libraryModal.getByRole("button", { name: "Reset search settings" });
  await resetSearch.click();
  await expect(search).toHaveValue("");
  await expect(search).toBeFocused();
  await expect(phase).toHaveText("All phases");
  await expect(subPhase).toHaveText("All sub-phases");
  await expect(sort).toHaveValue("updated");
  await expect(mine).toHaveAttribute("aria-pressed", "true");

  const archive = libraryModal.getByRole("tab", { name: /^Archive/ });
  await archive.click();
  await search.fill("unmatched");
  await resetSearch.click();
  await expect(search).toHaveValue("");
  await expect(archive).toHaveAttribute("aria-selected", "true");
  await expect(mine).toHaveAttribute("aria-pressed", "true");
  await libraryModal.getByRole("tab", { name: /^Active/ }).click();
  await folders.getByRole("button", { name: /^All Exercises/ }).click();

  await expect(libraryModal.locator(".session-library-item", { hasText: "1 review note" })).toBeVisible();
  await libraryModal.locator(`[data-session-view-exercise="${exerciseId}"]`).click();
  await expect(page.locator(".session-library-view-dialog")).toContainText(note);
});

test("Session Planner player board tidy selected keeps nearby player tokens readable", async ({ page }) => {
  const dateValue = "2026-05-19";
  const playerIds = [
    "player-board-person-qa-tidy-p1",
    "player-board-person-qa-tidy-p2",
    "player-board-person-qa-tidy-p3",
  ];
  const anchorId = "player-board-person-qa-tidy-anchor";
  await page.addInitScript(
    ({ sessionKey, dateValue, playerIds, anchorId }) => {
      window.localStorage.setItem(
        sessionKey,
        JSON.stringify({
          selectedDate: dateValue,
          sessions: {
            [dateValue]: {
              id: `session-${dateValue}`,
              date: dateValue,
              title: "QA Training",
              theme: "QA tidy player board",
              selectedBlockId: "qa-tidy-block",
              blocks: [
                {
                  id: "qa-tidy-block",
                  label: "Block 1",
                  title: "QA Tidy Board",
                  focus: "Player board",
                  phase: "Out of Possession",
                  subPhase: "Block Defending",
                  minutes: 12,
                  intensity: 3,
                  pitchSize: "SSG",
                  material: "",
                  objective: "",
                  why: "",
                  organization: "",
                  principles: "",
                  diagram: "empty",
                  playerBoardLayoutMode: "manual",
                  playerBoardPositions: {
                    [playerIds[0]]: { x: 39, y: 42 },
                    [playerIds[1]]: { x: 44, y: 42.2 },
                    [playerIds[2]]: { x: 49, y: 42.3 },
                    [anchorId]: { x: 82, y: 74 },
                  },
                  playerBoardColors: {},
                  playerBoardCustomPeople: [
                    { id: playerIds[0], name: "Tidy Alpha", role: "CB", kind: "player", createdAt: "2026-05-19T10:00:00.000Z" },
                    { id: playerIds[1], name: "Tidy Beta", role: "CB", kind: "player", createdAt: "2026-05-19T10:01:00.000Z" },
                    { id: playerIds[2], name: "Tidy Gamma", role: "CB", kind: "player", createdAt: "2026-05-19T10:02:00.000Z" },
                    { id: anchorId, name: "Tidy Anchor", role: "ST", kind: "player", createdAt: "2026-05-19T10:03:00.000Z" },
                  ],
                },
              ],
            },
          },
        })
      );
    },
    { sessionKey: sessionPlannerKey, dateValue, playerIds, anchorId }
  );

  await bootApp(page);
  await openWorkspace(page, "session-planner");
  const sessionPlannerWorkspace = await waitForSessionPlannerWorkspace(page);
  await sessionPlannerWorkspace.locator("[data-session-open-player-board]").click();
  const boardOverlay = page.locator(".session-player-board-overlay");
  await expect(boardOverlay).toBeVisible();
  await boardOverlay.locator(`[data-session-player-board-token="${playerIds[0]}"]`).click();
  await boardOverlay.locator(`[data-session-player-board-token="${playerIds[1]}"]`).click({ modifiers: ["Shift"] });
  await boardOverlay.locator(`[data-session-player-board-token="${playerIds[2]}"]`).click({ modifiers: ["Shift"] });
  await expect(boardOverlay.locator("[data-session-player-board-selected-count]")).toContainText("3 selected");
  await boardOverlay.locator("[data-session-player-board-tidy-selected]").click();

  await expect
    .poll(
      () =>
        page.evaluate(
          ({ sessionKey, dateValue, playerIds, anchorId }) => {
            const state = JSON.parse(window.localStorage.getItem(sessionKey) || "{}");
            const block = state.sessions?.[dateValue]?.blocks?.find((candidate) => candidate.id === "qa-tidy-block");
            const positions = block?.playerBoardPositions || {};
            const selectedPositions = playerIds.map((playerId) => positions[playerId]).filter(Boolean);
            const sortedX = [...selectedPositions].sort((first, second) => Number(first.x) - Number(second.x));
            const xGaps = sortedX.slice(1).map((position, index) => Number(position.x) - Number(sortedX[index].x));
            const yValues = selectedPositions.map((position) => Number(position.y));
            const pairsReadable = selectedPositions.every((position, index) =>
              selectedPositions.slice(index + 1).every((otherPosition) => {
                const dx = Math.abs(Number(otherPosition.x) - Number(position.x));
                const dy = Math.abs(Number(otherPosition.y) - Number(position.y));
                return dx >= 6 || dy >= 5.4;
              })
            );
            const center = selectedPositions.reduce(
              (sum, position) => ({ x: sum.x + Number(position.x), y: sum.y + Number(position.y) }),
              { x: 0, y: 0 }
            );
            center.x /= Math.max(selectedPositions.length, 1);
            center.y /= Math.max(selectedPositions.length, 1);
            return {
              mode: block?.playerBoardLayoutMode,
              count: selectedPositions.length,
              pairsReadable,
              rowAligned: Math.max(...yValues) - Math.min(...yValues) < 0.8,
              symmetricSpacing: Math.max(...xGaps) - Math.min(...xGaps) < 0.8,
              keptNearOriginalArea: Math.abs(center.x - 44) < 18 && Math.abs(center.y - 42.2) < 18,
              anchorStable: positions[anchorId]?.x === 82 && positions[anchorId]?.y === 74,
            };
          },
          { sessionKey: sessionPlannerKey, dateValue, playerIds, anchorId }
        ),
      { timeout: 10_000 }
    )
    .toEqual({
      mode: "manual",
      count: 3,
      pairsReadable: true,
      rowAligned: true,
      symmetricSpacing: true,
      keptNearOriginalArea: true,
      anchorStable: true,
    });
});

test("Medical workspace uses responsive width without clipping recommendations", async ({ page }, testInfo) => {
  await page.addInitScript(({ storageKey }) => {
    const current = JSON.parse(window.localStorage.getItem(storageKey) || "{}");
    window.localStorage.setItem(
      storageKey,
      JSON.stringify({
        ...current,
        selectedDate: "2026-05-16",
      })
    );
  }, { storageKey: medicalKey });
  await bootApp(page);
  await openWorkspace(page, "medical-team");
  await expect(page.locator("#medicalTeamWorkspace .medical-quick-rec-row").first()).toBeVisible();
  const medicalLayout = await page.evaluate(() => {
    const view = document.querySelector(".platform-medical-view");
    const shell = document.querySelector("#medicalTeamWorkspace .medical-shell");
    const rosterPanel = document.querySelector("#medicalTeamWorkspace .medical-roster-panel");
    const dateStrip = document.querySelector("#medicalTeamWorkspace .medical-hero .medical-header-dates");
    if (!view || !shell || !rosterPanel || !dateStrip) return null;
    const viewRect = view.getBoundingClientRect();
    const shellRect = shell.getBoundingClientRect();
    const panelRect = rosterPanel.getBoundingClientRect();
    const quickRows = Array.from(document.querySelectorAll("#medicalTeamWorkspace .medical-quick-rec-row"));
    return {
      balancedMargins: Math.abs(shellRect.left - viewRect.left - (viewRect.right - shellRect.right)) <= 2,
      dateControlOrder: Array.from(dateStrip.children)
        .slice(0, 4)
        .map((element) => {
          if (element.matches(".medical-header-week")) return "week";
          if (element.matches('[data-medical-shift-date="-7"]')) return "previous";
          if (element.matches("[data-medical-today]")) return "today";
          if (element.matches('[data-medical-shift-date="7"]')) return "next";
          return "unknown";
        }),
      hasRecommendationRows: quickRows.length > 0,
      noPageOverflow: document.documentElement.scrollWidth <= document.documentElement.clientWidth,
      quickRowsFit: quickRows.every((row) => {
        const rect = row.getBoundingClientRect();
        return rect.left >= panelRect.left - 1 && rect.right <= panelRect.right + 1;
      }),
      viewportWidth: window.innerWidth,
      widthRatio: shellRect.width / viewRect.width,
    };
  });
  expect(medicalLayout).toMatchObject({
    balancedMargins: true,
    dateControlOrder: ["previous", "week", "next", "today"],
    hasRecommendationRows: true,
    noPageOverflow: true,
    quickRowsFit: true,
  });
  expect(medicalLayout?.widthRatio).toBeGreaterThan((medicalLayout?.viewportWidth || 0) <= 760 ? 0.92 : 0.96);

  const medicalDatePicker = page.locator("[data-medical-date-picker]");
  await expect(page.locator(".medical-date-strip")).toHaveCount(0);
  await expect(page.locator(".medical-player-search + [data-medical-status-filter] + [data-medical-date-picker]")).toHaveCount(1);
  const playerSearch = page.getByRole("searchbox", { name: "Search Player", exact: true });
  await expect(playerSearch).toHaveAttribute("placeholder", "Search Player");
  await expect(page.locator(".medical-player-search-icon")).toBeVisible();
  await playerSearch.pressSequentially("Madison");
  await expect(playerSearch).toHaveValue("Madison");
  await expect(page.locator("[data-medical-roster-row]")).toHaveCount(1);
  await playerSearch.fill("");
  await expect(page.locator("[data-medical-roster-row]").nth(1)).toBeVisible();
  await expect(page.locator(".medical-header-day")).toHaveCount(7);
  await page.getByRole("button", { name: "Previous week", exact: true }).click();
  await expect(medicalDatePicker).toHaveValue("2026-05-09");
  await page.getByRole("button", { name: "Next week", exact: true }).click();
  await expect(medicalDatePicker).toHaveValue("2026-05-16");
  await page.locator('[data-medical-set-date="2026-05-15"]').focus();
  await page.keyboard.press("Enter");
  await expect(medicalDatePicker).toHaveValue("2026-05-15");
  await medicalDatePicker.fill("2026-12-02");
  await medicalDatePicker.dispatchEvent("change");
  await expect(page.locator('.medical-header-day[aria-pressed="true"]')).toHaveAttribute("data-medical-set-date", "2026-12-02");
  for (const width of [1440, 1180, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    const controlsFit = await page.locator(".medical-header-dates button, .medical-roster-tools input, .medical-roster-tools select").evaluateAll(elements => elements.every(element => {
      const rect = element.getBoundingClientRect();
      return rect.width > 0 && rect.left >= 0 && rect.right <= window.innerWidth + 1 && element.scrollWidth <= element.clientWidth + 1;
    }));
    expect(controlsFit, `Medical controls fit at ${width}px`).toBe(true);
    await page.screenshot({ path: testInfo.outputPath(`medical-header-${width}.png`) });
  }
  await page.locator('[data-medical-today]').click();
  const today = await page.evaluate(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  });
  await expect(medicalDatePicker).toHaveValue(today);
});

test("Medical recommendation edits persist after refresh", async ({ page }) => {
  const comment = `QA Medical ${Date.now()}`;
  await page.addInitScript(({ storageKey }) => {
    const current = JSON.parse(window.localStorage.getItem(storageKey) || "{}");
    window.localStorage.setItem(
      storageKey,
      JSON.stringify({
        ...current,
        selectedDate: "2026-05-16",
      })
    );
  }, { storageKey: medicalKey });
  await bootApp(page);
  await openWorkspace(page, "medical-team");
  await expect(page.locator(".medical-hero h1")).toHaveText("Medical Room");
  await expect(page.locator(".medical-hero .workspace-top-card__club")).toHaveText("North Carolina Courage");
  await expect(page.locator(".medical-access-chip")).toHaveCount(0);
  await expect(page.locator(".medical-hero-meta")).toHaveCount(0);

  await page.locator("[data-medical-roster-row]:visible .medical-roster-player-cell").first().click();
  const form = page.locator("#medicalRecommendationForm:visible").first();
  await expect(form).toBeVisible();
  await form.locator('textarea[name="comment"]').fill(comment);
  await form.locator('button[type="submit"]').click();
  await expectStorageContains(page, medicalKey, comment);

  await page.reload({ waitUntil: "domcontentloaded" });
  await waitForPlatformShell(page);
  await expectStorageContains(page, medicalKey, comment);
});

test("Medical archive keeps clinical records and plans protected", async ({ page }) => {
  await page.addInitScript(({ medicalStorageKey, playerProfilesStorageKey, scheduleStorageKey, playerProfilesState }) => {
    window.localStorage.setItem(
      scheduleStorageKey,
      JSON.stringify({
        selectedYear: 2026,
        selectedMonthIndex: 4,
        selectedDate: "2026-05-15",
        viewMode: "month",
        overviewSpan: 6,
        visibleEventTypes: ["training", "match", "meeting", "travel", "recovery", "off"],
        importVersion: "qa-medical-archive-v1",
        events: [{ id: "qa-archive-training", date: "2026-05-15", time: "10:00", type: "training", title: "Training", note: "" }],
      })
    );
    window.localStorage.setItem(playerProfilesStorageKey, JSON.stringify(playerProfilesState));
    window.localStorage.setItem(
      medicalStorageKey,
      JSON.stringify({
        selectedDate: "2026-05-15",
        selectedPlayerId: "qa-archive-player",
        rosterVersion: "qa-medical-archive-v1",
        players: [{ id: "qa-archive-player", name: "QA Archive Player", position: "Forward", rosterOrder: 1 }],
        records: [
          {
            id: "qa-archive-record",
            playerId: "qa-archive-player",
            date: "2026-05-15",
            status: "modified",
            participation: 75,
            actualParticipation: "not-logged",
            rtpPhase: "modified-team",
            createdAt: "2026-05-15T08:00:00.000Z",
            updatedAt: "2026-05-15T08:00:00.000Z",
          },
          {
            id: "qa-full-record",
            playerId: "qa-archive-player",
            date: "2026-05-14",
            status: "full",
            participation: 100,
            actualParticipation: "not-logged",
            rtpPhase: "full-training",
            createdAt: "2026-05-14T08:00:00.000Z",
            updatedAt: "2026-05-14T08:00:00.000Z",
          },
        ],
        injuryPlans: [
          {
            id: "qa-archive-plan",
            playerId: "qa-archive-player",
            injuryType: "Load management",
            startDate: "2026-05-15",
            endDate: "2026-05-21",
            duration: 1,
            durationUnit: "weeks",
            status: "modified",
            participation: 75,
            rtpPhase: "modified-team",
            createdAt: "2026-05-15T07:00:00.000Z",
            updatedAt: "2026-05-15T07:00:00.000Z",
          },
        ],
      })
    );
  }, {
    medicalStorageKey: medicalKey,
    playerProfilesStorageKey: playerProfilesKey,
    scheduleStorageKey: scheduleKey,
    playerProfilesState: createQaPlayerProfilesState(
      [{ id: "qa-archive-player", name: "QA Archive Player", position: "Forward", rosterOrder: 1 }],
      { rosterVersion: "qa-medical-archive-v1", selectedPlayerId: "qa-archive-player" }
    ),
  });

  await bootApp(page);
  await openWorkspace(page, "medical-team");
  await page.locator('[data-medical-ops-tab="availability"]').click();
  await expect(page.locator("[data-medical-data-safety]")).toHaveCount(0);
  await page.locator('[data-medical-roster-row="qa-archive-player"] .medical-roster-player-cell').click();
  await page.locator('[data-medical-modal-tab="profile"]').click();
  const medicalLogCard = page.locator(".medical-modal-card .medical-log-card");
  await expect(medicalLogCard.locator(".medical-card-headline span")).toHaveText("1");
  await expect(medicalLogCard).toContainText("75% recommended");
  await expect(medicalLogCard).not.toContainText("100% recommended");
  const archiveRecordButton = page.locator('[data-medical-delete-record="qa-archive-record"]');
  await expect(archiveRecordButton).toHaveText("Archive");
  await expect(archiveRecordButton).not.toHaveText("x");
  const archiveRecordBox = await archiveRecordButton.boundingBox();
  expect(archiveRecordBox?.width ?? 0).toBeGreaterThan(56);
  expect(archiveRecordBox?.height ?? 99).toBeLessThan(40);
  await archiveRecordButton.click();
  await confirmPlatformDialog(page, "Archive log entry?");

  await expect
    .poll(() =>
      page.evaluate((storageKey) => {
        const state = JSON.parse(window.localStorage.getItem(storageKey) || "{}");
        return {
          recordCount: state.records?.length || 0,
          archived: Boolean(state.records?.find((record) => record.id === "qa-archive-record")?.archivedAt),
          archiveCount: state.dataSafety?.archivedRecordCount || 0,
        };
      }, medicalKey)
    )
    .toEqual({ recordCount: 2, archived: true, archiveCount: 1 });

  await page.locator('[data-medical-modal-tab="plan"]').click();
  await page.locator('.medical-plan-jumps [aria-controls="medicalSavedPlans"]').click();
  const archivePlanButton = page.locator('[data-medical-delete-injury-plan="qa-archive-plan"]');
  await expect(archivePlanButton).toHaveText("Archive");
  await archivePlanButton.click();
  await confirmPlatformDialog(page, "Archive availability plan?");

  await expect
    .poll(() =>
      page.evaluate((storageKey) => {
        const state = JSON.parse(window.localStorage.getItem(storageKey) || "{}");
        return {
          planCount: state.injuryPlans?.length || 0,
          archived: Boolean(state.injuryPlans?.find((plan) => plan.id === "qa-archive-plan")?.archivedAt),
          archiveCount: state.dataSafety?.archivedPlanCount || 0,
        };
      }, medicalKey)
    )
    .toEqual({ planCount: 1, archived: true, archiveCount: 1 });
});

test("Medical plan draft survives modal rerenders and saves long-term zero availability", async ({ page }) => {
  await page.addInitScript(({ medicalStorageKey, playerProfilesStorageKey, scheduleStorageKey, playerProfilesState }) => {
    window.localStorage.setItem(
      scheduleStorageKey,
      JSON.stringify({
        selectedYear: 2026,
        selectedMonthIndex: 4,
        selectedDate: "2026-05-21",
        viewMode: "month",
        overviewSpan: 6,
        visibleEventTypes: ["training", "match", "meeting", "travel", "recovery", "off"],
        importVersion: "qa-medical-plan-draft-v1",
        events: [
          { id: "qa-plan-training", date: "2026-05-21", time: "10:00", type: "training", title: "Training", note: "" },
        ],
      })
    );
    window.localStorage.setItem(playerProfilesStorageKey, JSON.stringify(playerProfilesState));
    window.localStorage.setItem(
      medicalStorageKey,
      JSON.stringify({
        selectedDate: "2026-05-21",
        selectedPlayerId: "qa-plan-player",
        rosterVersion: "qa-medical-plan-draft-v1",
        players: [{ id: "qa-plan-player", name: "QA Long Term Player", position: "Defender", rosterOrder: 1 }],
        records: [
          {
            id: "qa-plan-player-old-full",
            playerId: "qa-plan-player",
            date: "2026-05-21",
            status: "full",
            participation: 100,
            actualParticipation: "not-logged",
            rtpPhase: "full-training",
            createdAt: "2026-05-20T08:00:00.000Z",
            updatedAt: "2026-05-20T08:00:00.000Z",
          },
        ],
        injuryPlans: [],
      })
    );
  }, {
    medicalStorageKey: medicalKey,
    playerProfilesStorageKey: playerProfilesKey,
    scheduleStorageKey: scheduleKey,
    playerProfilesState: createQaPlayerProfilesState(
      [{ id: "qa-plan-player", name: "QA Long Term Player", position: "Defender", rosterOrder: 1 }],
      { rosterVersion: "qa-medical-plan-draft-v1", selectedPlayerId: "qa-plan-player" }
    ),
  });

  await bootApp(page);
  await openWorkspace(page, "medical-team");
  await page.locator('[data-medical-ops-tab="availability"]').click();
  await page.locator('[data-medical-roster-row="qa-plan-player"] .medical-roster-player-cell').click();

  const modalTabs = page.locator(".medical-modal-tabs");
  await modalTabs.getByRole("tab", { name: "Medical Plan" }).click();
  const planForm = page.locator("#medicalInjuryPlanForm");
  await expect(planForm).toBeVisible();
  const expectPlanModalToFitViewport = async () => {
    const layout = await page.evaluate(() => {
      const selectors = [
        ".medical-modal-card",
        ".medical-modal-body",
        "#medicalInjuryPlanForm",
        ".medical-plan-case-section",
        ".medical-plan-program-section",
      ];
      return {
        viewportWidth: window.innerWidth,
        elements: selectors.map((selector) => {
          const element = document.querySelector(selector);
          const rect = element?.getBoundingClientRect();
          return {
            selector,
            left: rect?.left ?? 0,
            right: rect?.right ?? 0,
            clientWidth: element?.clientWidth ?? 0,
            scrollWidth: element?.scrollWidth ?? 0,
          };
        }),
      };
    });
    layout.elements.forEach((element) => {
      expect(element.left, element.selector).toBeGreaterThanOrEqual(-1);
      expect(element.right, element.selector).toBeLessThanOrEqual(layout.viewportWidth + 1);
      expect(element.scrollWidth, element.selector).toBeLessThanOrEqual(element.clientWidth + 2);
    });
  };
  await expectPlanModalToFitViewport();

  await planForm.locator('[name="injuryType"]').fill("ACL long-term injury");
  await planForm.locator('[name="bodyArea"]').fill("Knee");
  await planForm.locator('[name="duration"]').fill("6");
  await planForm.locator('[name="durationUnit"]').selectOption("months");
  await page.locator('.medical-plan-jumps [aria-controls="medicalPlanNotes"]').click();
  await planForm.locator('[name="phase"]').fill("Protected rehab, no team football");
  await planForm.locator('[name="comment"]').fill("Long-term ACL plan. Keep availability at 0% until medical review.");
  await planForm.locator('[name="coachNote"]').fill("Unavailable long term");
  await planForm.locator('[name="shareWithCoach"]').check();

  await modalTabs.getByRole("tab", { name: "Medical Profile" }).click();
  await modalTabs.getByRole("tab", { name: "Medical Plan" }).click();
  await expect(planForm.locator('[name="injuryType"]')).toHaveValue("ACL long-term injury");
  await expect(planForm.locator('[name="duration"]')).toHaveValue("6");
  await expect(planForm.locator('[name="durationUnit"]')).toHaveValue("months");
  await expect(planForm.locator('[name="comment"]')).toHaveValue("Long-term ACL plan. Keep availability at 0% until medical review.");

  await page.locator('.medical-plan-jumps [aria-controls="medicalPlanReview"]').click();
  await expect(planForm.locator("#medicalPlanReview")).toContainText("For coaches: Unavailable long term");
  await planForm.locator('button[type="submit"]').click();

  await expect
    .poll(() =>
      page.evaluate((storageKey) => {
        const state = JSON.parse(window.localStorage.getItem(storageKey) || "{}");
        const plan = (state.injuryPlans || []).find((entry) => entry.playerId === "qa-plan-player");
        return plan
          ? {
              injuryType: plan.injuryType,
              bodyArea: plan.bodyArea,
              status: plan.status,
              participation: plan.participation,
              rtpPhase: plan.rtpPhase,
              duration: plan.duration,
              durationUnit: plan.durationUnit,
              startDate: plan.startDate,
              endDate: plan.endDate,
              comment: plan.comment,
              phase: plan.phase,
              coachNote: plan.coachNote,
              shareWithCoach: plan.shareWithCoach,
            }
          : null;
      }, medicalKey)
    )
    .toEqual({
      injuryType: "ACL long-term injury",
      bodyArea: "Knee",
      status: "unavailable",
      participation: 0,
      rtpPhase: "medical-restriction",
      duration: 6,
      durationUnit: "months",
      startDate: "2026-05-21",
      endDate: "2026-11-20",
      comment: "Long-term ACL plan. Keep availability at 0% until medical review.",
      phase: "Protected rehab, no team football",
      coachNote: "Unavailable long term",
      shareWithCoach: true,
    });

  const planList = page.locator(".medical-plan-list-card");
  await expect(planList).toContainText("ACL long-term injury");
  await expect(planList.locator("[data-medical-edit-injury-plan]").first()).toHaveText("Edit");
  await planList.locator("[data-medical-edit-injury-plan]").first().click();
  await expect(planForm.locator('button[type="submit"]')).toHaveText("Update plan");
  await expect(planForm.locator('[name="injuryType"]')).toHaveValue("ACL long-term injury");
  await planForm.locator('[name="duration"]').fill("9");
  await planForm.locator('[name="durationUnit"]').selectOption("months");
  await page.locator('.medical-plan-jumps [aria-controls="medicalPlanNotes"]').click();
  await planForm.locator('[name="phase"]').fill("Protected rehab - months 1-9");
  await planForm.locator("[data-plan-next]").click();
  await planForm.locator('button[type="submit"]').click();

  await expect
    .poll(() =>
      page.evaluate((storageKey) => {
        const state = JSON.parse(window.localStorage.getItem(storageKey) || "{}");
        const plans = (state.injuryPlans || []).filter((entry) => entry.playerId === "qa-plan-player");
        return {
          count: plans.length,
          duration: plans[0]?.duration,
          durationUnit: plans[0]?.durationUnit,
          phase: plans[0]?.phase,
          participation: plans[0]?.participation,
        };
      }, medicalKey)
    )
    .toEqual({
      count: 1,
      duration: 9,
      durationUnit: "months",
      phase: "Protected rehab - months 1-9",
      participation: 0,
    });

  await page.setViewportSize({ width: 390, height: 844 });
  await expectPlanModalToFitViewport();
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.locator(".medical-modal-close").click();
  const playerRow = page.locator('[data-medical-roster-row="qa-plan-player"]');
  await expect(playerRow.locator(".medical-quick-rec-button.is-active")).toHaveText("0%");
  await expect(playerRow).toContainText("ACL long-term injury");
});

test("Medical availability lets Medical progress active Squad injuries while external absences remain blocked", async ({ page }) => {
  await page.addInitScript(({ medicalStorageKey, playerProfilesStorageKey, scheduleStorageKey }) => {
    window.localStorage.setItem(
      scheduleStorageKey,
      JSON.stringify({
        selectedYear: 2026,
        selectedMonthIndex: 4,
        selectedDate: "2026-05-21",
        viewMode: "month",
        overviewSpan: 6,
        visibleEventTypes: ["training", "match", "meeting", "travel", "recovery", "off"],
        importVersion: "qa-medical-squad-block-v1",
        events: [{ id: "qa-training", date: "2026-05-21", time: "10:00", type: "training", title: "Training", note: "" }],
      })
    );
    const players = [
      {
        id: "qa-international",
        name: "QA International",
        number: "9",
        position: "Forward",
        primaryRole: "ST",
        roleGroup: "forward",
        status: "national-team",
        squadStatus: "important",
        rosterType: "squad",
        countsInSquad: true,
        createdAt: "2026-05-18T08:00:00.000Z",
        updatedAt: "2026-05-18T08:00:00.000Z",
      },
      {
        id: "qa-future-injury",
        name: "QA Future Injury",
        number: "3",
        position: "Defender",
        primaryRole: "CB",
        roleGroup: "defender",
        status: "injured",
        squadStatus: "rotation",
        rosterType: "squad",
        countsInSquad: true,
        createdAt: "2026-05-18T08:00:00.000Z",
        updatedAt: "2026-05-20T08:00:00.000Z",
      },
      {
        id: "qa-available-training",
        name: "QA Available Training",
        number: "10",
        position: "Midfielder",
        primaryRole: "10",
        roleGroup: "midfielder",
        status: "available",
        squadStatus: "rotation",
        rosterType: "squad",
        countsInSquad: true,
        createdAt: "2026-05-18T08:00:00.000Z",
        updatedAt: "2026-05-18T08:00:00.000Z",
      },
    ];
    window.localStorage.setItem(
      playerProfilesStorageKey,
      JSON.stringify({
        rosterVersion: "qa-medical-squad-block-v1",
        schemaVersion: 3,
        selectedPlayerId: "qa-international",
        players,
        removedPlayerIds: [],
        changeLog: [
          {
            playerId: "qa-future-injury",
            createdAt: "2026-05-20T08:00:00.000Z",
            changes: [{ field: "Availability status", from: "Available", to: "Injured" }],
          },
        ],
        updatedAt: "2026-05-18T08:00:00.000Z",
      })
    );
    window.localStorage.setItem(
      medicalStorageKey,
      JSON.stringify({
        selectedDate: "2026-05-21",
        selectedPlayerId: "qa-international",
        rosterVersion: "qa-medical-squad-block-v1",
        players: players.map((player) =>
          player.id === "qa-international" ? { ...player, status: "available" } : player
        ),
        records: [
          {
            id: "qa-stale-international-full",
            playerId: "qa-international",
            date: "2026-05-21",
            status: "full",
            participation: 100,
            actualParticipation: "not-logged",
            rtpPhase: "full-training",
            createdAt: "2026-05-18T09:00:00.000Z",
          },
        ],
        injuryPlans: [],
      })
    );
  }, { medicalStorageKey: medicalKey, playerProfilesStorageKey: playerProfilesKey, scheduleStorageKey: scheduleKey });

  await bootApp(page);
  await openWorkspace(page, "medical-team");
  await page.locator('[data-medical-ops-tab="availability"]').click();

  const internationalRow = page.locator('[data-medical-roster-row="qa-international"]');
  const futureInjuryRow = page.locator('[data-medical-roster-row="qa-future-injury"]');
  const availableRow = page.locator('[data-medical-roster-row="qa-available-training"]');
  await expect(internationalRow.locator(".medical-squad-availability-badge")).toHaveText("International duty");
  await expect(internationalRow.locator(".medical-quick-rec-button.is-active")).toHaveText("0%");
  await expect(internationalRow.locator('[data-medical-quick-participation="100"]')).toBeDisabled();
  await expect(futureInjuryRow.locator(".medical-squad-availability-badge")).toHaveText("Injured");
  await expect(futureInjuryRow.locator(".medical-quick-rec-button.is-active")).toHaveText("0%");
  await expect(futureInjuryRow.locator('[data-medical-quick-participation="100"]')).toBeEnabled();
  await expect(availableRow.locator('[data-medical-quick-participation="100"]')).toBeEnabled();
  await expect(page.locator(".medical-bulk-panel")).toHaveCount(0);
  await expect(page.locator("[data-medical-bulk-toggle]")).toHaveCount(0);
  await expect(page.locator("[data-medical-bulk-menu-toggle]")).toHaveCount(0);

  await availableRow.locator('[data-medical-quick-participation="75"]').click();
  await futureInjuryRow.locator('[data-medical-quick-participation="50"]').click();

  await expect
    .poll(() =>
      page.evaluate((storageKey) => {
        const state = JSON.parse(window.localStorage.getItem(storageKey) || "{}");
        const internationalRecords = (state.records || []).filter((record) => record.playerId === "qa-international");
        const futureInjuryRecords = (state.records || []).filter((record) => record.playerId === "qa-future-injury");
        const availableRecords = (state.records || []).filter((record) => record.playerId === "qa-available-training");
        return {
          internationalCount: internationalRecords.length,
          internationalParticipation: internationalRecords[0]?.participation,
          futureInjuryCount: futureInjuryRecords.length,
          futureInjuryParticipation: futureInjuryRecords[0]?.participation,
          availableCount: availableRecords.length,
          availableParticipation: availableRecords[0]?.participation,
        };
      }, medicalKey)
    )
    .toEqual({
      internationalCount: 1,
      internationalParticipation: 100,
      futureInjuryCount: 1,
      futureInjuryParticipation: 50,
      availableCount: 1,
      availableParticipation: 75,
    });
});

test("Medical metrics use current-month and planned-session averages", async ({ page }) => {
  await page.addInitScript(({ storageKey, scheduleStorageKey, playerProfilesStorageKey }) => {
    const fixedNow = new Date("2026-05-15T12:00:00Z").valueOf();
    const NativeDate = Date;
    class FixedDate extends NativeDate {
      constructor(...args) {
        super(...(args.length ? args : [fixedNow]));
      }

      static now() {
        return fixedNow;
      }
    }
    FixedDate.UTC = NativeDate.UTC;
    FixedDate.parse = NativeDate.parse;
    window.Date = FixedDate;
    window.localStorage.setItem(
      storageKey,
      JSON.stringify({
        selectedDate: "2026-05-14",
        selectedPlayerId: "qa-player",
        rosterVersion: "qa-medical-average-v1",
        players: [{ id: "qa-player", name: "QA Player", position: "Forward", rosterOrder: 1 }],
        records: [
          { id: "month-start", playerId: "qa-player", date: "2026-05-01", participation: 10, createdAt: "2026-05-01T08:00:00.000Z" },
          { id: "trailing-start", playerId: "qa-player", date: "2026-05-08", participation: 25, createdAt: "2026-05-08T08:00:00.000Z" },
          { id: "selected-day", playerId: "qa-player", date: "2026-05-14", participation: 50, createdAt: "2026-05-14T08:00:00.000Z" },
          { id: "today", playerId: "qa-player", date: "2026-05-15", participation: 75, createdAt: "2026-05-15T08:00:00.000Z" },
          { id: "future", playerId: "qa-player", date: "2026-05-20", participation: 100, createdAt: "2026-05-20T08:00:00.000Z" },
        ],
        injuryPlans: [],
      })
    );
    window.localStorage.setItem(
      playerProfilesStorageKey,
      JSON.stringify({
        rosterVersion: "qa-medical-average-v1",
        schemaVersion: 3,
        selectedPlayerId: "qa-player",
        players: [
          { id: "qa-player", name: "QA Player", position: "Forward", rosterType: "squad", countsInSquad: true, rosterOrder: 1 },
        ],
        removedPlayerIds: [],
      })
    );
    window.localStorage.setItem(
      scheduleStorageKey,
      JSON.stringify({
        selectedYear: 2026,
        selectedMonthIndex: 4,
        selectedDate: "2026-05-14",
        viewMode: "month",
        overviewSpan: 6,
        importVersion: "qa-medical-average-schedule-v1",
        events: [
          { id: "qa-medical-month-1", date: "2026-05-01", type: "training", title: "Training" },
          { id: "qa-medical-trailing-1", date: "2026-05-08", type: "training", title: "Training" },
          { id: "qa-medical-trailing-2", date: "2026-05-14", type: "training", title: "Training" },
          { id: "qa-medical-today", date: "2026-05-15", type: "training", title: "Training" },
          { id: "qa-medical-future", date: "2026-05-20", type: "training", title: "Training" },
        ],
      })
    );
  }, { storageKey: medicalKey, scheduleStorageKey: scheduleKey, playerProfilesStorageKey: playerProfilesKey });

  await bootApp(page);
  await openWorkspace(page, "medical-team");

  await expect(page.locator(".medical-availability-workspace .medical-metrics-grid")).toHaveCount(0);
  await page.locator('[data-medical-ops-tab="history"]').click();
  await expect(page.locator("[data-medical-reports-workspace]")).toBeVisible();

  const metricCards = page.locator("[data-medical-reports-workspace] .medical-metric-card");
  const reportDate = page.getByLabel("Report date", { exact: true });
  await expect(reportDate).toHaveValue("2026-05-15");
  await expect(metricCards.filter({ hasText: "5-session average" })).toContainText("63%");
  await reportDate.fill("2026-05-14");
  await expect(metricCards.filter({ hasText: "Month average" })).toContainText("40%");
  await expect(metricCards.filter({ hasText: "Month average" })).not.toContainText("filled");
  await expect(metricCards.filter({ hasText: "5-session average" })).toContainText("38%");
  await expect(metricCards.filter({ hasText: "5-session average" })).toContainText("planned sessions");
  await expect(page.locator(".medical-availability-workspace .medical-huddle")).toHaveCount(0);
  await expect(page.locator(".medical-availability-workspace .medical-coach-handover")).toHaveCount(0);
  await expect(page.locator('[data-medical-ops-tab="overview"]')).toHaveCount(0);
});

test("Medical availability hides bulk controls while quick recommendations remain active", async ({ page }) => {
  await page.addInitScript(({ storageKey, playerProfilesStorageKey, playerProfilesState }) => {
    const fixedNow = new Date("2026-05-15T12:00:00Z").valueOf();
    const NativeDate = Date;
    class FixedDate extends NativeDate {
      constructor(...args) {
        super(...(args.length ? args : [fixedNow]));
      }

      static now() {
        return fixedNow;
      }
    }
    FixedDate.UTC = NativeDate.UTC;
    FixedDate.parse = NativeDate.parse;
    window.Date = FixedDate;
    window.localStorage.setItem(playerProfilesStorageKey, JSON.stringify(playerProfilesState));
    window.localStorage.setItem(
      storageKey,
      JSON.stringify({
        selectedDate: "2026-05-15",
        selectedPlayerId: "bulk-one",
        rosterVersion: "qa-medical-bulk-v1",
        players: [
          { id: "bulk-one", name: "Bulk One", position: "Forward", rosterOrder: 1 },
          { id: "bulk-two", name: "Bulk Two", position: "Midfielder", rosterOrder: 2 },
        ],
        records: [
          { id: "existing-today", playerId: "bulk-one", date: "2026-05-15", participation: 100, createdAt: "2026-05-15T08:00:00.000Z" },
        ],
        injuryPlans: [],
      })
    );
  }, {
    storageKey: medicalKey,
    playerProfilesStorageKey: playerProfilesKey,
    playerProfilesState: createQaPlayerProfilesState(
      [
        { id: "bulk-one", name: "Bulk One", position: "Forward", rosterOrder: 1 },
        { id: "bulk-two", name: "Bulk Two", position: "Midfielder", rosterOrder: 2 },
      ],
      { rosterVersion: "qa-medical-bulk-v1", selectedPlayerId: "bulk-one" }
    ),
  });

  await bootApp(page);
  await openWorkspace(page, "medical-team");

  await expect(page.locator(".medical-bulk-panel")).toHaveCount(0);
  await expect(page.locator("[data-medical-bulk-menu-toggle]")).toHaveCount(0);
  await expect(page.locator("[data-medical-bulk-toggle]")).toHaveCount(0);
  await expect(page.locator("#medicalBulkRecommendationForm")).toHaveCount(0);
  await expect
    .poll(() =>
      page.evaluate(() =>
        Array.from(document.querySelector(".medical-position-group .medical-roster-list-head")?.children || []).map((element) =>
          element.textContent?.trim()
        )
      )
    )
    .toEqual(["Player", "Quick Recommendation"]);

  await page.locator('[data-medical-roster-row="bulk-two"] [data-medical-quick-participation="25"]').click();

  await expect
    .poll(() =>
      page.evaluate((storageKey) => {
        const state = JSON.parse(window.localStorage.getItem(storageKey) || "{}");
        return (state.records || [])
          .filter((record) => record.date === "2026-05-15" && !record.archivedAt)
          .map((record) => `${record.playerId}:${record.participation}`)
          .sort();
      }, medicalKey)
    )
    .toEqual(["bulk-one:100", "bulk-two:25"]);

  await page.locator('[data-medical-roster-row="bulk-two"] [data-medical-quick-participation="25"]').click();

  await expect
    .poll(() =>
      page.evaluate((storageKey) => {
        const state = JSON.parse(window.localStorage.getItem(storageKey) || "{}");
        return (state.records || [])
          .filter((record) => record.date === "2026-05-15" && !record.archivedAt)
          .map((record) => `${record.playerId}:${record.participation}`)
          .sort();
      }, medicalKey)
    )
    .toEqual(["bulk-one:100", "bulk-two:25"]);

  await page.locator('[data-medical-roster-row="bulk-two"] [data-medical-quick-clear]').click();

  await expect
    .poll(() =>
      page.evaluate((storageKey) => {
        const state = JSON.parse(window.localStorage.getItem(storageKey) || "{}");
        return {
          activeRecords: (state.records || [])
            .filter((record) => record.date === "2026-05-15" && !record.archivedAt)
            .map((record) => `${record.playerId}:${record.participation}`)
            .sort(),
          archivedBulkTwo: (state.records || []).some((record) =>
            record.playerId === "bulk-two" && record.date === "2026-05-15" && Boolean(record.archivedAt)
          ),
        };
      }, medicalKey)
    )
    .toEqual({ activeRecords: ["bulk-one:100"], archivedBulkTwo: true });
});

test("Medical recommendations use match context and lock non-activity days", async ({ page }) => {
  await page.addInitScript(({ medicalStorageKey, playerProfilesStorageKey, scheduleStorageKey }) => {
    const fixedNow = new Date("2026-05-16T12:00:00Z").valueOf();
    const NativeDate = Date;
    class FixedDate extends NativeDate {
      constructor(...args) {
        super(...(args.length ? args : [fixedNow]));
      }

      static now() {
        return fixedNow;
      }
    }
    FixedDate.UTC = NativeDate.UTC;
    FixedDate.parse = NativeDate.parse;
    window.Date = FixedDate;
    window.localStorage.setItem(
      scheduleStorageKey,
      JSON.stringify({
        selectedYear: 2026,
        selectedMonthIndex: 4,
        selectedDate: "2026-05-16",
        viewMode: "month",
        overviewSpan: 6,
        visibleEventTypes: ["training", "match", "meeting", "travel", "recovery", "off"],
        importVersion: "qa-medical-activity-context-v1",
        events: [
          { id: "qa-training", date: "2026-05-15", time: "10:00", type: "training", title: "Training", note: "" },
          { id: "qa-match", date: "2026-05-16", time: "18:30", type: "match", title: "QA Match Day", note: "" },
          { id: "qa-off", date: "2026-05-17", time: "", type: "off", title: "Squad Off", note: "" },
          { id: "qa-training-travel", date: "2026-05-18", time: "10:00", type: "travel", title: "Training + Departure", note: "Travel after training" },
        ],
      })
    );
    const players = [
      {
        id: "qa-match-player",
        name: "QA Match Player",
        position: "Forward",
        rosterType: "squad",
        countsInSquad: true,
        rosterOrder: 1,
      },
    ];
    window.localStorage.setItem(
      playerProfilesStorageKey,
      JSON.stringify({
        rosterVersion: "qa-medical-activity-context-v1",
        schemaVersion: 3,
        selectedPlayerId: "qa-match-player",
        players,
        removedPlayerIds: [],
      })
    );
    window.localStorage.setItem(
      medicalStorageKey,
      JSON.stringify({
        selectedDate: "2026-05-16",
        selectedPlayerId: "qa-match-player",
        rosterVersion: "qa-medical-activity-context-v1",
        players,
        records: [],
        injuryPlans: [],
      })
    );
  }, { medicalStorageKey: medicalKey, playerProfilesStorageKey: playerProfilesKey, scheduleStorageKey: scheduleKey });

  await bootApp(page);
  await openWorkspace(page, "medical-team");

  await expect(page.locator("[data-medical-activity-context]")).toContainText("Match Recommendation");
  await expect(page.locator("[data-medical-activity-context]")).toBeHidden();
  const playerRow = page.locator('[data-medical-roster-row="qa-match-player"]');
  await playerRow.locator('[data-medical-quick-participation="100"]').click();
  await expect
    .poll(() =>
      page.evaluate((storageKey) => {
        const state = JSON.parse(window.localStorage.getItem(storageKey) || "{}");
        const record = (state.records || []).find((entry) => entry.playerId === "qa-match-player" && entry.date === "2026-05-16");
        return record ? `${record.participation}:${record.rtpPhase}` : "";
      }, medicalKey)
    )
    .toBe("100:match-available");
  await expect(playerRow).toHaveClass(/medical-tone-full/);
  await expect(playerRow).not.toHaveClass(/medical-tone-monitor/);
  await expect(playerRow.locator(".medical-roster-current-cell")).toHaveCount(0);
  await expect(playerRow.locator(".medical-roster-window-cell")).toHaveCount(0);
  await expect(playerRow).not.toContainText("Full Training");
  await expect(page.locator('[data-medical-ops-tab="overview"]')).toHaveCount(0);
  await expect(playerRow).toBeVisible();

  await playerRow.locator(".medical-roster-player-cell").click();
  await expect(page.locator(".medical-modal-current")).toContainText("Match Available");
  await expect(page.locator(".medical-modal-close")).toHaveText("");
  await expect(page.locator(".medical-modal-close")).toHaveAttribute("aria-label", "Close recommendation");
  const modalTabs = page.locator(".medical-modal-tabs");
  await expect(modalTabs.getByRole("tab", { name: "Overview" })).toHaveAttribute("aria-selected", "true");
  await expect(modalTabs.getByRole("tab", { name: "Medical Profile" })).toBeVisible();
  await expect(modalTabs.getByRole("tab", { name: "Medical Plan" })).toBeVisible();
  await expect(page.locator("[data-medical-recommendation-preview]")).toHaveText("100% / Match Available");
  await expect(page.locator(".medical-modal-card #medicalPlayerProfileForm")).toHaveCount(0);
  await expect(page.locator(".medical-modal-card")).not.toContainText("Save profile");
  await modalTabs.getByRole("tab", { name: "Medical Profile" }).click();
  await expect(modalTabs.getByRole("tab", { name: "Medical Profile" })).toHaveAttribute("aria-selected", "true");
  const profile = page.locator(".medical-modal-body-profile .medical-profile-summary-card");
  await expect(profile).toHaveAccessibleName("Medical Profile");
  await expect(profile.locator(".medical-profile-summary-grid:first-child")).toBeVisible();
  await expect(page.locator(".medical-modal-body-profile")).toContainText("Medical Log");
  await expect(page.locator("[data-medical-recommendation-preview]")).toHaveCount(0);
  await modalTabs.getByRole("tab", { name: "Medical Plan" }).click();
  await expect(modalTabs.getByRole("tab", { name: "Medical Plan" })).toHaveAttribute("aria-selected", "true");
  await expect(page.locator(".medical-modal-body-plan")).toContainText("Medical Plan");
  await expect(page.locator(".medical-modal-body-plan")).toContainText("Clearance Checklist");
  await expect(page.locator(".medical-modal-body-plan")).toContainText("Medical Plans");
  await modalTabs.getByRole("tab", { name: "Overview" }).click();
  await expect(page.locator("[data-medical-recommendation-preview]")).toHaveText("100% / Match Available");
  await page.locator(".medical-modal-close").click();

  await page.locator("[data-medical-date-picker]").evaluate((input) => {
    input.value = "2026-05-17";
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await expect(page.locator("[data-medical-activity-context]")).toContainText("No Team Recommendation");
  await expect(page.locator('[data-medical-roster-row="qa-match-player"] [data-medical-quick-participation="100"]')).toBeDisabled();
  await expect(page.locator(".medical-bulk-panel")).toHaveCount(0);
  await expect(page.locator("#medicalBulkRecommendationForm")).toHaveCount(0);

  await page.locator('[data-medical-roster-row="qa-match-player"] .medical-roster-player-cell').click();
  await expect(page.locator(".medical-activity-lock")).toContainText("No scheduled training or match");
  await expect(page.locator('#medicalRecommendationForm button[type="submit"]')).toBeDisabled();
  await page.locator(".medical-modal-close").click();

  await page.locator("[data-medical-date-picker]").evaluate((input) => {
    input.value = "2026-05-18";
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await expect(page.locator("[data-medical-activity-context]")).toContainText("Training Recommendation");
  await expect(page.locator("[data-medical-activity-context]")).toContainText("Training + Departure");
  await expect(page.locator('[data-medical-roster-row="qa-match-player"] [data-medical-quick-participation="100"]')).toBeEnabled();
  await page.locator('[data-medical-roster-row="qa-match-player"] [data-medical-quick-participation="100"]').click();
  await expect
    .poll(() =>
      page.evaluate((storageKey) => {
        const state = JSON.parse(window.localStorage.getItem(storageKey) || "{}");
        const record = (state.records || []).find((entry) => entry.playerId === "qa-match-player" && entry.date === "2026-05-18");
        return record ? `${record.participation}:${record.rtpPhase}` : "";
      }, medicalKey)
    )
    .toBe("100:full-training");
});

test("Medical roster overview groups by position and supports row quick recommendations", async ({ page }) => {
  await page.addInitScript(({ storageKey, playerProfilesStorageKey, playerProfilesState }) => {
    window.localStorage.setItem(playerProfilesStorageKey, JSON.stringify(playerProfilesState));
    window.localStorage.setItem(
      storageKey,
      JSON.stringify({
        selectedDate: "2026-05-15",
        selectedPlayerId: "qa-gk",
        rosterVersion: "qa-medical-roster-overview-v1",
        players: [
          { id: "qa-def", name: "QA Defender", position: "Defender", rosterOrder: 2 },
          { id: "qa-gk", name: "QA Goalkeeper", position: "Goalkeeper", rosterOrder: 1 },
          { id: "qa-mid", name: "QA Midfielder", position: "Midfielder", rosterOrder: 3 },
          { id: "qa-fwd", name: "QA Forward Alias", position: "F", primaryRole: "ST", roleGroup: "forward", rosterOrder: 4 },
        ],
        records: [],
        injuryPlans: [],
      })
    );
  }, {
    storageKey: medicalKey,
    playerProfilesStorageKey: playerProfilesKey,
    playerProfilesState: createQaPlayerProfilesState(
      [
        { id: "qa-def", name: "QA Defender", position: "Defender", rosterOrder: 2 },
        { id: "qa-gk", name: "QA Goalkeeper", position: "Goalkeeper", rosterOrder: 1 },
        { id: "qa-mid", name: "QA Midfielder", position: "Midfielder", rosterOrder: 3 },
        { id: "qa-fwd", name: "QA Forward Alias", position: "F", primaryRole: "ST", roleGroup: "forward", rosterOrder: 4 },
      ],
      { rosterVersion: "qa-medical-roster-overview-v1", selectedPlayerId: "qa-gk" }
    ),
  });

  await bootApp(page);
  await openWorkspace(page, "medical-team");

  const positionGroups = page.locator(".medical-position-group");
  await expect(positionGroups.first()).toContainText("Goalkeeper");
  await expect(positionGroups.nth(1)).toContainText("Defender");
  await expect(positionGroups.nth(2)).toContainText("Midfielder");
  await expect(positionGroups.nth(3)).toContainText("Forward");
  await expect
    .poll(() =>
      page.evaluate(() =>
        Array.from(document.querySelectorAll(".medical-position-group-head strong")).map((element) =>
          element.textContent?.trim()
        )
      )
    )
    .toEqual(["Goalkeeper", "Defender", "Midfielder", "Forward"]);
  await expect
    .poll(() =>
      page.evaluate(() => {
        const bulkPanel = document.querySelector(".medical-bulk-panel");
        const commandBoard = document.querySelector(".medical-roster-panel > .medical-command-board");
        const positionOverview = document.querySelector(".medical-position-overview");
        if (!positionOverview) return "";
        const noCommandBoard = !commandBoard;
        return noCommandBoard && !bulkPanel ? "direct-list" : "wrong-order";
      })
    )
    .toBe("direct-list");
  await expect
    .poll(() =>
      page.evaluate(() =>
        Array.from(document.querySelector(".medical-position-group .medical-roster-list-head")?.children || []).map((element) =>
          element.textContent?.trim()
        )
      )
    )
    .toEqual(["Player", "Quick Recommendation"]);

  const searchInput = page.locator("[data-medical-roster-search]");
  await searchInput.click();
  await page.keyboard.type("Goal");
  await expect(searchInput).toHaveValue("Goal");
  await expect
    .poll(() => page.evaluate(() => document.activeElement?.matches("[data-medical-roster-search]") ?? false))
    .toBe(true);
  await expect(page.locator('[data-medical-roster-row="qa-gk"]')).toBeVisible();
  await expect(page.locator('[data-medical-roster-row="qa-def"]')).toHaveCount(0);

  const goalkeeperRow = page.locator('[data-medical-roster-row="qa-gk"]');
  await expect(goalkeeperRow).toBeVisible();
  await expect(goalkeeperRow.locator(".medical-quick-rec-button")).toHaveCount(6);
  await goalkeeperRow.locator('[data-medical-quick-participation="25"]').click();

  await expect
    .poll(() =>
      page.evaluate((storageKey) => {
        const state = JSON.parse(window.localStorage.getItem(storageKey) || "{}");
        const record = (state.records || []).find((entry) => entry.playerId === "qa-gk" && entry.date === "2026-05-15");
        return record ? `${record.participation}:${record.rtpPhase}` : "";
      }, medicalKey)
    )
    .toBe("25:rehab");
});

test("Medical operations board integrates squad flags into Cases and keeps Inbox separate", async ({ page }) => {
  // Keep active-plan assertions independent of the runner's timezone and wall clock.
  await page.clock.setFixedTime(new Date("2026-08-25T16:00:00.000Z"));
  await page.addInitScript(({ storageKey, playerProfilesStorageKey }) => {
    const players = [
      { id: "qa-risk", name: "QA Risk Player", position: "Forward", rosterType: "squad", countsInSquad: true, rosterOrder: 1 },
      { id: "qa-clear", name: "QA Clear Player", position: "Midfielder", rosterType: "squad", countsInSquad: true, rosterOrder: 2 },
      { id: "qa-long-term", name: "QA Long Term ACL", position: "Defender", rosterType: "squad", countsInSquad: true, rosterOrder: 3 },
      { id: "qa-guest-risk", name: "QA Guest Risk", position: "Forward", rosterType: "guest", countsInSquad: false, rosterOrder: 4 },
    ];
    window.localStorage.setItem(
      playerProfilesStorageKey,
      JSON.stringify({
        rosterVersion: "qa-medical-ops-v1",
        schemaVersion: 3,
        selectedPlayerId: "qa-risk",
        players,
        removedPlayerIds: [],
      })
    );
    window.localStorage.setItem(
      storageKey,
      JSON.stringify({
        selectedDate: "2026-05-15",
        selectedPlayerId: "qa-risk",
        rosterVersion: "qa-medical-ops-v1",
        players,
        records: [
          {
            id: "qa-risk-record",
            playerId: "qa-risk",
            date: "2026-05-15",
            status: "modified",
            participation: 75,
            actualParticipation: 100,
            rtpPhase: "modified-team",
            createdAt: "2026-05-15T08:00:00.000Z",
          },
          {
            id: "qa-clear-record",
            playerId: "qa-clear",
            date: "2026-05-15",
            status: "full",
            participation: 100,
            actualParticipation: 100,
            rtpPhase: "full-training",
            createdAt: "2026-05-15T08:05:00.000Z",
          },
          {
            id: "qa-guest-risk-record",
            playerId: "qa-guest-risk",
            date: "2026-05-15",
            status: "unavailable",
            participation: 0,
            actualParticipation: "not-logged",
            rtpPhase: "medical-restriction",
            createdAt: "2026-05-15T08:06:00.000Z",
          },
        ],
        injuryPlans: [
          {
            id: "qa-active-case",
            playerId: "qa-risk",
            injuryType: "ACL injury",
            bodyArea: "Knee",
            startDate: "2026-05-01",
            endDate: "2026-08-31",
            duration: 4,
            durationUnit: "months",
            status: "modified",
            participation: 75,
            reviewDate: "2026-05-14",
            rtpPhase: "modified-team",
            phase: "Modified team integration",
            clearance: { doctor: false, physio: true, performance: false },
            gates: {
              strength: "monitor",
              gpsLoad: "pending",
              painResponse: "pass",
              wellness: "pass",
              psychologicalReadiness: "pending",
            },
            createdAt: "2026-05-01T08:00:00.000Z",
          },
          {
            id: "qa-long-term-case",
            playerId: "qa-long-term",
            injuryType: "ACL injury",
            bodyArea: "Knee",
            startDate: "2026-05-01",
            endDate: "2026-09-30",
            duration: 5,
            durationUnit: "months",
            status: "unavailable",
            participation: 0,
            reviewDate: "2026-07-15",
            rtpPhase: "medical-restriction",
            phase: "Protected rehab",
            clearance: { doctor: false, physio: false, performance: false },
            gates: {
              strength: "pending",
              gpsLoad: "pending",
              painResponse: "pending",
              wellness: "pending",
              psychologicalReadiness: "pending",
            },
            createdAt: "2026-05-01T08:10:00.000Z",
          },
        ],
      })
    );
  }, { storageKey: medicalKey, playerProfilesStorageKey: playerProfilesKey });

  await bootApp(page);
  await openWorkspace(page, "medical-team");

  const operationsMenu = page.locator("[data-medical-ops-top-menu]");
  await expect(operationsMenu).toBeVisible();
  await expect(operationsMenu).not.toContainText("Intelligence Board");
  await expect(operationsMenu.locator("[data-medical-ops-tab]")).toHaveText(["Availability", "Inbox", "Cases", "Rehab", "Reports", "History"]);
  await expect(operationsMenu.locator('[data-medical-ops-tab="overview"]')).toHaveCount(0);
  await expect(operationsMenu.locator('[data-medical-ops-tab="availability"]')).toHaveText("Availability");
  await expect(operationsMenu.locator('[data-medical-ops-tab="programs"]')).toHaveText("Rehab");
  await expect(page.locator(".medical-submenu")).toHaveCount(0);
  await expect(operationsMenu.locator('[data-medical-ops-tab="availability"]')).toHaveClass(/is-active/);
  await expect(page.locator("[data-medical-availability-workspace]")).toBeVisible();
  await expect(page.locator(".medical-position-overview")).toBeVisible();
  await expect(page.locator("[data-medical-operations-system]")).toHaveCount(0);
  const menuPlacement = await page.evaluate(() => {
    const menu = document.querySelector("[data-medical-ops-top-menu]");
    const firstTab = menu?.querySelector("[data-medical-ops-tab]");
    const availabilityWorkspace = document.querySelector("[data-medical-availability-workspace]");
    return {
      menuTop: menu?.getBoundingClientRect().top ?? 0,
      menuLeft: menu?.getBoundingClientRect().left ?? 0,
      firstTabLeft: firstTab?.getBoundingClientRect().left ?? 0,
      workspaceTop: availabilityWorkspace?.getBoundingClientRect().top ?? 0,
    };
  });
  expect(menuPlacement.menuTop).toBeLessThan(menuPlacement.workspaceTop);
  expect(menuPlacement.firstTabLeft - menuPlacement.menuLeft).toBeLessThan(20);

  await operationsMenu.locator('[data-medical-ops-tab="cases"]').click();
  const operations = page.locator("[data-medical-operations-system]");
  await expect(operations).toBeVisible();
  await expect(operations.locator("[data-medical-ops-tab]")).toHaveCount(0);
  await expect(page.locator("[data-medical-availability-workspace]")).toHaveCount(0);
  await expect(operations).toContainText("ACL injury");
  const activeCaseBoard = operations.locator(".medical-ops-cases-table");
  await expect(activeCaseBoard).toContainText("QA Long Term ACL");
  await expect(activeCaseBoard.locator('[data-medical-select-player="qa-long-term"]')).toContainText("ACL injury");

  await operationsMenu.locator('[data-medical-ops-tab="availability"]').click();
  await expect(operationsMenu.locator('[data-medical-ops-tab="availability"]')).toHaveClass(/is-active/);
  await expect(page.locator("[data-medical-availability-workspace]")).toBeVisible();
  await expect(page.locator(".medical-position-overview")).toBeVisible();
  await expect(page.locator("[data-medical-operations-system]")).toHaveCount(0);

  await operationsMenu.locator('[data-medical-ops-tab="signals"]').click();
  await expect(operations.locator('[data-medical-wellness-team="inbox"]')).toHaveCount(1);
  await expect(operations).not.toContainText("Squad review");
  await expect(operations).not.toContainText("QA Risk Player");

  await operationsMenu.locator('[data-medical-ops-tab="cases"]').click();
  const flagged = activeCaseBoard.locator('[data-rehab-filters~="attention"]');
  await expect(flagged).toHaveCount(2);
  await expect(flagged.filter({ hasText: "QA Risk Player" })).toContainText("75% recommendation");
  await expect(activeCaseBoard).not.toContainText("Actual exceeded recommendation");
  await expect(activeCaseBoard).not.toContainText("QA Clear Player");
  await expect(activeCaseBoard).not.toContainText("QA Guest Risk");
  await expect(operations).toContainText("Review overdue");
  const signOff = activeCaseBoard.locator(".medical-case-item").filter({ hasText: "QA Risk Player" })
    .locator(".case-meter").filter({ hasText: "Sign-offs" });
  await expect(signOff.locator("strong")).toHaveText("1/3");
  await expect(signOff.locator("i.is-pass")).toHaveCount(1);
  // Cases and Rehab must open the same plan's review. Criteria live in the player dialog.
  const followUp = activeCaseBoard.getByRole("button", { name: "Edit review date, 15 Jul 2026 for QA Long Term ACL: ACL injury" });
  await expect(followUp).toBeVisible();
  await expect(followUp).toHaveAttribute("data-medical-edit-injury-plan", "qa-long-term-case");
  await expect(followUp).toHaveAttribute("data-medical-rtp-focus", "review-date");
  await activeCaseBoard.locator('[data-medical-open-program-detail="qa-long-term-case"]').click();
  await expect(page.locator('[data-medical-rehab-program-panel="qa-long-term-case"]')).toBeVisible();
  await page.locator("[data-medical-programs-back]").click();

  await operationsMenu.locator('[data-medical-ops-tab="programs"]').click();
  const programsLayout = operations.locator(".medical-programs-layout");
  await expect(programsLayout).toBeVisible();
  await expect(programsLayout).toHaveAttribute("data-medical-program-view", "list");
  await expect(operations.locator(".medical-program-list-panel")).toContainText("QA Long Term ACL");
  await expect(operations.locator(".medical-program-board-card")).toBeHidden();
  await operations.locator('[data-medical-select-board-plan="qa-long-term-case"]').click();
  await expect(programsLayout).toHaveAttribute("data-medical-program-view", "detail");
  await expect(operations.locator(".medical-program-list-panel")).toBeHidden();
  await expect(operations.locator(".medical-program-board-card")).toBeVisible();
  await expect(operations.locator(".medical-program-board-card")).toContainText("Medical RTP program");
  await expect(operations.locator(".medical-program-board-card")).toContainText("Individual rehab program");
  const selectedRehab = operations.locator('[data-medical-rehab-program-panel="qa-long-term-case"]');
  const decisions = selectedRehab.getByRole("region", { name: "Clinical program decisions" });
  const review = decisions.getByRole("button", { name: "Review due 15 Jul 2026", exact: true });
  await expect(review).toBeVisible();
  await expect(review).toHaveAttribute("data-medical-edit-injury-plan", "qa-long-term-case");
  await expect(review).toHaveAttribute("data-medical-rtp-focus", "review-date");
  const fieldBoard = selectedRehab.getByRole("region", { name: "Field board for QA Long Term ACL" });
  await expect(fieldBoard.getByRole("button", { name: "Preview field board for QA Long Term ACL" })).toBeVisible();
  await expect(fieldBoard.getByRole("button", { name: "Edit field board for QA Long Term ACL" })).toBeVisible();
  await expect(operations.locator("[data-medical-board-plan-view]:visible")).toHaveCount(1);
  await operations.locator("[data-medical-programs-back]").click();
  await expect(programsLayout).toHaveAttribute("data-medical-program-view", "list");

  await operationsMenu.locator('[data-medical-ops-tab="history"]').click();
  await expect(operations).toContainText("Case opened");
  await expect(operations).toContainText("Recommendation");
  const historyTable = operations.locator(".medical-ops-history-table");
  const historyFilterForm = operations.locator("[data-medical-history-filter-form]");
  await expect(historyFilterForm).toBeVisible();
  await expect(historyFilterForm.locator("[data-medical-history-search]")).toBeVisible();
  await expect(historyFilterForm.locator("[data-medical-history-date-filter]")).toBeVisible();
  await expect(historyFilterForm.locator("[data-medical-history-player-filter]")).toBeVisible();
  await expect(historyTable).toContainText("QA Risk Player");
  await expect(historyTable).not.toContainText("QA Clear Player");
  await historyFilterForm.locator("[data-medical-history-search]").fill("long term");
  await historyFilterForm.locator(".medical-ops-history-search-button").click();
  await expect(historyTable).toContainText("QA Long Term ACL");
  await expect(historyTable).not.toContainText("QA Risk Player");
  await historyFilterForm.locator("[data-medical-history-search]").fill("");
  await historyFilterForm.locator(".medical-ops-history-search-button").click();
  await historyFilterForm.locator("[data-medical-history-date-filter]").selectOption("2026-05-15");
  await expect(historyTable).toContainText("Recommendation");
  await expect(historyTable).not.toContainText("Case opened");
  await historyFilterForm.locator("[data-medical-history-player-filter]").selectOption("qa-risk");
  await expect(historyTable).toContainText("QA Risk Player");
  await expect(historyTable).not.toContainText("QA Long Term ACL");

  await operationsMenu.locator('[data-medical-ops-tab="programs"]').click();
  await page.locator('[data-medical-subtab="rtp-library"]').click();
  await expect(operations.locator(".medical-rtp-library-hero")).toHaveCount(0);
  await expect(operations).not.toContainText("Medical-safe injury knowledge");
  await expect(operations).toContainText("Find an injury");
  await expect(operations.locator("[data-medical-open-rtp-guide-draft]")).toBeVisible();
  const guideDraftModal = operations.locator("[data-medical-rtp-guide-draft-modal]");
  await expect(guideDraftModal).toBeHidden();
  await operations.locator("[data-medical-open-rtp-guide-draft]").click();
  await expect(guideDraftModal).toBeVisible();
  await expect(guideDraftModal).toContainText("Create guide draft");
  await expect(guideDraftModal).toContainText("Copy guide template");
  await guideDraftModal.locator("[data-medical-close-rtp-guide-draft]").last().click();
  await expect(guideDraftModal).toBeHidden();
  const rtpTrigger = operations.locator('.medical-rtp-profile-trigger[data-medical-open-rtp-profile="hamstring-strain"]');
  await expect(rtpTrigger).toBeVisible();
  await expect(operations.locator("[data-medical-rtp-library-shown]")).toHaveText("24");
  await expect(operations.locator("[data-medical-rtp-library-more]")).toBeVisible();
  await operations.locator("[data-medical-rtp-library-more]").click();
  await expect(operations.locator("[data-medical-rtp-library-shown]")).toHaveText("48");
  const rtpModal = operations.locator("[data-medical-rtp-profile-modal]");
  await expect(rtpModal).toBeHidden();
  await rtpTrigger.click();
  await expect(rtpModal).toBeVisible();
  await expect(rtpModal.getByRole("region", { name: "At a glance" })).toBeVisible();
  await expect(rtpModal).toContainText("Evidence");
  await expect(rtpModal).toContainText("Next training step");
  await expect(rtpModal).toContainText("Exercise starters");
  await expect(rtpModal).not.toContainText("Gold Standard Template");
  await expect(rtpModal.locator('[data-medical-rtp-guide-group-panel="clinical"]')).toHaveAttribute("aria-description", "8 of 37 sections");
  await expect(rtpModal).toContainText("Reviewed");
  await expect(rtpModal).toContainText("To build a player program");
  await expect(rtpModal).toContainText("Knowledge only");
  await expect(rtpModal.locator("[data-medical-apply-rtp-starter]")).toHaveCount(0);
  const clinicalGroupButton = rtpModal.locator('[data-medical-rtp-guide-group="clinical"]');
  await clinicalGroupButton.click();
  await expect(clinicalGroupButton).toHaveAttribute("aria-pressed", "true");
  await expect(rtpModal.locator('[data-medical-rtp-guide-group-panel="clinical"]')).toBeVisible();
  await expect(rtpModal.locator('[data-medical-rtp-guide-group-panel="decision"]')).toBeHidden();
  await rtpModal.locator("[data-medical-close-rtp-profile]").last().click();
  await expect(rtpModal).toBeHidden();
  await expect(page.locator("[data-medical-availability-workspace]")).toHaveCount(0);

  await operationsMenu.locator('[data-medical-ops-tab="programs"]').click();
  await expect(operations.locator(".medical-rtp-case-workspace")).toHaveCount(0);
  await expect(operations.locator(".medical-rtp-case-linker")).toHaveCount(0);
  await expect(operations.locator(".medical-rtp-exercise-launcher")).toHaveCount(0);
  await expect(operations.locator(".medical-programs-resource-bar")).toBeVisible();
  const exerciseOverlay = operations.locator("[data-medical-rtp-exercise-overlay]");
  await expect(exerciseOverlay).toBeHidden();
  await operations.getByRole("button", { name: "Browse exercises", exact: true }).click();
  await expect(exerciseOverlay).toBeVisible();
  await expect(exerciseOverlay.locator("[data-medical-rtp-exercise]")).toHaveCount(72);
  await expect(exerciseOverlay.locator(".medical-exercise-media")).toHaveCount(46);
  await expect(exerciseOverlay.locator(".medical-exercise-media-empty")).toHaveCount(26);
  await expect(exerciseOverlay).not.toContainText("diagram placeholder");
  await exerciseOverlay.locator("[data-medical-rtp-exercise-close]").click();
  await expect(exerciseOverlay).toBeHidden();

  await operationsMenu.locator('[data-medical-ops-tab="season"]').click();
  await expect(operations.locator('[data-medical-wellness-team="checkins"]')).toHaveCount(1);
  await expect(operations).not.toContainText("Plan days by player");
  await operationsMenu.locator('[data-medical-ops-tab="history"]').click();
  await expect(historyFilterForm.locator("[data-medical-history-player-filter]")).toHaveValue("qa-risk");
  await operations.getByText("Squad summary", { exact: true }).click();
  await expect(operations.getByText("Plan days by player", { exact: true })).toBeVisible();
  await operations.locator(".medical-report-details summary").click();
  await expect(operations.getByText("Elapsed plan days", { exact: true })).toBeVisible();
  await expect(operations).toContainText("Major");
  await page.locator('[data-medical-subtab="recovery"]').click();
  await expect(page.locator('[data-medical-recovery-mode="full"]')).toContainText("No recovery copies on this device.");
  await expect(operations).toHaveCount(0);
  await expect(page.locator("[data-medical-availability-workspace]")).toHaveCount(0);
});

test("Medical availability list keeps participation states after overview removal", async ({ page }) => {
  await page.addInitScript(({ medicalStorageKey, playerProfilesStorageKey, scheduleStorageKey }) => {
    const players = [
      { id: "qa-positive-missing", name: "QA Positive Missing", position: "Forward", rosterType: "squad", countsInSquad: true, rosterOrder: 1 },
      { id: "qa-unavailable", name: "QA Unavailable", position: "Defender", rosterType: "squad", countsInSquad: true, rosterOrder: 2 },
      { id: "qa-not-set", name: "QA Not Set", position: "Midfielder", rosterType: "squad", countsInSquad: true, rosterOrder: 3 },
      { id: "qa-logged", name: "QA Logged", position: "Goalkeeper", rosterType: "squad", countsInSquad: true, rosterOrder: 4 },
    ];
    window.localStorage.setItem(
      scheduleStorageKey,
      JSON.stringify({
        selectedYear: 2026,
        selectedMonthIndex: 4,
        selectedDate: "2026-05-15",
        viewMode: "month",
        overviewSpan: 6,
        visibleEventTypes: ["training", "match", "meeting", "travel", "recovery", "off"],
        importVersion: "qa-medical-actual-missing-v1",
        events: [{ id: "qa-training", date: "2026-05-15", time: "10:00", type: "training", title: "Training", note: "" }],
      })
    );
    window.localStorage.setItem(
      playerProfilesStorageKey,
      JSON.stringify({
        rosterVersion: "qa-medical-actual-missing-v1",
        schemaVersion: 3,
        selectedPlayerId: "qa-positive-missing",
        players,
        removedPlayerIds: [],
      })
    );
    window.localStorage.setItem(
      medicalStorageKey,
      JSON.stringify({
        selectedDate: "2026-05-15",
        selectedPlayerId: "qa-positive-missing",
        rosterVersion: "qa-medical-actual-missing-v1",
        players,
        records: [
          {
            id: "qa-positive-missing-record",
            playerId: "qa-positive-missing",
            date: "2026-05-15",
            status: "modified",
            participation: 75,
            actualParticipation: "not-logged",
            rtpPhase: "modified-team",
            createdAt: "2026-05-15T08:00:00.000Z",
          },
          {
            id: "qa-unavailable-record",
            playerId: "qa-unavailable",
            date: "2026-05-15",
            status: "unavailable",
            participation: 0,
            actualParticipation: "not-logged",
            rtpPhase: "medical-restriction",
            createdAt: "2026-05-15T08:01:00.000Z",
          },
          {
            id: "qa-logged-record",
            playerId: "qa-logged",
            date: "2026-05-15",
            status: "full",
            participation: 100,
            actualParticipation: 100,
            rtpPhase: "full-training",
            createdAt: "2026-05-15T08:02:00.000Z",
          },
        ],
        injuryPlans: [],
      })
    );
  }, { medicalStorageKey: medicalKey, playerProfilesStorageKey: playerProfilesKey, scheduleStorageKey: scheduleKey });

  await bootApp(page);
  await openWorkspace(page, "medical-team");

  const operationsMenu = page.locator("[data-medical-ops-top-menu]");
  await expect(operationsMenu.locator('[data-medical-ops-tab="overview"]')).toHaveCount(0);
  await expect(operationsMenu.locator('[data-medical-ops-tab="availability"]')).toHaveClass(/is-active/);
  await expect(page.locator("[data-medical-availability-workspace]")).toBeVisible();
  await expect(page.locator(".medical-command-card").filter({ hasText: "Recommendation Queue" })).toHaveCount(0);
  await expect(page.locator("[data-medical-availability-workspace] .medical-metric-card")).toHaveCount(0);
  const expectParticipationStates = async () => {
    await expect(page.locator("[data-medical-date-picker]")).toHaveValue("2026-05-15");
    await expect(page.locator('[data-medical-roster-row="qa-positive-missing"] .medical-quick-rec-button.is-active')).toHaveText("75%");
    await expect(page.locator('[data-medical-roster-row="qa-unavailable"] .medical-quick-rec-button.is-active')).toHaveText("0%");
    await expect(page.locator('[data-medical-roster-row="qa-logged"] .medical-quick-rec-button.is-active')).toHaveText("100%");
    await expect(page.locator('[data-medical-roster-row="qa-not-set"] .medical-quick-rec-button.is-active')).toHaveCount(0);
  };
  await expectParticipationStates();
  const order = () => page.locator("[data-medical-roster-row]").evaluateAll(rows => rows.map(row => row.dataset.medicalRosterRow));
  const before = await order();
  const progress = page.locator("[data-medical-remaining]");
  const withoutRecord = before.filter(id => !["qa-positive-missing", "qa-unavailable", "qa-logged"].includes(id));
  expect(withoutRecord).toContain("qa-not-set");
  await expect(progress).toContainText(`3/${before.length} recommended`);
  const columns = await page.locator('[data-medical-quick-participation="25"]').evaluateAll(items =>
    items.map(item => Math.round(item.getBoundingClientRect().left)));
  expect(new Set(columns).size).toBe(1);
  await progress.click();
  expect(await order()).toEqual(withoutRecord);
  await progress.click();
  expect(await order()).toEqual(before);
  await expectParticipationStates();

  await operationsMenu.locator('[data-medical-ops-tab="history"]').click();
  const reports = page.locator("[data-medical-reports-workspace]");
  await expect(reports).toBeVisible();
  await reports.getByLabel("Report date").fill("2026-05-15");
  await expect(reports.locator("#medical-report-day-title")).toHaveText("Fri 15 May");
  const reportMetrics = reports.locator(".medical-metric-card");
  await expect(reportMetrics.filter({ hasText: "Full" }).locator("strong")).toHaveText("1");
  await expect(reportMetrics.filter({ hasText: "Modified" }).locator("strong")).toHaveText("1");
  await expect(reportMetrics.filter({ hasText: "Unavailable" }).locator("strong")).toHaveText("1");
  await expect(reportMetrics.filter({ hasText: "Not set" })).toContainText("no entry");

  await reports.locator("[data-medical-remaining]").click();
  expect(await order()).toEqual(withoutRecord);
  await progress.click();
  await expect(page.locator("[data-medical-availability-workspace]")).toBeVisible();
  await expectParticipationStates();
});

test("Squad removal keeps default roster players hidden after reload", async ({ page }) => {
  const removedPlayerId = "ncc-2026-ally-schlegel";
  await bootApp(page);
  await page.evaluate(() => {
    const store = window.platformAuthStore;
    const currentUser = store?.getCurrentUser?.();
    if (!store || !currentUser) return;
    const nextUser = { ...currentUser, role: "admin" };
    store.writeUsers([nextUser, ...store.getUsers().filter((user) => user.id !== nextUser.id)]);
    store.setCurrentUser(nextUser.id);
  });
  await openWorkspace(page, "player-profiles");

  const removedPlayerRow = page.locator(`[data-player-profile-select="${removedPlayerId}"]`);
  await expect(removedPlayerRow).toContainText("Ally Schlegel");
  await removedPlayerRow.click();
  await expect(page.locator(".squad-profile-modal")).toBeVisible();
  await page.locator('[data-player-profile-tab="history"]').click();
  await page.locator(`[data-player-profile-remove="${removedPlayerId}"]`).click();
  await confirmPlatformDialog(page, "Remove player?");

  await expect(page.locator(`[data-player-profile-select="${removedPlayerId}"]`)).toHaveCount(0);
  await expect
    .poll(() =>
      page.evaluate(
        ({ storageKey, playerId }) => {
          const state = JSON.parse(window.localStorage.getItem(storageKey) || "{}");
          return {
            isListed: Array.isArray(state.players) ? state.players.some((player) => player.id === playerId) : false,
            isTombstoned: Array.isArray(state.removedPlayerIds) ? state.removedPlayerIds.includes(playerId) : false,
          };
        },
        { storageKey: playerProfilesKey, playerId: removedPlayerId }
      )
    )
    .toMatchObject({ isListed: false, isTombstoned: true });

  await page.reload({ waitUntil: "domcontentloaded" });
  await waitForPlatformShell(page);
  await dismissDashboardModal(page);
  await openWorkspace(page, "player-profiles");
  await expect(page.locator(`[data-player-profile-select="${removedPlayerId}"]`)).toHaveCount(0);
});

test("Medical Room hides stale active players that were removed from Squad", async ({ page }) => {
  const removedPlayerId = "ncc-2026-cortnee-vine";
  await page.addInitScript(
    ({ profileStorageKey, medicalStorageKey, removedPlayerId }) => {
      const now = "2026-05-27T12:00:00.000Z";
      window.localStorage.setItem(
        profileStorageKey,
        JSON.stringify({
          rosterVersion: "qa-squad-removed-player-guard",
          schemaVersion: 3,
          selectedPlayerId: "",
          players: [],
          removedPlayerIds: [removedPlayerId],
          updatedAt: now,
        })
      );
      window.localStorage.setItem(
        medicalStorageKey,
        JSON.stringify({
          rosterVersion: "qa-medical-stale-removed-player",
          selectedDate: "2026-05-19",
          selectedPlayerId: removedPlayerId,
          players: [
            {
              id: removedPlayerId,
              name: "Cortnee Vine",
              number: "",
              position: "Forward",
              rosterType: "squad",
              countsInSquad: true,
              createdAt: now,
              updatedAt: now,
            },
          ],
          records: [
            {
              id: "qa-cortnee-stale-record",
              playerId: removedPlayerId,
              date: "2026-05-19",
              status: "full",
              participation: 100,
              // Keep standalone participation auto-close independent of the passive roster read.
              actualParticipation: 100,
              rtpPhase: "full-training",
              createdAt: now,
              updatedAt: now,
            },
          ],
          injuryPlans: [
            {
              id: "qa-cortnee-stale-plan",
              playerId: removedPlayerId,
              injuryType: "Old plan",
              bodyArea: "",
              startDate: "2026-05-19",
              endDate: "2026-05-26",
              duration: 1,
              durationUnit: "weeks",
              status: "unavailable",
              participation: 0,
              rtpPhase: "medical-restriction",
              createdAt: now,
              updatedAt: now,
            },
          ],
        })
      );
      // Compare durable bytes directly. The app may expose a filtered view via getItem.
      const read = Storage.prototype.getItem.bind(window.localStorage, medicalStorageKey);
      window.qaMedicalRoster = { initial: read(), read };
    },
    { profileStorageKey: playerProfilesKey, medicalStorageKey: medicalKey, removedPlayerId }
  );

  await bootApp(page);
  await page.evaluate(() => {
    const store = window.platformAuthStore;
    const currentUser = store?.getCurrentUser?.();
    if (!store || !currentUser) return;
    const nextUser = { ...currentUser, role: "admin" };
    store.writeUsers([nextUser, ...store.getUsers().filter((user) => user.id !== nextUser.id)]);
    store.setCurrentUser(nextUser.id);
  });
  await openWorkspace(page, "medical-team");

  await expect(page.locator(`[data-medical-roster-row="${removedPlayerId}"]`)).toHaveCount(0);
  await expect(page.locator("#medicalTeamWorkspace")).not.toContainText("Cortnee Vine");
  // Passive reads hide stale rows but do not issue an explicit clinical archive.
  await expect(page.locator("#medicalTeamWorkspace")).toBeVisible();
  const { initial, stored } = await page.evaluate(() => ({
    initial: window.qaMedicalRoster.initial, stored: window.qaMedicalRoster.read(),
  }));
  expect(initial).toContain("qa-cortnee-stale-record");
  expect(stored).toBe(initial);
});

test("Medical Room keeps current selection when another removed Squad player gets archived", async ({ page }) => {
  const removedPlayerId = "qa-removed-medical-player";
  const activePlayerId = "qa-active-medical-player";
  await page.addInitScript(
    ({ profileStorageKey, medicalStorageKey, removedPlayerId, activePlayerId }) => {
      const now = "2026-05-27T12:00:00.000Z";
      window.localStorage.setItem(
        profileStorageKey,
        JSON.stringify({
          rosterVersion: "qa-medical-selection-guard",
          schemaVersion: 3,
          selectedPlayerId: activePlayerId,
          players: [
            {
              id: activePlayerId,
              name: "QA Active Player",
              number: "8",
              position: "Midfielder",
              status: "available",
              rosterType: "squad",
              countsInSquad: true,
              createdAt: now,
              updatedAt: now,
            },
          ],
          removedPlayerIds: [removedPlayerId],
          updatedAt: now,
        })
      );
      window.localStorage.setItem(
        medicalStorageKey,
        JSON.stringify({
          rosterVersion: "qa-medical-selection-guard",
          selectedDate: "2026-05-19",
          selectedPlayerId: activePlayerId,
          players: [
            {
              id: activePlayerId,
              name: "QA Active Player",
              number: "8",
              position: "Midfielder",
              rosterType: "squad",
              countsInSquad: true,
              createdAt: now,
              updatedAt: now,
            },
            {
              id: removedPlayerId,
              name: "QA Removed Player",
              number: "17",
              position: "Forward",
              rosterType: "squad",
              countsInSquad: true,
              createdAt: now,
              updatedAt: now,
            },
          ],
          records: [],
          injuryPlans: [],
        })
      );
    },
    { profileStorageKey: playerProfilesKey, medicalStorageKey: medicalKey, removedPlayerId, activePlayerId }
  );

  await bootApp(page);
  await page.evaluate(() => {
    const store = window.platformAuthStore;
    const currentUser = store?.getCurrentUser?.();
    if (!store || !currentUser) return;
    const nextUser = { ...currentUser, role: "admin" };
    store.writeUsers([nextUser, ...store.getUsers().filter((user) => user.id !== nextUser.id)]);
    store.setCurrentUser(nextUser.id);
  });
  await openWorkspace(page, "medical-team");

  await expect(page.locator(`[data-medical-roster-row="${removedPlayerId}"]`)).toHaveCount(0);
  await expect(page.locator(`[data-medical-roster-row="${activePlayerId}"]`)).toContainText("QA Active Player");
  await expect
    .poll(() =>
      page.evaluate(
        ({ medicalStorageKey }) => JSON.parse(window.localStorage.getItem(medicalStorageKey) || "{}").selectedPlayerId,
        { medicalStorageKey: medicalKey }
      )
    )
    .toBe(activePlayerId);
});

test("Squad removal archives matching Medical player and removes planner availability", async ({ page }) => {
  const playerName = `QA Remove Everywhere ${Date.now()}`;
  const squadPlayerId = "qa-squad-remove-everywhere";
  const medicalPlayerId = "qa-medical-remove-everywhere";
  await seedQaSessionPlannerTrainingSession(page);
  await page.addInitScript(
    ({ profileStorageKey, medicalStorageKey, playerName, squadPlayerId, medicalPlayerId }) => {
      window.localStorage.setItem(
        profileStorageKey,
        JSON.stringify({
          rosterVersion: "qa-squad-remove-everywhere",
          schemaVersion: 3,
          selectedPlayerId: squadPlayerId,
          players: [
            {
              id: squadPlayerId,
              name: playerName,
              number: "77",
              position: "Forward",
              primaryRole: "ST",
              roleGroup: "forward",
              status: "available",
              squadStatus: "important",
              rosterType: "squad",
              countsInSquad: true,
              createdAt: "2026-05-27T12:00:00.000Z",
              updatedAt: "2026-05-27T12:00:00.000Z",
            },
          ],
          removedPlayerIds: [],
          updatedAt: "2026-05-27T12:00:00.000Z",
        })
      );
      window.localStorage.setItem(
        medicalStorageKey,
        JSON.stringify({
          rosterVersion: "qa-medical-remove-everywhere",
          selectedDate: "2026-05-19",
          selectedPlayerId: medicalPlayerId,
          players: [
            {
              id: medicalPlayerId,
              name: playerName,
              number: "77",
              position: "Forward",
              primaryRole: "ST",
              roleGroup: "forward",
              rosterType: "squad",
              countsInSquad: true,
              createdAt: "2026-05-27T12:00:00.000Z",
              updatedAt: "2026-05-27T12:00:00.000Z",
            },
          ],
          records: [
            {
              id: "qa-remove-medical-record",
              playerId: medicalPlayerId,
              date: "2026-05-19",
              status: "available",
              participation: 100,
              createdAt: "2026-05-27T12:00:00.000Z",
            },
          ],
          injuryPlans: [
            {
              id: "qa-remove-medical-plan",
              playerId: medicalPlayerId,
              startDate: "2026-05-19",
              endDate: "2026-05-26",
              duration: 1,
              durationUnit: "weeks",
              status: "active",
              participation: 50,
              createdAt: "2026-05-27T12:00:00.000Z",
            },
          ],
        })
      );
    },
    { profileStorageKey: playerProfilesKey, medicalStorageKey: medicalKey, playerName, squadPlayerId, medicalPlayerId }
  );
  await bootApp(page);
  await page.evaluate(() => {
    const store = window.platformAuthStore;
    const currentUser = store?.getCurrentUser?.();
    if (!store || !currentUser) return;
    const nextUser = { ...currentUser, role: "admin" };
    store.writeUsers([nextUser, ...store.getUsers().filter((user) => user.id !== nextUser.id)]);
    store.setCurrentUser(nextUser.id);
  });

  await openWorkspace(page, "player-profiles");
  await page.locator(`[data-player-profile-select="${squadPlayerId}"]`).click();
  await expect(page.locator(".squad-profile-modal")).toBeVisible();
  await page.locator('[data-player-profile-tab="history"]').click();
  await page.locator(`[data-player-profile-remove="${squadPlayerId}"]`).click();
  await confirmPlatformDialog(page, "Remove player?");
  await expect(page.locator(`[data-player-profile-select="${squadPlayerId}"]`)).toHaveCount(0);

  await expect
    .poll(() =>
      page.evaluate(
        ({ profileStorageKey, medicalStorageKey, squadPlayerId, medicalPlayerId }) => {
          const profileState = JSON.parse(window.localStorage.getItem(profileStorageKey) || "{}");
          const medicalState = JSON.parse(window.localStorage.getItem(medicalStorageKey) || "{}");
          const medicalPlayer = Array.isArray(medicalState.players)
            ? medicalState.players.find((player) => player.id === medicalPlayerId)
            : null;
          const medicalRecord = Array.isArray(medicalState.records)
            ? medicalState.records.find((record) => record.id === "qa-remove-medical-record")
            : null;
          const medicalPlan = Array.isArray(medicalState.injuryPlans)
            ? medicalState.injuryPlans.find((plan) => plan.id === "qa-remove-medical-plan")
            : null;
          return {
            profileListed: Array.isArray(profileState.players)
              ? profileState.players.some((player) => player.id === squadPlayerId)
              : false,
            profileTombstoned: Array.isArray(profileState.removedPlayerIds)
              ? profileState.removedPlayerIds.includes(squadPlayerId)
              : false,
            medicalArchived: Boolean(medicalPlayer?.archivedAt),
            medicalRecordArchived: Boolean(medicalRecord?.archivedAt),
            medicalPlanArchived: Boolean(medicalPlan?.archivedAt),
          };
        },
        { profileStorageKey: playerProfilesKey, medicalStorageKey: medicalKey, squadPlayerId, medicalPlayerId }
      )
    )
    .toMatchObject({
      profileListed: false,
      profileTombstoned: true,
      medicalArchived: true,
      medicalRecordArchived: true,
      medicalPlanArchived: true,
    });

  await openWorkspace(page, "medical-team");
  await expect(page.locator(`[data-medical-roster-row="${medicalPlayerId}"]`)).toHaveCount(0);

  await openWorkspace(page, "session-planner");
  const sessionPlannerWorkspace = await waitForSessionPlannerWorkspace(page);
  await sessionPlannerWorkspace.locator("[data-session-open-player-board]").click();
  await expect(page.locator(".session-player-board-token", { hasText: playerName })).toHaveCount(0);
});

test("Team crest uploads the active club logo and Squad Room displays it", async ({ page }) => {
  await bootApp(page);
  await openWorkspace(page, "staff");
  const team = page.locator('[data-workspace-view="staff"].is-active');
  const teamCrest = team.locator("[data-workspace-club-mark] img");
  await expect(teamCrest).toHaveAttribute("src", /north-carolina-courage\.svg/);
  const upload = team.getByLabel("Upload team logo", { exact: true });
  await expect(upload).toHaveAttribute("data-team-logo-upload", "");
  await expect(upload).toBeVisible();
  await expect(upload).toBeEnabled();
  const [chooser] = await Promise.all([
    page.waitForEvent("filechooser"),
    team.getByTitle("Change team logo", { exact: true }).click(),
  ]);
  expect(await chooser.element().getAttribute("data-team-logo-upload")).not.toBeNull();
  await chooser.setFiles({
    name: "club-logo.png",
    mimeType: "image/png",
    buffer: Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADUlEQVR42mP8z8BQDwAFgwJ/lK3Q6wAAAABJRU5ErkJggg==",
      "base64"
    ),
  });
  await expect
    .poll(() =>
      page.evaluate(() => {
        const structure = JSON.parse(window.localStorage.getItem("football-platform-structure-v1") || "{}");
        return structure.teams?.find((team) => team.id === "team-north-carolina-courage")?.logoUrl || "";
      })
    )
    .toMatch(/^data:image\/png;base64,/);
  await expect(team.getByRole("status").filter({ hasText: "Team logo saved." })).toBeVisible();
  await expect(teamCrest).toBeVisible();
  await expect(teamCrest).toHaveAttribute("src", /^data:image\/png;base64,/);
  await expect.poll(() => teamCrest.evaluate((image) => image.naturalWidth)).toBeGreaterThan(0);
  const teamLogoSrc = await teamCrest.getAttribute("src");

  await openWorkspace(page, "player-profiles");
  const squadCrest = page.locator(".squad-command-mark.has-logo");
  const uploadedLogo = squadCrest.locator(".squad-team-logo-mark img");
  await expect(uploadedLogo).toBeVisible();
  await expect(uploadedLogo).toHaveAttribute("src", teamLogoSrc);
  await expect(squadCrest.locator('input[type="file"]')).toHaveCount(0);
  await expect.poll(() => uploadedLogo.evaluate((image) => image.naturalWidth)).toBeGreaterThan(0);
  await expect(squadCrest).toHaveCSS("width", "56px");
  await expect(squadCrest).toHaveCSS("height", "56px");
});

test("Squad add creates a Medical roster slot and Session Planner placement", async ({ page }) => {
  const playerName = `QA Squad Placement ${Date.now()}`;
  let squadAgeRequests = 0;
  await seedQaSessionPlannerTrainingSession(page);
  await bootApp(page);
  await page.route("**/api/squad-ages", async (route) => {
    squadAgeRequests += 1;
    const body = route.request().postDataJSON();
    const players = Array.isArray(body?.players) ? body.players : [];
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        ok: true,
        schema: "footballscience-squad-age-hydration-v1",
        checkedAt: new Date().toISOString(),
        checkedProfileIds: players.map((player) => player.profileId).filter(Boolean),
        players: players
          .filter((player) => player.name === "Madison White")
          .map((player) => ({
            profileId: player.profileId,
            name: player.name,
            birthDate: "2000-01-01",
            databasePlayerId: "11111111-1111-4111-8111-111111111111",
            source: "squad_players",
          })),
      }),
    });
  });
  await page.evaluate(() => {
    const store = window.platformAuthStore;
    const currentUser = store?.getCurrentUser?.();
    if (!store || !currentUser) return;
    store.getAccessToken = async () => "qa-token";
    window.localStorage.removeItem("football-player-profile-age-cache-v1");
    window.localStorage.setItem(
      "football-platform-structure-v1",
      JSON.stringify({
        version: 1,
        activeClubId: "club-riverside",
        activeTeamId: "team-riverside-first",
        clubs: [{ id: "club-riverside", name: "Riverside Club", shortName: "RC", status: "active" }],
        teams: [
          {
            id: "team-riverside-first",
            clubId: "club-riverside",
            name: "Riverside FC",
            shortName: "RFC",
            level: "First Team",
            season: "2026",
            status: "active",
          },
          {
            id: "team-football-science-live",
            clubId: "club-riverside",
            name: "Football Science Live",
            shortName: "FSL",
            level: "Legacy placeholder",
            season: "2026",
            status: "active",
          },
        ],
        memberships: [],
      })
    );
    const nextUser = { ...currentUser, team: "Football Science Live", teamName: "Football Science Live", teamId: "" };
    store.writeUsers([nextUser, ...store.getUsers().filter((user) => user.id !== nextUser.id)]);
    store.setCurrentUser(nextUser.id);
  });
  await openWorkspace(page, "player-profiles");
  await expect(page.locator('#workspaceList [data-open-workspace="player-profiles"]')).toHaveAttribute(
    "aria-label",
    "Squad Room"
  );
  await expect(page.locator(".squad-command-title h1")).toHaveText("Squad Room");
  await expect(page.locator(".squad-command-title .workspace-top-card__club")).toHaveText("Riverside FC");
  await expect(page.locator(".squad-command-title")).not.toContainText("Player profiles");
  await expect(page.locator(".squad-command-title .squad-command-list-summary")).toHaveCount(0);
  await expect(page.locator(".squad-command-actions [data-player-profile-new-open]")).toBeVisible();
  await expect(page.locator(".squad-command-tools [data-player-profile-new-open]")).toHaveCount(0);
  const squadList = page.locator('[data-squad-roster-section="squad"]');
  await expect(squadList.locator(":scope > .squad-roster-section-head")).toHaveCount(0);
  await expect(squadList.locator(":scope > .squad-table-wrap .squad-table thead")).toBeVisible();
  await expect(page.locator(".squad-command-tools .squad-command-list-summary")).toHaveCount(0);
  await expect(page.locator(".squad-table thead").first()).toContainText("Age");
  await expect(page.locator(".squad-table thead").first()).not.toContainText("Medical");
  await expect(page.locator(".squad-table thead").first()).toContainText("IDP");
  await expect(page.locator(".squad-table thead").first()).not.toContainText("Profile");
  await expect(squadList.locator(".squad-table thead th")).toHaveCount(6);
  await expect(squadList.getByRole("columnheader", { name: "Availability", exact: true })).toBeVisible();
  await expect(page.locator(".squad-player-row").first()).toContainText("Goalkeeper");
  await expect(page.locator(".squad-player-row").first().locator(".squad-age-cell")).toHaveText(/^-|\d+$/);
  await expect(page.locator('[data-player-profile-select="ncc-2026-madison-white"] .squad-age-cell')).toHaveText(
    getQaAgeFromBirthDate("2000-01-01")
  );
  expect(squadAgeRequests).toBe(1);
  await openWorkspace(page, "home");
  await openWorkspace(page, "player-profiles");
  await page.waitForTimeout(200);
  expect(squadAgeRequests).toBe(1);
  await expect
    .poll(() => squadList.locator(".squad-table-player").first().evaluate((cell) =>
      cell.getBoundingClientRect().width / cell.closest("table").getBoundingClientRect().width
    ))
    .toBeLessThanOrEqual(1 / 3);
  await expect
    .poll(async () => {
      const ageCell = await page.locator(".squad-player-row").first().locator("td").nth(1).boundingBox();
      return ageCell ? Math.round(ageCell.width) : 999;
    })
    .toBeLessThanOrEqual(90);
  await expect(page.locator(".squad-player-row").first().locator(".squad-role-cell small")).toHaveCount(0);
  await expect(page.locator(".squad-table thead").first()).not.toContainText("Planning");
  await expect(page.locator(".squad-player-row").first().locator(".squad-planning-cell")).toHaveCount(0);
  await expect(page.locator(".squad-player-row").first().locator(".squad-profile-progress-cell")).toHaveCount(0);
  await expect(page.locator(".squad-player-row").first().locator(".squad-availability-cell")).toHaveCount(1);
  await expect(page.locator(".squad-player-row").first()).not.toContainText("Squad player");
  const firstIdpCell = page.locator(".squad-player-row").first().locator(".squad-idp-cell");
  const idpStatus = firstIdpCell.locator(".squad-idp-work-status");
  await expect(idpStatus).toBeVisible();
  await expect(idpStatus).toHaveText("No Active Focus");
  await expect(firstIdpCell).not.toContainText("Distribution, claiming");
  const squadSearch = page.locator("[data-player-profile-search]").first();
  await squadSearch.click();
  await page.keyboard.type("Mad");
  await expect(squadSearch).toHaveValue("Mad");
  await expect
    .poll(() => page.evaluate(() => document.activeElement?.matches("[data-player-profile-search]") || false))
    .toBe(true);
  await squadSearch.fill("");

  await page.locator("[data-player-profile-new-open]").click();
  const form = page.locator("#playerProfileNewPlayerForm:visible").first();
  await expect(form).toBeVisible();
  await form.locator('input[name="name"]').fill(playerName);
  await form.locator('input[name="number"]').fill("88");
  await form.locator('input[name="birthDate"]').fill("2005-02-03");
  await form.locator('input[name="position"]').fill("Midfielder");
  await form.locator('select[name="primaryRole"]').selectOption("8");
  await form.locator('button[type="submit"]').click();

  await expectStorageContains(page, playerProfilesKey, playerName);
  await expect(page.locator(".squad-player-row", { hasText: playerName }).first().locator(".squad-age-cell")).toHaveText(
    getQaAgeFromBirthDate("2005-02-03")
  );
  await expectStorageContains(page, medicalKey, playerName);
  await expect
    .poll(() =>
      page.evaluate(
        ({ storageKey, name }) => {
          const state = JSON.parse(window.localStorage.getItem(storageKey) || "{}");
          const player = Array.isArray(state.players)
            ? state.players.find((candidate) => candidate.name === name)
            : null;
          return player
            ? {
                idMatchesProfile: Boolean(player.id),
                countsInSquad: player.countsInSquad,
              }
            : null;
        },
        { storageKey: medicalKey, name: playerName }
      )
    )
    .toMatchObject({
      idMatchesProfile: true,
      countsInSquad: true,
    });

  await openWorkspace(page, "session-planner");
  const sessionPlannerWorkspace = await waitForSessionPlannerWorkspace(page);
  await expect
    .poll(async () => {
      const warnings = sessionPlannerWorkspace.locator(".session-player-board-warning-row.is-unset small");
      const count = await warnings.count();
      if (!count) return "";
      return (await warnings.allTextContents()).join(" | ");
    })
    .toContain(playerName);
  await expect
    .poll(() =>
      page.evaluate(
        ({ storageKey, name }) => {
          const state = JSON.parse(window.localStorage.getItem(storageKey) || "{}");
          const player = Array.isArray(state.players)
            ? state.players.find((candidate) => candidate.name === name)
            : null;
          return player
            ? Boolean((state.records || []).some((record) => record.playerId === player.id))
            : true;
        },
        { storageKey: medicalKey, name: playerName }
      )
    )
    .toBe(false);
});

test("Academy Squad add is available for session planning without Medical clearance", async ({ page }) => {
  const playerName = `QA Academy Planner ${Date.now()}`;
  await seedQaSessionPlannerTrainingSession(page);
  await bootApp(page);
  await openWorkspace(page, "player-profiles");

  await page.locator("[data-player-profile-new-open]").click();
  const form = page.locator("#playerProfileNewPlayerForm:visible").first();
  await expect(form).toBeVisible();
  await form.locator('input[name="name"]').fill(playerName);
  await form.locator('input[name="number"]').fill("89");
  await form.locator('input[name="position"]').fill("Forward");
  await form.locator('select[name="primaryRole"]').selectOption("ST");
  await form.locator('select[name="rosterType"]').selectOption("academy");
  await form.locator('button[type="submit"]').click();

  await expectStorageContains(page, playerProfilesKey, playerName);
  const squadSection = page.locator('[data-squad-roster-section="squad"]');
  const guestSection = page.locator('[data-squad-roster-section="temporary"]');
  await expect(squadSection).toBeVisible();
  await expect(guestSection).toBeVisible();
  const guestToggle = guestSection.locator("[data-squad-temporary-toggle]");
  const guestRow = guestSection.locator(".squad-player-row", { hasText: playerName });
  await expect(guestToggle).toHaveAttribute("aria-expanded", "false");
  await expect(guestToggle).toContainText("Show");
  await expect(guestRow).toHaveCount(0);
  await guestToggle.click();
  await expect(guestToggle).toHaveAttribute("aria-expanded", "true");
  await expect(guestRow).toBeVisible();
  await expect(guestRow).toContainText("Academy training");
  await expect(guestRow).not.toContainText("Squad depth");
  await expect(squadSection.locator(".squad-player-row", { hasText: playerName })).toHaveCount(0);
  await guestToggle.click();
  await expect(guestToggle).toHaveAttribute("aria-expanded", "false");
  await expect(guestSection.locator(".squad-player-row", { hasText: playerName })).toHaveCount(0);
  await guestToggle.click();
  await expect(guestToggle).toHaveAttribute("aria-expanded", "true");
  await expect(squadSection).toBeVisible();
  await expect(guestRow).toBeVisible();
  await expect.poll(() => squadSection.or(guestSection).evaluateAll((sections) => {
    const squad = sections.find((section) => section.dataset.squadRosterSection === "squad");
    const guests = sections.find((section) => section.dataset.squadRosterSection === "temporary");
    return Boolean(squad && guests && guests.getBoundingClientRect().top > squad.getBoundingClientRect().top);
  })).toBe(true);
  await expect
    .poll(() =>
      page.evaluate(
        ({ storageKey, name }) => {
          const state = JSON.parse(window.localStorage.getItem(storageKey) || "{}");
          const player = Array.isArray(state.players)
            ? state.players.find((candidate) => candidate.name === name)
            : null;
          return player
            ? {
                countsInSquad: player.countsInSquad,
                rosterType: player.rosterType || "",
                hasMedicalRecord: Boolean((state.records || []).some((record) => record.playerId === player.id)),
              }
            : null;
        },
        { storageKey: medicalKey, name: playerName }
      )
    )
    .toMatchObject({
      countsInSquad: false,
      rosterType: "academy",
      hasMedicalRecord: false,
    });

  await openWorkspace(page, "session-planner");
  const sessionPlannerWorkspace = await waitForSessionPlannerWorkspace(page);
  await sessionPlannerWorkspace.locator("[data-session-open-player-board]").click();
  await expect(
    page.locator(`.session-player-board-token[aria-label^="${playerName}, 100% available"]`)
  ).toBeVisible();
});

test("Squad training guests keeps inactive temporary players visible", async ({ page }) => {
  const playerName = `QA Inactive Guest ${Date.now()}`;
  await page.addInitScript(
    ({ storageKey, player }) => {
      window.localStorage.setItem(
        storageKey,
        JSON.stringify({
          selectedPlayerId: player.id,
          players: [player],
          updatedAt: "2026-05-27T12:00:00.000Z",
        })
      );
    },
    {
      storageKey: playerProfilesKey,
      player: {
        id: "qa-inactive-training-guest",
        name: playerName,
        number: "91",
        position: "Forward",
        primaryRole: "ST",
        roleGroup: "forward",
        status: "unavailable",
        rosterType: "inactive",
        temporaryGroup: "Academy Training Group",
        temporaryFrom: "2026-05-01",
        temporaryTo: "2026-05-02",
        idp: { status: "none" },
      },
    }
  );

  await bootApp(page);
  await openWorkspace(page, "player-profiles");

  const squadSection = page.locator('[data-squad-roster-section="squad"]');
  const guestSection = page.locator('[data-squad-roster-section="temporary"]');
  await expect(squadSection).toBeVisible();
  await expect(guestSection).toBeVisible();
  const guestToggle = guestSection.locator("[data-squad-temporary-toggle]");
  const guestRow = guestSection.locator(".squad-player-row", { hasText: playerName });
  await expect(guestToggle).toHaveAttribute("aria-expanded", "false");
  await expect(guestRow).toHaveCount(0);
  await guestToggle.click();
  await expect(guestToggle).toHaveAttribute("aria-expanded", "true");
  await expect(guestRow).toBeVisible();
  await expect(guestRow).toContainText("Guest");
  await expect(guestRow).toContainText("Academy Training Group");
  await expect(guestRow).toContainText("Unavailable");
  await expect(squadSection.locator(".squad-player-row", { hasText: playerName })).toHaveCount(0);
});

test("Squad Room filters legacy Medical training guests outside their active dates", async ({ page }) => {
  const playerName = `QA Legacy Medical Guest ${Date.now()}`;
  const trialistName = `QA Legacy Medical Trialist ${Date.now()}`;
  await page.addInitScript(
    ({ medicalStorageKey, profileStorageKey, player, trialistName }) => {
      window.localStorage.setItem(
        medicalStorageKey,
        JSON.stringify({
          rosterVersion: "qa-medical-training-guests",
          selectedDate: "2026-05-27",
          selectedPlayerId: player.id,
          players: [player, {
            ...player,
            id: "qa-legacy-medical-trialist",
            name: trialistName,
            number: "93",
            position: "Defender",
            primaryRole: "CB",
            roleGroup: "defender",
            rosterType: "trialist",
          }],
          records: [],
          injuryPlans: [],
        })
      );
      window.localStorage.setItem(
        profileStorageKey,
        JSON.stringify({
          rosterVersion: "qa-empty-player-profiles",
          schemaVersion: 3,
          selectedPlayerId: "",
          players: [],
          removedPlayerIds: [],
          updatedAt: "2026-05-27T12:00:00.000Z",
        })
      );
    },
    {
      medicalStorageKey: medicalKey,
      profileStorageKey: playerProfilesKey,
      trialistName,
      player: {
        id: "qa-legacy-medical-guest",
        name: playerName,
        number: "92",
        position: "Forward",
        primaryRole: "ST",
        roleGroup: "forward",
        rosterType: "guest",
        countsInSquad: false,
        temporaryGroup: "Academy Training Group",
        temporaryFrom: "2026-05-01",
        temporaryTo: "2026-05-02",
      },
    }
  );

  await bootApp(page);
  await openWorkspace(page, "player-profiles");

  const guestSection = page.locator('[data-squad-roster-section="temporary"]');
  await expect(guestSection).toBeVisible();
  const guestToggle = guestSection.locator("[data-squad-temporary-toggle]");
  const guestRow = guestSection.locator(".squad-player-row", { hasText: playerName });
  const trialistRow = guestSection.locator(".squad-player-row", { hasText: trialistName });
  await expect(guestToggle).toHaveAttribute("aria-expanded", "false");
  await expect(guestToggle).toHaveText("Show 2");
  await expect(guestRow).toHaveCount(0);
  await guestToggle.click();
  await expect(guestToggle).toHaveAttribute("aria-expanded", "true");
  await expect(guestRow).toBeVisible();
  await expect(guestRow).toContainText("Academy Training Group");
  await expect(guestRow).toContainText("2026-05-01 to 2026-05-02");
  await expect(trialistRow).toBeVisible();

  const search = page.getByRole("searchbox", { name: "Search squad" });
  const roleFilter = page.getByLabel("Filter by role group");
  await search.fill(playerName);
  await expect(guestRow).toBeVisible();
  await expect(trialistRow).toHaveCount(0);

  await roleFilter.selectOption("defender");
  await expect(guestSection).toHaveCount(0);
  await expect(page.getByText("No players found. Adjust the search or filters.")).toBeVisible();
  await search.clear();
  await expect(trialistRow).toBeVisible();
  await expect(guestRow).toHaveCount(0);

  await roleFilter.selectOption("all");
  await expect(guestRow).toBeVisible();
  await expect(trialistRow).toBeVisible();

  await expect(guestToggle).toHaveAttribute("aria-expanded", "true");
  await guestToggle.click();
  await expect(guestSection.locator(".squad-player-row", { hasText: playerName })).toHaveCount(0);
  await guestToggle.click();
  await expect(guestRow).toBeVisible();

  await guestRow.click();
  const modal = page.locator(".squad-profile-modal:has(#playerProfileEditForm)").first();
  await expect(modal).toBeVisible();
  await expect(modal.locator('input[name="temporaryFrom"]')).toHaveValue("2026-05-01");
  await expect(modal.locator('input[name="temporaryTo"]')).toHaveValue("2026-05-02");
});

test("Medical recommends only Available date-bound Squad training guests and includes them in Presentation Mode", async ({ page }) => {
  const today = new Date();
  const dateValue = [
    today.getFullYear(),
    String(today.getMonth() + 1).padStart(2, "0"),
    String(today.getDate()).padStart(2, "0"),
  ].join("-");
  const guest = {
    id: "qa-medical-training-guest",
    name: "QA Medical Training Guest",
    // The seeded status is already effective on the training date, even after UTC midnight.
    createdAt: `${dateValue}T00:00:00.000Z`,
    updatedAt: `${dateValue}T00:00:00.000Z`,
    number: "94",
    position: "Forward",
    primaryRole: "ST",
    roleGroup: "forward",
    status: "available",
    rosterType: "guest",
    countsInSquad: false,
    temporaryGroup: "First Team Training",
    temporaryFrom: dateValue,
    temporaryTo: dateValue,
    rosterOrder: 1,
  };
  const blockedGuest = {
    ...guest,
    id: "qa-medical-unavailable-training-guest",
    name: "QA Unavailable Training Guest",
    number: "95",
    status: "national-team",
    rosterOrder: 2,
  };

  await page.addInitScript(
    ({ dateValue: seededDate, guest: seededGuest, blockedGuest: seededBlockedGuest, keys }) => {
      window.localStorage.setItem(
        keys.schedule,
        JSON.stringify({
          selectedDate: seededDate,
          events: [{ id: "qa-guest-training", date: seededDate, time: "10:00", type: "training", title: "Team Training" }],
        })
      );
      window.localStorage.setItem(
        keys.profiles,
        JSON.stringify({
          rosterVersion: "qa-medical-training-guest-profiles",
          schemaVersion: 3,
          selectedPlayerId: seededGuest.id,
          players: [seededGuest, seededBlockedGuest],
          removedPlayerIds: [],
        })
      );
      window.localStorage.setItem(
        keys.medical,
        JSON.stringify({
          __medicalAutoCloseActual: false,
          rosterVersion: "qa-medical-training-guest-roster",
          selectedDate: seededDate,
          selectedPlayerId: "",
          players: [],
          records: [],
          injuryPlans: [],
        })
      );
      window.localStorage.setItem(
        keys.sessionPlanner,
        JSON.stringify({
          selectedDate: seededDate,
          sessions: {
            [seededDate]: {
              id: "qa-guest-session",
              date: seededDate,
              title: "Team Training",
              selectedBlockId: "qa-guest-block",
              blocks: [{ id: "qa-guest-block", label: "Block 1", title: "Team Exercise", minutes: 15 }],
            },
          },
        })
      );
      window.localStorage.setItem(keys.presentation, JSON.stringify({ decks: {} }));
    },
    {
      dateValue,
      guest,
      blockedGuest,
      keys: {
        schedule: scheduleKey,
        profiles: playerProfilesKey,
        medical: medicalKey,
        sessionPlanner: sessionPlannerKey,
        presentation: presentationKey,
      },
    }
  );

  await bootApp(page, { path: "/?workspace=medical-team" });
  const medicalWorkspace = page.locator('[data-workspace-view="medical-team"].is-active');
  await expect(medicalWorkspace).toBeVisible();
  await expect(medicalWorkspace.locator("[data-medical-date-picker]")).toHaveValue(dateValue);

  const guestPanel = medicalWorkspace.locator(".medical-temporary-player-panel");
  const guestRow = guestPanel.locator(`[data-medical-roster-row="${guest.id}"]`);
  await expect(guestPanel.locator(".medical-temporary-player-head > p")).toHaveText("1 player");
  await expect(guestRow).toContainText(guest.name);
  await expect(guestPanel.locator(`[data-medical-roster-row="${blockedGuest.id}"]`)).toHaveCount(0);

  await guestRow.locator('[data-medical-quick-participation="25"]').click();
  await expect(
    medicalWorkspace
      .locator(`[data-medical-roster-row="${guest.id}"]`)
      .locator('[data-medical-quick-participation="25"]')
  ).toHaveClass(/is-active/);
  await page.waitForFunction(
    ({ key, playerId, date }) => {
      const state = JSON.parse(window.localStorage.getItem(key) || "{}");
      return state.records?.some((record) => record.playerId === playerId && record.date === date && record.participation === 25);
    },
    { key: medicalKey, playerId: guest.id, date: dateValue }
  );

  await openWorkspace(page, "home");
  const presentationCard = page.locator('[data-dashboard-presentation-card][data-dashboard-presentation-type="team"]');
  await presentationCard.locator("[data-dashboard-open-presentation]").click();
  const presentation = page.locator("[data-presentation-mode-shell]");
  await expect(presentation).toBeVisible();
  await presentation.locator('[data-presentation-slide-tab][aria-label="Go to Overview"]').click();
  const guestRecommendation = presentation.locator(".presentation-medical-player", { hasText: guest.name });
  await expect(guestRecommendation).toBeVisible();
  await expect(guestRecommendation).toContainText("25%");
  await expect(presentation.locator(".presentation-medical-player", { hasText: blockedGuest.name })).toHaveCount(0);
});

test("Squad keeps a denied profile edit in the form and retries without replacing prior storage", async ({ page }) => {
  await page.addInitScript((key) => {
    const nativeSetItem = Storage.prototype.setItem;
    const nativeGetItem = Storage.prototype.getItem;
    Storage.prototype.setItem = function (name, value) {
      if (this === localStorage && name === key && window.__qaDenySquadWrite) {
        throw new DOMException("Synthetic full storage", "QuotaExceededError");
      }
      return nativeSetItem.call(this, name, value);
    };
    window.__qaReadSquadStorage = () => ({
      bytes: nativeGetItem.call(localStorage, key),
      pendingEntry: JSON.parse(nativeGetItem.call(localStorage, "football-data-safety-v1") || "{}").entries?.[key],
    });
  }, playerProfilesKey);
  await bootApp(page);
  await openWorkspace(page, "player-profiles");
  await page.locator("[data-player-profile-select]").first().click();
  const modal = page.locator(".squad-profile-modal:has(#playerProfileEditForm)");
  await modal.locator('[data-player-profile-tab="notes"]').click();
  const playerId = await modal.locator('input[name="playerId"]').inputValue();
  const notes = modal.locator('textarea[name="coachNotes"]');
  const originalStorage = await page.evaluate(() => window.__qaReadSquadStorage());
  const draft = "Synthetic Squad note retained after a denied browser save";
  await page.evaluate(() => { window.__qaDenySquadWrite = true; });
  await notes.fill(draft);
  await notes.dispatchEvent("change");

  const feedback = modal.locator("[data-player-profile-save-feedback]");
  await expect(feedback).toContainText("Could not confirm the local save");
  await expect(feedback).toBeVisible();
  await modal.locator("[data-player-profile-modal-close]").click();
  await expect(notes).toHaveValue(draft);
  expect(await page.evaluate(() => window.__qaReadSquadStorage())).toEqual(originalStorage);

  await page.evaluate(() => { window.__qaDenySquadWrite = false; });
  await modal.getByRole("button", { name: "Retry save" }).click();
  await expect(feedback).toBeHidden();
  await page.reload();
  await waitForPlatformShell(page);
  const persistedNote = await page.evaluate((id) =>
    JSON.parse(window.__qaReadSquadStorage().bytes).players.find((player) => player.id === id)?.coachNotes, playerId);
  expect(persistedNote).toBe(draft);
});

test("Squad profile modal autosaves edits and keeps its size across tabs", async ({ page }) => {
  const coachNote = `QA autosave note ${Date.now()}`;
  await bootApp(page);
  await page.evaluate(() => {
    window.dispatchEvent(new CustomEvent("platform:open-workspace", { detail: { workspaceId: "player-profiles" } }));
  });
  await dismissDashboardModal(page);
  await expect(page.locator('[data-workspace-view="player-profiles"].is-active')).toBeVisible();

  await page.locator("[data-player-profile-select]").first().click();
  const modal = page.locator(".squad-profile-modal:has(#playerProfileEditForm)").first();
  await expect(modal).toBeVisible();
  await expect(modal.locator('button[type="submit"]')).toHaveCount(0);
  await expect(modal.locator("[data-player-profile-remove]")).toHaveCount(0);
  await modal.locator('[data-player-profile-tab="history"]').click();
  await expect(modal.locator("[data-player-profile-remove]")).toBeVisible();
  await modal.locator('[data-player-profile-tab="overview"]').click();
  await expect(modal.locator(".squad-profile-strip")).toHaveCount(0);
  await expect(modal.locator('input[name="photoUrl"]')).toHaveCount(0);
  await expect(modal.locator('select[name="rosterType"]')).toBeVisible();
  await expect(modal.locator('input[name="temporaryGroup"]')).toHaveCount(0);
  await expect(modal.locator('input[name="temporaryFrom"]')).toHaveCount(0);
  await expect(modal.locator('input[name="temporaryTo"]')).toHaveCount(0);

  const playerId = await modal.locator('input[name="playerId"]').inputValue();
  const idpStatus = modal.getByRole("combobox", { name: "IDP status", exact: true });
  const nextIdpStatus = await idpStatus.inputValue() === "monitor" ? "review" : "monitor";
  await idpStatus.selectOption(nextIdpStatus);
  await modal.locator('[data-player-profile-tab="history"]').click();
  await expect(idpStatus).toHaveCount(0);
  await expect.poll(() => page.evaluate(({ key, id }) =>
    JSON.parse(localStorage.getItem(key) || "{}").players?.find((player) => player.id === id)?.idp?.status,
  { key: playerProfilesKey, id: playerId })).toBe(nextIdpStatus);
  await modal.locator('[data-player-profile-tab="overview"]').click();
  await expect(idpStatus).toHaveValue(nextIdpStatus);
  await page.evaluate(() => {
    const form = document.querySelector("#playerProfileEditForm");
    if (!form) return;
    [
      ["rosterType", "academy"],
      ["temporaryGroup", "Injected academy group"],
      ["temporaryFrom", "2026-05-01"],
      ["temporaryTo", "2026-05-14"],
    ].forEach(([name, value]) => {
      const input = document.createElement("input");
      input.type = "hidden";
      input.name = name;
      input.value = value;
      form.appendChild(input);
    });
    form.querySelector('input[name="rosterType"]')?.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await expect
    .poll(() =>
      page.evaluate(
        ({ key, id }) => {
          const state = JSON.parse(window.localStorage.getItem(key) || "{}");
          const player = Array.isArray(state.players) ? state.players.find((candidate) => candidate.id === id) : null;
          return player
            ? {
                countsInSquad: player.countsInSquad,
                rosterType: player.rosterType || "",
                temporaryGroup: player.temporaryGroup || "",
                temporaryFrom: player.temporaryFrom || "",
                temporaryTo: player.temporaryTo || "",
              }
            : null;
        },
        { key: playerProfilesKey, id: playerId }
      )
    )
    .toMatchObject({
      countsInSquad: true,
      rosterType: "squad",
      temporaryGroup: "",
      temporaryFrom: "",
      temporaryTo: "",
    });
  const primaryRole = await modal.locator('select[name="primaryRole"]').inputValue();
  const roleTrigger = modal.getByRole("button", { name: "Secondary roles", exact: true });
  const roleMenu = modal.locator("[data-squad-secondary-role-menu]");
  const roleInputs = roleMenu.locator('input[type="checkbox"][name="secondaryRoles"]');
  const roleCheckbox = (role) => roleMenu.locator(`input[name="secondaryRoles"][value="${role}"]`);
  await expect(roleMenu).toBeHidden();
  await roleTrigger.press("Enter");
  await expect(roleMenu).toBeVisible();
  const readSelectedRoles = () => roleInputs.evaluateAll((inputs) => inputs.filter((input) => input.checked).map((input) => input.value));
  const previousRoles = await readSelectedRoles();
  await expect(roleTrigger).toHaveText(previousRoles.length ? previousRoles.join(", ") : "Select roles");
  const addedRoles = await roleInputs.evaluateAll(
    (inputs, primary) => inputs.filter((input) => !input.checked && !input.disabled && input.value !== primary)
      .slice(0, 2)
      .map((input) => input.value),
    primaryRole,
  );
  expect(addedRoles).toHaveLength(2);
  for (const role of addedRoles) {
    await roleCheckbox(role).press("Space");
    await expect(roleCheckbox(role)).toBeChecked();
    await expect(roleMenu).toBeVisible();
  }
  await page.keyboard.press("Escape");
  await expect(roleMenu).toBeHidden();
  await expect(roleTrigger).toBeFocused();
  await expect(roleTrigger).toHaveText((await readSelectedRoles()).join(", "));
  const photoUploadInput = modal.locator("[data-player-profile-photo-upload]");
  await expect(photoUploadInput).toHaveCount(1);
  await photoUploadInput.setInputFiles({
    name: "player-photo.png",
    mimeType: "image/png",
    buffer: Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADUlEQVR42mP8z8BQDwAFgwJ/lK3Q6wAAAABJRU5ErkJggg==",
      "base64"
    ),
  });
  await expect
    .poll(
      () =>
      page.evaluate(
        ({ key, id }) => {
          const state = JSON.parse(window.localStorage.getItem(key) || "{}");
          const player = Array.isArray(state.players) ? state.players.find((candidate) => candidate.id === id) : null;
          return player?.photoUrl || "";
        },
        { key: playerProfilesKey, id: playerId }
      ),
      { timeout: 30_000 }
    )
    .toMatch(/^data:image\//);
  await expect(modal.locator(".squad-profile-avatar img")).toBeVisible();

  const readModalHeight = async () => {
    await expect(modal).toBeVisible();
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const box = await modal.boundingBox();
      if (box) return Math.round(box.height);
      await page.waitForTimeout(100);
    }
    return 0;
  };
  const overviewHeight = await readModalHeight();
  expect(overviewHeight).toBeGreaterThan(0);
  await modal.locator('[data-player-profile-tab="notes"]').click();
  await expect.poll(readModalHeight, { timeout: 5_000 }).toBe(overviewHeight);

  await modal.locator('textarea[name="coachNotes"]').fill(coachNote);
  await modal.locator('textarea[name="coachNotes"]').dispatchEvent("change");
  await expect
    .poll(
      () =>
        page.evaluate(
          ({ key, id }) => {
            const state = JSON.parse(window.localStorage.getItem(key) || "{}");
            const player = Array.isArray(state.players) ? state.players.find((candidate) => candidate.id === id) : null;
            return player
              ? {
                  coachNotes: player.coachNotes || "",
                  secondaryRoles: player.secondaryRoles,
                  countsInSquad: player.countsInSquad,
                  photoUploaded: /^data:image\//.test(player.photoUrl || ""),
                  rosterType: player.rosterType || "",
                  temporaryFrom: player.temporaryFrom || "",
                  temporaryTo: player.temporaryTo || "",
                }
              : null;
          },
          { key: playerProfilesKey, id: playerId }
        ),
      { timeout: 30_000 }
    )
    .toMatchObject({
      coachNotes: coachNote,
      secondaryRoles: expect.arrayContaining([...previousRoles, ...addedRoles]),
      countsInSquad: true,
      photoUploaded: true,
      rosterType: "squad",
      temporaryFrom: "",
      temporaryTo: "",
    });

  await modal.locator("[data-player-profile-modal-close]").click();
  await page.reload({ waitUntil: "domcontentloaded" });
  await waitForPlatformShell(page);
  await expectStorageContains(page, playerProfilesKey, coachNote);
  await openWorkspace(page, "player-profiles");
  await page.locator(`[data-player-profile-select="${playerId}"]`).click();
  await expect(roleMenu).toBeHidden();
  await roleTrigger.click();
  await expect(roleMenu).toBeVisible();
  for (const role of [...previousRoles, ...addedRoles]) await expect(roleCheckbox(role)).toBeChecked();
});

test("Squad profile roster type moves players between squad and training guests", async ({ page }) => {
  await bootApp(page);
  await openWorkspace(page, "player-profiles");

  await page.locator("[data-player-profile-select]").first().click();
  const modal = page.locator(".squad-profile-modal:has(#playerProfileEditForm)").first();
  await expect(modal).toBeVisible();
  const playerId = await modal.locator('input[name="playerId"]').inputValue();
  const rosterTypeSelect = modal.locator('select[name="rosterType"]');
  await expect(rosterTypeSelect).toBeVisible();
  await expect(rosterTypeSelect).toHaveValue("squad");
  await expect(modal.locator('input[name="temporaryGroup"]')).toHaveCount(0);

  await rosterTypeSelect.selectOption("academy");
  await expect(modal.locator('input[name="temporaryGroup"]')).toBeVisible();
  await modal.locator('input[name="temporaryGroup"]').fill("QA academy call-up");
  await modal.locator('input[name="temporaryFrom"]').fill("2026-05-01");
  await modal.locator('input[name="temporaryTo"]').fill("2026-05-14");
  await expect
    .poll(() =>
      page.evaluate(
        ({ key, id }) => {
          const state = JSON.parse(window.localStorage.getItem(key) || "{}");
          const player = Array.isArray(state.players) ? state.players.find((candidate) => candidate.id === id) : null;
          return player
            ? {
                countsInSquad: player.countsInSquad,
                rosterType: player.rosterType || "",
                temporaryGroup: player.temporaryGroup || "",
                temporaryFrom: player.temporaryFrom || "",
                temporaryTo: player.temporaryTo || "",
              }
            : null;
        },
        { key: playerProfilesKey, id: playerId }
      )
    )
    .toMatchObject({
      countsInSquad: false,
      rosterType: "academy",
      temporaryGroup: "QA academy call-up",
      temporaryFrom: "2026-05-01",
      temporaryTo: "2026-05-14",
    });

  await modal.locator('select[name="rosterType"]').selectOption("squad");
  await expect(modal.locator('input[name="temporaryGroup"]')).toHaveCount(0);
  await expect
    .poll(() =>
      page.evaluate(
        ({ key, id }) => {
          const state = JSON.parse(window.localStorage.getItem(key) || "{}");
          const player = Array.isArray(state.players) ? state.players.find((candidate) => candidate.id === id) : null;
          return player
            ? {
                countsInSquad: player.countsInSquad,
                rosterType: player.rosterType || "",
                temporaryGroup: player.temporaryGroup || "",
                temporaryFrom: player.temporaryFrom || "",
                temporaryTo: player.temporaryTo || "",
              }
            : null;
        },
        { key: playerProfilesKey, id: playerId }
      )
    )
    .toMatchObject({
      countsInSquad: true,
      rosterType: "squad",
      temporaryGroup: "",
      temporaryFrom: "",
      temporaryTo: "",
    });
});

test("Squad availability status is editable and Medical injury status overrides the roster", async ({ page }) => {
  test.setTimeout(90_000);
  await bootApp(page);
  await openWorkspace(page, "player-profiles");

  const injuredPlayerRow = page.locator("[data-player-profile-select]").first();
  const manualPlayerRow = page.locator("[data-player-profile-select]").nth(1);
  const injuredPlayerId = await injuredPlayerRow.getAttribute("data-player-profile-select");
  const manualPlayerId = await manualPlayerRow.getAttribute("data-player-profile-select");
  expect(injuredPlayerId).toBeTruthy();
  expect(manualPlayerId).toBeTruthy();

  await page.evaluate(
    ({ medicalStorageKey, playerStorageKey, playerId, manualPlayerId }) => {
      const profiles = JSON.parse(window.localStorage.getItem(playerStorageKey) || "{}");
      const player = Array.isArray(profiles.players)
        ? profiles.players.find((candidate) => candidate.id === playerId)
        : null;
      if (!player) return;

      const now = new Date().toISOString();
      const medical = JSON.parse(window.localStorage.getItem(medicalStorageKey) || "{}");
      const medicalPlayer = {
        id: player.id,
        name: player.name,
        number: player.number || "",
        position: player.position || "",
        photoUrl: player.photoUrl || "",
        sourceUrl: player.sourceUrl || "",
        rosterType: player.rosterType || "squad",
        countsInSquad: player.countsInSquad !== false,
        temporaryGroup: player.temporaryGroup || "",
        temporaryFrom: player.temporaryFrom || "",
        temporaryTo: player.temporaryTo || "",
        rosterOrder: player.rosterOrder ?? null,
        createdAt: player.createdAt || now,
        updatedAt: now,
      };

      medical.players = [
        medicalPlayer,
        ...(Array.isArray(medical.players) ? medical.players.filter((candidate) => candidate.id !== player.id) : []),
      ];
      medical.injuryPlans = [
        {
          id: "qa-active-squad-injury-plan",
          playerId: player.id,
          injuryType: "QA availability restriction",
          bodyArea: "",
          startDate: "2026-01-01",
          endDate: "2099-12-31",
          duration: 1,
          durationUnit: "weeks",
          status: "unavailable",
          participation: 0,
          reviewDate: "",
          rtpPhase: "medical-restriction",
          phase: "Medical restriction",
          clearance: { doctor: false, physio: false, performance: false },
          gates: {},
          coachNote: "Unavailable until cleared by Medical.",
          shareWithCoach: true,
          comment: "",
          createdAt: now,
          updatedAt: now,
          createdBy: "qa",
        },
        ...(Array.isArray(medical.injuryPlans)
          ? medical.injuryPlans.filter(
              (plan) =>
                plan.id !== "qa-active-squad-injury-plan" &&
                plan.playerId !== player.id &&
                plan.playerId !== manualPlayerId
            )
          : []),
      ];
      medical.records = Array.isArray(medical.records)
        ? medical.records.filter((record) => record.playerId !== manualPlayerId)
        : [];
      window.localStorage.setItem(medicalStorageKey, JSON.stringify(medical));
    },
    { medicalStorageKey: medicalKey, playerStorageKey: playerProfilesKey, playerId: injuredPlayerId, manualPlayerId }
  );

  await page.reload({ waitUntil: "domcontentloaded" });
  await waitForPlatformShell(page);
  await openWorkspace(page, "player-profiles");
  await expect(
    page.locator(`[data-player-profile-select="${injuredPlayerId}"] .squad-status-pill`).first()
  ).toContainText("Injured");
  await expect(
    page.locator(`[data-player-profile-select="${injuredPlayerId}"] .squad-return-date`).first()
  ).toHaveText("Expected back Thu 31 Dec");
  await expect(
    page.locator(`[data-player-profile-select="${injuredPlayerId}"] .squad-medical-cell`)
  ).toHaveCount(0);
  await page.locator(`[data-player-profile-select="${injuredPlayerId}"]`).click();
  await expect(page.locator(".squad-profile-identity .squad-return-date")).toHaveText("Expected back Thu 31 Dec");
  await page.locator('[data-player-profile-tab="medical"]').click();
  await expect(page.locator(".squad-medical-snapshot")).toContainText("Expected return");
  await expect(page.locator(".squad-medical-snapshot")).toContainText("Thu 31 Dec");
  await page.locator("[data-player-profile-modal-close]").click();
  await expect(page.locator(".squad-profile-modal")).toHaveCount(0);

  await page.locator(`[data-player-profile-select="${manualPlayerId}"]`).click();
  const modal = page.locator(".squad-profile-modal:has(#playerProfileEditForm)").first();
  await expect(modal).toBeVisible();
  await modal.locator('[data-player-profile-tab="overview"]').click();
  const statusSelect = modal.locator('select[name="status"]');
  await expect(statusSelect).toContainText("International duty");
  await expect(statusSelect).toContainText("Vacation");
  await statusSelect.selectOption("national-team");

  await expect
    .poll(() =>
      page.evaluate(
        ({ key, id }) => {
          const state = JSON.parse(window.localStorage.getItem(key) || "{}");
          const player = Array.isArray(state.players) ? state.players.find((candidate) => candidate.id === id) : null;
          return player?.status || "";
        },
        { key: playerProfilesKey, id: manualPlayerId }
      )
    )
    .toBe("national-team");

  await modal.locator("[data-player-profile-modal-close]").click();
  await expect(
    page.locator(`[data-player-profile-select="${manualPlayerId}"] .squad-status-pill`).first()
  ).toContainText("International duty");
});

test("Squad profile remove is hidden for coach editors", async ({ page }) => {
  await bootApp(page);
  await page.evaluate(() => {
    const store = window.platformAuthStore;
    const currentUser = store?.getCurrentUser?.();
    if (!store || !currentUser) return;
    const coachUser = { ...currentUser, id: "qa-squad-coach-editor", email: "qa-squad-coach-editor@footballscience.local", firstName: "QA", lastName: "Coach", username: "qa-squad-coach-editor", role: "coach", title: "Coach" };
    store.writeUsers([coachUser, ...store.getUsers().filter((user) => user.id !== coachUser.id)]);
    store.setCurrentUser(coachUser.id);
  });
  await page.evaluate(() => {
    window.dispatchEvent(new CustomEvent("platform:open-workspace", { detail: { workspaceId: "player-profiles" } }));
  });
  await dismissDashboardModal(page);
  await expect(page.locator('[data-workspace-view="player-profiles"].is-active')).toBeVisible();

  await page.locator("[data-player-profile-select]").first().click();
  const modal = page.locator(".squad-profile-modal:has(#playerProfileEditForm)").first();
  await expect(modal).toBeVisible();
  await expect(modal.locator('input[name="position"]')).toBeEnabled();
  await expect(modal.locator('button[type="submit"]')).toHaveCount(0);
  await expect(modal.locator("[data-player-profile-remove]")).toHaveCount(0);
  await modal.locator('[data-player-profile-tab="history"]').click();
  await expect(modal.locator("[data-player-profile-remove]")).toHaveCount(0);
});
