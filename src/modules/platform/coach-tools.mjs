import { getCoachResults, getHomeReminders } from "./coach-search.mjs";

const symbols = {
  meeting: "M3 3h18v13H3zM12 16v5M7 21h10M7 8h10M7 11h6",
  workspace: "M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z",
  chat: "M3 4h18v13H8l-5 4zM7 9h10M7 12h6",
  task: "M4 4h16v16H4zM8 12l3 3 6-6",
  date: "M3 5h18v16H3zM8 3v5M16 3v5M3 10h18M7 14h3M14 14h3",
  player: "M4 21a8 7 0 0 1 16 0M16 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0",
  session: "M3 4h18v16H3zM12 4v16M3 9h4v6H3M21 9h-4v6h4",
  leaderboard: "M7 3h10v6a5 5 0 0 1-10 0zM7 6H3v2a4 4 0 0 0 5 4M17 6h4v2a4 4 0 0 1-5 4M12 14v7M7 21h10",
};

export function bindCoachTools(options) {
  const { doc } = options;
  const search = doc.getElementById("coachSearch");
  const bell = doc.getElementById("homeNotifications");
  const hub = doc.getElementById("hubShell");
  if (!search || !bell || !hub) return;
  const launcher = () => doc.querySelector("#dashboardChatWidgetRoot .dashboard-chat-launcher[data-dashboard-chat-widget-toggle]");
  const api = {
    ...options,
    chatBadge: () => launcher()?.querySelector(".dashboard-chat-header-badge.is-unread")?.textContent.trim(),
    meetingButton: type => doc.querySelector(`#dashboardGrid [data-dashboard-presentation-type="${type}"] [data-dashboard-open-presentation]`),
    leaderboardButton: () => doc.querySelector("#dashboardGrid [data-leaderboard-home-open]"),
  };
  const scope = () => {
    if (hub.hidden) return "";
    const user = api.getUser();
    return user?.id ? JSON.stringify([user.id, api.getTeam(user)?.id || user.teamId || ""]) : "";
  };
  const dialog = doc.createElement("dialog");
  dialog.className = "coach-tools-dialog";
  dialog.setAttribute("aria-labelledby", "coachToolsTitle");
  dialog.innerHTML = `
    <header><h2 id="coachToolsTitle"></h2><button type="button" aria-label="Close" data-close>×</button></header>
    <input type="search" autocomplete="off" aria-label="Search Football Science" placeholder="Player, match, date or workspace" maxlength="96">
    <div class="coach-tool-results"></div>
    <footer><button type="button" data-ack>Mark reminders as read</button></footer>`;
  doc.body.append(dialog);
  search.querySelector("kbd").textContent = /Mac|iPad|iPhone/.test(doc.defaultView?.navigator?.platform || "") ? "⌘ K" : "Ctrl K";
  const input = dialog.querySelector("input");
  const results = dialog.querySelector(".coach-tool-results");
  const footer = dialog.querySelector("footer");
  let openedFor = "";
  let notifications = false;
  let items = [];
  // Acknowledgement only affects this device's Home reminders, never Chat receipts.
  const storageKey = () => "fs-home-reminders-v1:" + scope();
  const key = row => JSON.stringify([row.type, row.id, row.keywords]);
  function seen() {
    try {
      const list = JSON.parse(doc.defaultView.localStorage.getItem(storageKey()));
      return new Set(Array.isArray(list) ? list : []);
    } catch { return new Set(); }
  }
  let pendingReminders = false;
  function showUnread() {
    const unread = pendingReminders || Boolean(api.chatBadge());
    bell.toggleAttribute("data-unread", unread);
    bell.setAttribute("aria-label", unread ? "Notifications, unread" : "Notifications");
  }
  function updateBell() {
    if (hub.hidden || api.getActive() !== "home" || !scope()) {
      pendingReminders = false;
      bell.removeAttribute("data-unread");
      return;
    }
    const known = seen();
    pendingReminders = getHomeReminders(api).some(row => row.type !== "chat" && !known.has(key(row)));
    showUnread();
  }
  function readItems() {
    return notifications ? getHomeReminders(api) : getCoachResults(api, input.value);
  }
  function render() {
    if (!openedFor || openedFor !== scope()) return dialog.close();
    items = readItems();
    const known = notifications ? seen() : new Set();
    results.replaceChildren();
    footer.hidden = !notifications || !items.some(row => row.type !== "chat" && !known.has(key(row)));
    if (!items.length) {
      const empty = doc.createElement("p");
      empty.setAttribute("role", "status");
      empty.textContent = notifications ? "No new notifications" : "No results";
      results.append(empty);
    }
    items.forEach((row, index) => {
      const passive = row.type === "task";
      const el = doc.createElement(passive ? "div" : "button");
      el.className = "coach-tool-result";
      if (!passive) {
        el.type = "button";
        el.dataset.choice = String(index);
      }
      el.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${symbols[row.type]}"/></svg>
        <span><strong></strong><small></small></span>${passive ? "" : '<span aria-hidden="true">›</span>'}`;
      el.querySelector("strong").textContent = row.title;
      el.querySelector("small").textContent = row.detail;
      el.toggleAttribute("data-unread", notifications && (row.type === "chat" || !known.has(key(row))));
      results.append(el);
    });
    results.scrollTop = 0;
  }
  function open(asNotifications) {
    if (!scope() || dialog.open || doc.querySelector("dialog[open]")) return;
    openedFor = scope();
    notifications = asNotifications;
    input.value = "";
    input.hidden = notifications;
    dialog.classList.toggle("is-reminders", notifications);
    dialog.querySelector("h2").textContent = notifications ? "Notifications" : "Search Football Science";
    doc.querySelectorAll(".platform-nav-more[open], .home-season-disclosure[open]").forEach(el => el.open = false);
    render();
    dialog.showModal();
    (notifications ? dialog.querySelector("[data-close]") : input).focus();
  }
  function choose(index) {
    const row = items[index];
    if (!row || !openedFor || scope() !== openedFor) return dialog.close();
    // Check current permissions and record visibility again, even for an already open dialog.
    if (!readItems().some(item => item.type === row.type && item.id === row.id && item.title === row.title)) return render();
    dialog.close();
    const go = id => api.setActive(id) !== false && api.getActive() === id;
    switch (row.type) {
      case "date": if (go("schedule")) api.openDate(row.id); break;
      case "session": if (go("session-planner")) api.openSession(row.id); break;
      case "player": if (go("player-profiles")) api.openPlayer(row.id); break;
      case "meeting": api.meetingButton(row.id)?.click(); break;
      case "leaderboard": api.leaderboardButton()?.click(); break;
      case "chat": launcher()?.click(); break;
      case "workspace": go(row.id); break;
    }
  }

  search.addEventListener("click", () => open(false));
  bell.addEventListener("click", () => open(true));
  input.addEventListener("input", render);
  dialog.addEventListener("click", event => {
    const button = event.target.closest("button");
    if (!button) {
      const rect = dialog.getBoundingClientRect();
      if (event.target === dialog && (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom)) dialog.close();
      return;
    }
    if (button.hasAttribute("data-close")) return dialog.close();
    if (button.hasAttribute("data-ack")) {
      if (!openedFor || openedFor !== scope()) return dialog.close();
      const keys = [...seen(), ...items.filter(item => item.type !== "chat").map(key)].slice(-100);
      try { doc.defaultView.localStorage.setItem(storageKey(), JSON.stringify(keys)); }
      catch { return; }
      updateBell();
      render();
      dialog.querySelector("[data-close]").focus();
      return;
    }
    choose(Number(button.dataset.choice));
  });
  dialog.addEventListener("close", () => {
    if (dialog.open) return;
    items = [];
    openedFor = "";
    results.replaceChildren();
    input.value = "";
  });
  dialog.addEventListener("keydown", event => {
    event.stopPropagation();
    if (event.isComposing) return;
    if (event.key === "Escape") {
      // Escape normally only clears a non-empty search input in Chromium.
      event.preventDefault();
      dialog.close();
      return;
    }
    if (event.key === "Enter" && event.target === input && items.length) {
      event.preventDefault();
      choose(0);
    }
    if (!["ArrowDown", "ArrowUp"].includes(event.key)) return;
    const buttons = [...results.querySelectorAll("button")];
    if (!buttons.length) return;
    event.preventDefault();
    const index = buttons.indexOf(doc.activeElement);
    if (index === 0 && event.key === "ArrowUp" && !notifications) return input.focus();
    const next = event.key === "ArrowDown" ? index + 1 : index <= 0 ? buttons.length - 1 : index - 1;
    buttons[next % buttons.length].focus();
  });
  doc.addEventListener("keydown", event => {
    if (event.defaultPrevented || event.repeat || event.isComposing || event.altKey || event.shiftKey) return;
    if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== "k") return;
    if (event.target?.closest?.("input, textarea, select, [contenteditable], [role=dialog]") || !scope()) return;
    if (doc.querySelector("dialog[open], [role=dialog][aria-modal=true]:not([hidden])") || !search.getClientRects().length) return;
    event.preventDefault();
    open(false);
  });
  const observer = new MutationObserver(() => {
    if (dialog.open && (scope() !== openedFor || (notifications && api.getActive() !== "home"))) dialog.close();
    updateBell();
  });
  observer.observe(hub, { attributes: true, attributeFilter: ["hidden"] });
  const grid = doc.getElementById("dashboardGrid");
  if (grid) observer.observe(grid, { childList: true });
  const chat = doc.getElementById("dashboardChatWidgetRoot");
  if (chat) new MutationObserver(showUnread).observe(chat, { childList: true });
  observer.observe(doc.body, { attributes: true, attributeFilter: ["data-active-workspace"] });
  updateBell();
}
