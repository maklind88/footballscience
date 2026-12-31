import { bindHomeSearch } from "./home-search.mjs";
import { getHomeReminders } from "./coach-search.mjs";
import { createReminderHistory, reminderKey, reminderStorageKey } from "./coach-reminders.mjs";
import { createReminderAccount } from "./coach-reminder-account.mjs";
import { dockWorkspaceTools } from "./workspace-top-card.mjs";
import { createHomeNotifications, isUnreadNotice, renderFeedbackNotice } from "../home/home-notifications.mjs";
import { createRoleNotices } from "../home/home-role-notices.mjs";
import { openNoticeDestination } from "../home/home-notice-destinations.mjs";
import { homeIcon } from "../home/home-icons.mjs";
import { createStaffBanners } from "./staff-banners.mjs";
import { createNutritionBell } from "./nutrition-bell.mjs";
import { createSupportInbox } from "./support-inbox.mjs";

const symbols = {
  review: "M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3M12 14v3",
  meeting: "M3 3h18v13H3zM12 16v5M7 21h10M7 8h10M7 11h6",
  workspace: "M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z",
  task: "M4 4h16v16H4zM8 12l3 3 6-6",
  date: "M3 5h18v16H3zM8 3v5M16 3v5M3 10h18M7 14h3M14 14h3",
  player: "M4 21a8 7 0 0 1 16 0M16 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0",
  session: "M3 4h18v16H3zM12 4v16M3 9h4v6H3M21 9h-4v6h4",
  leaderboard: "M7 3h10v6a5 5 0 0 1-10 0zM7 6H3v2a4 4 0 0 0 5 4M17 6h4v2a4 4 0 0 1-5 4M12 14v7M7 21h10",
};

export function bindCoachTools(options) {
  const { doc } = options;
  const bell = doc.getElementById("homeNotifications");
  const planner = doc.getElementById("sessionPlannerWorkspace");
  const hub = doc.getElementById("hubShell");
  if (!bell || !hub) return;
  dockWorkspaceTools(hub);
  const api = {
    ...options,
    meetingButton: type => doc.querySelector(`#dashboardGrid [data-dashboard-presentation-type="${type}"] [data-dashboard-open-presentation]`),
    leaderboardButton: () => doc.querySelector("#dashboardGrid [data-leaderboard-home-open]"),
  };
  const scope = () => {
    if (hub.hidden) return "";
    const user = api.getUser();
    return user?.id ? JSON.stringify([user.id, api.getTeam(user)?.id || user.teamId || ""]) : "";
  };
  const dialog = doc.createElement("dialog");
  dialog.className = "coach-tools-dialog is-reminders";
  dialog.setAttribute("aria-labelledby", "coachToolsTitle");
  dialog.innerHTML = `
    <header><h2 id="coachToolsTitle">Notifications</h2><button type="button" aria-label="Close" data-close>×</button></header>
    <div class="coach-tool-results"></div>
    <footer>
      <button type="button" data-ack>Mark reminders as read</button>
    </footer>`;
  doc.body.append(dialog);
  const results = dialog.querySelector(".coach-tool-results");
  const footer = dialog.querySelector("footer");
  let openedFor = "";
  let items = [];
  let reviewGroups = [];
  const history = createReminderHistory(doc.defaultView);
  const banners = createStaffBanners({ doc, scope, open: openNotifications });
  const win = doc.defaultView;
  let launchBell = new URLSearchParams(win.location.search).get("staffNotices") === "1";
  let settled = false;
  const updateHome = createHomeNotifications({
    doc, openAll: openNotifications,
    onRead(owner, item, open, playerId) {
      if (!owner || scope() !== owner || api.getActive() !== "home") return updateBell();
      const row = pending().unread?.find(row => row.type !== "review"
        && reminderKey(row) === item.key && row.title === item.title && row.detail === item.detail);
      if (!row) return updateBell();
      if (playerId && row.playerId !== playerId && !row.players?.some(player => player.id === playerId)) return updateBell();
      if (!row.sticky) acknowledge([row], owner);
      if (open && row.kind) activate(playerId ? { ...row, playerId } : row);
    },
  });
  const viewed = new Set();
  const onChange = () => dialog.open ? render() : updateBell();
  const support = createSupportInbox({ dialog, scope, onChange: () => updateBell(), openNotifications });
  const feed = createRoleNotices({ api, scope, onChange });
  const nutrition = createNutritionBell({ api, scope, onChange });
  // This grant opens a read-only tool. Keep it out of workspace pins and history.
  const workspaceList = doc.getElementById("workspaceList");
  let canReviewCoaches = false;
  workspaceList?.addEventListener("click", event => {
    const more = event.target.closest("[data-review-coaches]")?.closest("details");
    if (!more?.open) return;
    more.open = false;
    more.querySelector("summary")?.focus();
    feed.reviewCoaches();
  });
  const canOpenReflections = () => api.getActive() === "session-planner" && Boolean(feed.status().canReflect);
  planner?.addEventListener("click", event => {
    if (!event.target.closest("[data-session-open-reflections]")) return;
    if (!canOpenReflections()) return updateBell();
    feed.reflect();
  });
  const review = api.bindReviewReminders?.({ api, owner: scope, onChange });
  const account = createReminderAccount({
    win: doc.defaultView, scope, history, today: () => api.dashboard.getTodayValue(),
    onChange,
  });
  function pending() {
    const current = scope();
    const actions = feed.rows();
    const rows = [...actions.filter(row => !row.sticky), ...(current ? getHomeReminders(api) : [])];
    // Private reminders never enter Home search, dashboard tasks or the schedule.
    const due = review?.rows() || [];
    rows.unshift(...due);
    const unread = history.unread(current, rows);
    const receipts = rows.map(row => row.type === "review" ? { type: row.type, id: row.id, keywords: "" } : row);
    const waiting = account.observe(current, receipts);
    const visible = [...nutrition.rows(), ...actions.filter(row => row.sticky)];
    if (!waiting) visible.push(...unread);
    settled = !(waiting || review?.checking() || feed.status().loading);
    const checking = !visible.length && !settled;
    visible.sort((a, b) => (a.priority ?? 6) - (b.priority ?? 6));
    return { unread: checking ? null : visible, due: waiting ? [] : due };
  }
  function updateBell(rows = pending().unread) {
    const allowed = Boolean(feed.status().canReadCoaches);
    if (allowed !== canReviewCoaches) {
      canReviewCoaches = allowed;
      doc.dispatchEvent(new CustomEvent("platform:coach-reader-access", { detail: allowed }));
    }
    // The planner replaces its toolbar when the date or training mode changes.
    planner?.toggleAttribute("data-can-reflect", canOpenReflections());
    const unreadSupport = support.observe();
    const unread = unreadSupport || Boolean(rows?.some(isUnreadNotice));
    const empty = results.querySelector("[data-no-reminders]");
    if (empty) empty.hidden = unreadSupport;
    bell.toggleAttribute("data-unread", unread);
    bell.setAttribute("aria-label", unread ? "Notifications, unread" : "Notifications");
    // Only the bell dialog may display private follow-ups.
    const owner = scope();
    const visible = owner && api.getActive() === "home";
    const generalRows = rows?.filter(row => row.type !== "nutrition");
    banners(owner, generalRows, settled, dialog.open || Boolean(openedFor), feed.status().partial);
    if (launchBell && visible && settled && !openedFor && !doc.querySelector("dialog[open]")) {
      launchBell = false;
      const url = new URL(win.location.href);
      url.searchParams.delete("staffNotices");
      win.history.replaceState(win.history.state, "", url.href);
      queueMicrotask(() => { if (owner === scope() && api.getActive() === "home") openNotifications(); });
    }
    const publicRows = visible ? generalRows?.filter(row => row.type !== "review") : [];
    updateHome(visible ? owner : "", publicRows?.map(row => ({
      ...row, key: reminderKey(row),
    })), visible ? feed.status() : {});
  }
  // Only count rows actually shown in this snapshot. New arrivals and rows below the fold stay unread.
  function rememberVisible() {
    if (!dialog.open || !items.length) return;
    const viewport = results.getBoundingClientRect();
    const notifications = results.querySelectorAll("[data-notice-index]");
    items.forEach((row, index) => {
      if (row.sticky || viewed.has(row)) return;
      const rect = notifications[index].getBoundingClientRect();
      const visible = Math.min(rect.bottom, viewport.bottom) - Math.max(rect.top, viewport.top);
      if (rect.height && visible >= rect.height / 2) viewed.add(row);
    });
  }
  function acknowledge(rows, owner = openedFor) {
    rows = rows.filter(row => !row.sticky);
    if (!owner || scope() !== owner || !rows.length) return;
    history.acknowledge(owner, rows, api.dashboard.getTodayValue());
    account.push();
    updateBell();
  }
  function dismiss() {
    rememberVisible();
    acknowledge([...viewed]);
    dialog.close();
  }
  function resultContent(el, row) {
    if (row.senders) {
      el.dataset.noticeKind = row.kind;
      el.classList.add("has-senders");
      el.innerHTML = renderFeedbackNotice(row);
      return;
    }
    el.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${symbols[row.type]}"/></svg>
      <span><strong></strong><small></small></span>${row.type === "task" || (row.kind && !row.action) ? "" : '<span aria-hidden="true">›</span>'}`;
    el.querySelector("strong").textContent = row.title;
    if (row.kind) {
      el.dataset.noticeKind = row.kind;
      el.querySelector("svg").outerHTML = homeIcon(row.icon);
    }
    el.querySelector("small").textContent = row.detail;
  }
  function render() {
    if (!openedFor || openedFor !== scope()) return dialog.close();
    const { unread: ready, due } = pending();
    items = ready || [];
    reviewGroups = ready && due.length ? review.groups(due, ready) : [];
    viewed.clear();
    updateBell(ready);
    results.replaceChildren();
    footer.hidden = !items.some(row => !row.sticky);
    reviewGroups.forEach((group, index) => {
      const button = doc.createElement("button");
      button.type = "button";
      button.className = "coach-tool-result";
      button.dataset.reviewGroup = String(index);
      resultContent(button, group);
      const link = doc.createElement("small");
      link.textContent = "View follow-ups";
      button.querySelector("span").append(link);
      results.append(button);
    });
    if (!items.length && !reviewGroups.length) {
      const empty = doc.createElement("p");
      empty.setAttribute("role", "status");
      empty.textContent = !ready ? "Checking notifications…" : feed.status().partial ? "Some notifications are unavailable" : "No new notifications";
      if (ready && !feed.status().partial) {
        empty.dataset.noReminders = "";
        empty.hidden = support.observe();
      }
      results.append(empty);
    }
    items.forEach((row, index) => {
      const passive = row.type === "task" || (row.kind && !row.action);
      const el = doc.createElement(passive ? "div" : "button");
      el.className = "coach-tool-result";
      if (!passive) {
        el.type = "button";
        el.dataset.choice = String(index);
      }
      resultContent(el, row);
      el.dataset.noticeIndex = String(index);
      el.toggleAttribute("data-unread", isUnreadNotice(row));
      results.append(el);
    });
    results.scrollTop = 0;
    rememberVisible();
  }
  function openNotifications() {
    if (!scope() || dialog.open || doc.querySelector("dialog[open]")) return;
    openedFor = scope();
    support.onOpen();
    review?.checkOnOpen();
    feed.checkOnOpen();
    account.checkOnOpen();
    homeSearch.close();
    doc.querySelectorAll(".platform-nav-more[open], .home-season-disclosure[open]").forEach(el => el.open = false);
    render();
    dialog.showModal();
    rememberVisible();
    dialog.querySelector("[data-close]").focus();
  }
  function choose(index) {
    const row = items[index];
    if (!row || !openedFor || scope() !== openedFor) return dialog.close();
    // Check current permissions and record visibility again, even for an already open dialog.
    const current = pending().unread?.find(item => reminderKey(item) === reminderKey(row) && item.title === row.title);
    if (!current || current.playerId !== row.playerId) return render();
    // Opening one item is not an acknowledgement of its neighbours.
    acknowledge([current]);
    dialog.close();
    activate(current);
  }
  function openReviewGroup(index) {
    const group = reviewGroups[index];
    if (!group || !openedFor || scope() !== openedFor) return dialog.close();
    const { due, unread } = pending();
    if (!unread || !review.groups(due, unread).some(row => row.id === group.id && row.detail === group.detail)) return render();
    dismiss();
    review.activate(group.id, true);
  }
  function activate(row) {
    const go = id => api.setActive(id) !== false && api.getActive() === id;
    if (row.kind === "nutrition-adjustment") return nutrition.open(row.id);
    if (row.kind === "training-review") return feed.reflect(row.date);
    if (row.kind === "schedule-change") {
      if (api.getActive() === "home" || go("home")) api.dashboard.selectHomeDay(row.date);
      return;
    }
    if (row.kind) {
      if (row.action && go(row.workspace)) openNoticeDestination(row, api);
      return;
    }
    switch (row.type) {
      case "review": review?.activate(row.id); break;
      case "date": if (go("schedule")) api.openDate(row.id); break;
      case "session": if (go("session-planner")) api.openSession(row.id); break;
      case "player": if (go("player-profiles")) api.openPlayer(row.id); break;
      case "meeting": api.meetingButton(row.id)?.click(); break;
      case "leaderboard": api.leaderboardButton()?.click(); break;
      case "workspace": go(row.id); break;
    }
  }

  const homeSearch = bindHomeSearch({ api, scope, activate, resultContent });
  bell.addEventListener("click", openNotifications);
  results.addEventListener("scroll", rememberVisible, { passive: true });
  doc.defaultView.addEventListener("pagehide", () => {
    if (dialog.open) dismiss();
  });
  doc.defaultView.addEventListener("storage", event => {
    if (event.key !== reminderStorageKey(scope())) return;
    if (dialog.open) render();
    else updateBell();
  });
  dialog.addEventListener("cancel", event => {
    event.preventDefault();
    dismiss();
  });
  dialog.addEventListener("click", event => {
    if (support.contains(event.target)) return;
    const button = event.target.closest("button");
    if (!button) {
      const rect = dialog.getBoundingClientRect();
      if (event.target === dialog && (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom)) dismiss();
      return;
    }
    if (button.hasAttribute("data-close")) return dismiss();
    if (button.hasAttribute("data-review-group")) return openReviewGroup(Number(button.dataset.reviewGroup));
    if (button.hasAttribute("data-ack")) {
      if (!openedFor || openedFor !== scope()) return dialog.close();
      acknowledge(items);
      render();
      dialog.querySelector("[data-close]").focus();
      return;
    }
    choose(Number(button.dataset.choice));
  });
  dialog.addEventListener("close", () => {
    if (dialog.open) return;
    items = [];
    reviewGroups = [];
    viewed.clear();
    openedFor = "";
    results.replaceChildren();
  });
  dialog.addEventListener("keydown", event => {
    event.stopPropagation();
    if (event.isComposing) return;
    if (event.key === "Escape") {
      event.preventDefault();
      dismiss();
      return;
    }
    if (support.contains(event.target) || !["ArrowDown", "ArrowUp"].includes(event.key)) return;
    const buttons = [...results.querySelectorAll("button")];
    if (!buttons.length) return;
    event.preventDefault();
    const index = buttons.indexOf(doc.activeElement);
    const next = event.key === "ArrowDown" ? index + 1 : index <= 0 ? buttons.length - 1 : index - 1;
    buttons[next % buttons.length].focus();
  });
  const observer = new MutationObserver(() => {
    if (dialog.open && scope() !== openedFor) dialog.close();
    homeSearch.refresh();
    if (dialog.open && (reviewGroups.length || items.some(row => row.type === "review" || row.type === "nutrition"))) render();
    else updateBell();
  });
  observer.observe(hub, { attributes: true, attributeFilter: ["hidden"] });
  const grid = doc.getElementById("dashboardGrid");
  if (grid) observer.observe(grid, { childList: true });
  observer.observe(doc.body, { attributes: true, attributeFilter: ["data-active-workspace"] });
  updateBell();
}
