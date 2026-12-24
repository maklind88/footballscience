import { escapeHtml as esc } from "../../core/runtime-ui-helpers.mjs";
import { homeIcon } from "./home-icons.mjs";
import { renderBirthdayAvatar as renderPlayerAvatar } from "./home-birthdays.mjs";

export function renderHomeNotificationMount() {
  return `<section class="home-notifications" aria-labelledby="homeTodoTitle" data-home-notifications>
    <header>
      <span class="home-symbol is-todo">${homeIcon("checklist")}</span>
      <div class="home-todo-title">
        <h2 id="homeTodoTitle">To-do</h2>
        <span data-todo-summary>Tasks &amp; updates</span>
      </div>
      <button type="button" data-notices-all aria-haspopup="dialog">View all ${homeIcon("right")}</button>
    </header>
    <div class="home-notice-body" aria-live="polite"><p role="status">Checking notifications…</p></div>
    <button type="button" data-reflections aria-haspopup="dialog" hidden>
      <span class="home-symbol">${homeIcon("notebook")}</span>
      Training reflections ${homeIcon("right")}
    </button>
  </section>`;
}

function badge(row) {
  const icon = row.icon || "task";
  return `<span class="home-symbol is-${row.tone || icon}">${homeIcon(icon)}</span>`;
}

function noticeArrow(unread) {
  const dot = unread ? '<span class="home-unread-dot"><span class="home-sr">Unread</span></span>' : "";
  return dot + homeIcon("right");
}

export function renderFeedbackNotice(row, unread = false) {
  const photos = row.senders.map(p => renderPlayerAvatar(p, "home-sender-photo")).join("");
  return `<span class="home-sender-stack" aria-hidden="true">${photos}
      <span class="home-sender-bubble">${homeIcon("feedback")}</span>
    </span>
    <span class="home-sender-copy">
      <span><strong>${esc(row.title)}</strong>${row.senderTag ? `<span class="home-sender-tag">${esc(row.senderTag)}</span>` : ""}</span>
      <small>${esc(row.detail)}</small>
    </span>${noticeArrow(unread)}`;
}

export function isUnreadNotice(row) {
  // Receipts filter ordinary updates. Only these two persistent sources explicitly report new messages.
  return !row.sticky || row.kind === "reflections" || row.kind === "body-medical";
}

function todoSummary(rows) {
  if (!rows?.length) return "Tasks & updates";
  const tasks = rows.filter(row => row.type === "task" || !isUnreadNotice(row)).length;
  const updates = rows.length - tasks;
  return [
    tasks && (tasks === 1 ? "1 task" : tasks + " tasks"),
    updates && (updates === 1 ? "1 update" : updates + " updates"),
  ].filter(Boolean).join(" · ");
}

function entry(row, index) {
  const unread = isUnreadNotice(row);
  if (row.senders) return `<button type="button" class="home-notice has-senders" data-notice-index="${index}"
    data-notice-kind="reflections">${renderFeedbackNotice(row, unread)}</button>`;
  return `<button type="button" class="home-notice" data-notice-index="${index}" data-notice-kind="${row.kind || "task"}">
    ${badge(row)}
    <span class="home-copy"><strong>${esc(row.title)}</strong><small>${esc(row.detail)}</small></span>
    ${row.time ? `<time>${esc(row.time)}</time>` : ""}${noticeArrow(unread)}
  </button>`;
}

function details(row) {
  return `<div class="home-notice-detail">
    <button type="button" data-notice-back>${homeIcon("prev")}Back</button>
    <div>${badge(row)}<strong>${esc(row.title)}</strong></div>
    <small>${row.changed ? esc(row.changed) + " · " : ""}${esc(row.detail)}</small>
    ${row.players?.length ? `<ul>${row.players.map((player, i) =>
      `<li><button type="button" data-notice-open data-player-index="${i}">${esc(player.name)} ${homeIcon("right")}</button></li>`).join("")}</ul>` : ""}
    <footer>
      ${row.sticky ? "" : `<button type="button" data-notice-read>${homeIcon("check")}${row.changed ? "Confirm" : "Mark as read"}</button>`}
      ${row.action ? `<button type="button" data-notice-open>${esc(row.action)} ${homeIcon("go")}</button>` : ""}
    </footer>
  </div>`;
}

// The bell owns permissions, read receipts and navigation. A preview never marks a row read.
export function createHomeNotifications({ doc, openAll, onRead, onReflect }) {
  let root, selected, owner, lastMarkup, partial;
  let preview = [];

  function show() {
    const html = selected ? details(selected)
      : preview === null ? '<p role="status">Checking notifications…</p>'
      : preview.length ? preview.map(entry).join("")
      : partial ? '<p role="status">Some notifications are unavailable</p>'
      : '<div class="home-todo-clear" role="status"><strong>You’re up to date</strong></div>';
    if (lastMarkup === html) return;
    lastMarkup = html;
    root.querySelector(".home-notice-body").innerHTML = html;
  }

  function click(event) {
    const button = event.target.closest("button");
    if (!button || !root?.contains(button)) return;
    if (button.hasAttribute("data-notices-all")) return openAll();
    if (button.hasAttribute("data-reflections")) return onReflect(owner);
    if (button.hasAttribute("data-notice-index")) {
      selected = preview?.[Number(button.dataset.noticeIndex)];
      if (selected?.kind === "training-review" || (selected?.kind === "reflections" && selected.playerId)) {
        const row = selected;
        selected = null;
        return onRead(owner, row, true, row.playerId);
      }
      show();
      root.querySelector("[data-notice-back]")?.focus();
      return;
    }
    if (!selected) return;
    const row = selected;
    const index = preview.indexOf(row);
    selected = null;
    if (!button.hasAttribute("data-notice-back")) {
      const player = row.players?.[Number(button.dataset.playerIndex)];
      onRead(owner, row, button.hasAttribute("data-notice-open"), player?.id);
      if (button.hasAttribute("data-notice-open")) return;
    }
    show();
    (root.querySelector(`[data-notice-index="${index}"]`) || root.querySelector("[data-notices-all]")).focus();
  }

  return function update(scope, rows, status = {}) {
    const next = doc.querySelector("#dashboardGrid [data-home-notifications]");
    if (next !== root) {
      root?.removeEventListener("click", click);
      root = next;
      root?.addEventListener("click", click);
      lastMarkup = selected = null;
    }
    if (scope !== owner) selected = null;
    owner = scope;
    partial = status.partial;
    preview = rows?.slice(0, 3) ?? null;
    if (!root) return;
    root.querySelector("[data-reflections]").hidden = !owner || !status.canReflect;
    const summary = root.querySelector("[data-todo-summary]");
    const label = todoSummary(partial ? null : rows);
    if (summary.textContent !== label) summary.textContent = label;
    if (selected) selected = preview?.find(row => row.key === selected.key && row.title === selected.title);
    show();
  };
}
