import { escapeHtml as esc } from "../../core/runtime-ui-helpers.mjs";
import { homeIcon } from "./home-icons.mjs";

export function renderHomeNotificationMount() {
  return `<section class="home-notifications" aria-label="Notifications" data-home-notifications>
    <header>
      <span class="home-symbol is-bell">${homeIcon("bell")}</span>
      <span class="home-notice-count" hidden></span>
      <button type="button" data-notices-all aria-haspopup="dialog">View all ${homeIcon("right")}</button>
    </header>
    <div class="home-notice-body" aria-live="polite"><p role="status">Checking notifications…</p></div>
  </section>`;
}

function badge(row) {
  const icon = row.type === "task" ? "task" : row.detail.startsWith("Match") ? "flag" : "pitch";
  return `<span class="home-symbol is-${icon}">${homeIcon(icon)}</span>`;
}

function entry(row, index) {
  return `<button type="button" class="home-notice" data-notice-index="${index}">
    ${badge(row)}
    <span class="home-copy"><strong>${esc(row.title)}</strong><small>${esc(row.detail)}</small></span>
    ${row.changed ? '<span class="home-notice-change">New time</span>' : '<span class="home-notice-dot" aria-hidden="true"></span>'}
  </button>`;
}

function details(row) {
  return `<div class="home-notice-detail">
    <button type="button" data-notice-back>${homeIcon("prev")}Back</button>
    <div>${badge(row)}<strong>${esc(row.title)}</strong></div>
    <small>${esc(row.detail)}</small>
    <footer>
      <button type="button" data-notice-read>${homeIcon("check")}${row.changed ? "Confirm" : "Mark as read"}</button>
      ${row.type === "date" ? `<button type="button" data-notice-open>Open Schedule ${homeIcon("go")}</button>` : ""}
    </footer>
  </div>`;
}

// The bell owns permissions, read receipts and navigation. A preview never marks a row read.
export function createHomeNotifications({ doc, openAll, onRead }) {
  let root, selected, owner, lastMarkup;
  let preview = [];

  function show() {
    const html = selected ? details(selected)
      : preview === null ? '<p role="status">Checking notifications…</p>'
      : preview.length ? preview.map(entry).join("")
      : `<p role="status">${homeIcon("check")}You’re up to date</p>`;
    if (lastMarkup === html) return;
    lastMarkup = html;
    root.querySelector(".home-notice-body").innerHTML = html;
  }

  function click(event) {
    const button = event.target.closest("button");
    if (!button || !root?.contains(button)) return;
    if (button.hasAttribute("data-notices-all")) return openAll();
    if (button.hasAttribute("data-notice-index")) {
      selected = preview?.[Number(button.dataset.noticeIndex)];
      show();
      root.querySelector("[data-notice-back]")?.focus();
      return;
    }
    if (!selected) return;
    const row = selected;
    const index = preview.indexOf(row);
    selected = null;
    if (!button.hasAttribute("data-notice-back")) {
      onRead(owner, row, button.hasAttribute("data-notice-open"));
      if (button.hasAttribute("data-notice-open")) return;
    }
    show();
    (root.querySelector(`[data-notice-index="${index}"]`) || root.querySelector("[data-notices-all]")).focus();
  }

  return function update(scope, rows) {
    const next = doc.querySelector("#dashboardGrid [data-home-notifications]");
    if (next !== root) {
      root?.removeEventListener("click", click);
      root = next;
      root?.addEventListener("click", click);
      lastMarkup = selected = null;
    }
    if (scope !== owner) selected = null;
    owner = scope;
    preview = rows?.slice(0, 3) ?? null;
    if (!root) return;
    if (selected) selected = preview?.find(row => row.key === selected.key && row.title === selected.title);
    const count = root.querySelector(".home-notice-count");
    count.hidden = !rows?.length;
    count.textContent = rows?.length ? String(rows.length) : "";
    show();
  };
}
