import { getCoachResults, getCoachSearchFilters } from "./coach-search.mjs";
import { homeIcon } from "../home/home-icons.mjs";

export function bindHomeSearch({ api, scope, activate, resultContent }) {
  const { doc } = api;
  const input = doc.getElementById("coachSearch");
  const list = doc.getElementById("coachSearchResults");
  const root = input.closest(".home-search");
  const status = root.querySelector('[role="status"]');
  const clear = root.querySelector(".home-search-clear");
  const filters = root.querySelector(".home-search-filters");
  const hints = {
    all: [input.placeholder, "Name, number or date"],
    player: ["Search by name, position or #7", "Name or #7"],
    session: ["Search by session or date", "Session or date"],
    match: ["Search by opponent or date", "Opponent or date"],
  };
  let filter = "all";
  let fieldWidth = input.clientWidth;
  function showHint() {
    input.placeholder = fieldWidth >= 276 ? hints[filter][0] : fieldWidth >= 165 ? hints[filter][1] : "Search";
  }
  new ResizeObserver(([entry]) => {
    fieldWidth = entry.contentRect.width;
    showHint();
  }).observe(input);
  root.querySelector("kbd").textContent = /Mac|iPad|iPhone/.test(doc.defaultView.navigator.platform) ? "⌘ K" : "Ctrl K";
  const homeScope = () => api.getActive() === "home" ? scope() : "";
  let openedFor = "";
  let rows = [];
  let active = -1;

  function close() {
    openedFor = "";
    filter = "all";
    filters.hidden = true;
    showHint();
    active = -1;
    rows = [];
    input.value = "";
    input.setAttribute("aria-expanded", "false");
    input.removeAttribute("aria-activedescendant");
    root.classList.remove("is-searching");
    clear.hidden = true;
    list.hidden = true;
    list.replaceChildren();
    status.textContent = "";
  }

  function highlight(index) {
    list.children[active]?.setAttribute("aria-selected", "false");
    active = index;
    const option = list.children[index];
    if (!option) return input.removeAttribute("aria-activedescendant");
    option.setAttribute("aria-selected", "true");
    input.setAttribute("aria-activedescendant", option.id);
    option.scrollIntoView({ block: "nearest" });
  }

  function refresh() {
    if (!openedFor) return;
    if (openedFor !== homeScope()) return close();
    const term = input.value.trim();
    const available = getCoachSearchFilters(api);
    if (!available.includes(filter)) filter = "all";
    filters.hidden = available.length < 2;
    for (const button of filters.children) {
      button.hidden = !available.includes(button.dataset.searchFilter);
      button.setAttribute("aria-pressed", String(filter === button.dataset.searchFilter));
    }
    showHint();
    rows = getCoachResults(api, term, filter);
    const options = rows.map((row, index) => {
      const el = doc.createElement("div");
      el.id = "coach-result-" + index;
      el.dataset.choice = String(index);
      el.dataset.kind = row.eventType || row.type;
      el.setAttribute("role", "option");
      el.setAttribute("aria-selected", "false");
      resultContent(el, row);
      if (row.eventType === "match") el.querySelector("svg").outerHTML = homeIcon("flag");
      if (row.type === "session") el.querySelector("svg").outerHTML = homeIcon("pitch");
      return el;
    });
    list.replaceChildren(...options);
    list.scrollTop = 0;
    clear.hidden = !input.value;
    status.textContent = !rows.length ? (term ? "No results. Try a different search." : "No results in this category.")
      : !term && filter === "all" ? "Quick links"
      : rows.length === 1 ? "1 result" : rows.length === 30 ? "Top 30 results" : rows.length + " results";
    active = -1;
    highlight((term || filter !== "all") && rows.length ? 0 : -1);
  }

  function open() {
    if (openedFor) return;
    const current = homeScope();
    if (!current || !input.getClientRects().length || doc.querySelector("dialog[open]")) return;
    doc.querySelectorAll(".platform-nav-more[open], .home-season-disclosure[open]").forEach(el => el.open = false);
    openedFor = current;
    root.classList.add("is-searching");
    input.setAttribute("aria-expanded", "true");
    list.hidden = false;
    refresh();
  }

  function choose(index) {
    if (!openedFor || openedFor !== homeScope()) return close();
    const row = rows[index];
    if (!row) return;
    // A team, permission or season can change while suggestions are visible.
    const current = getCoachResults(api, input.value, filter).find(item =>
      item.type === row.type && item.id === row.id && item.title === row.title && item.detail === row.detail);
    if (!current) return refresh();
    close();
    activate(current);
  }

  input.addEventListener("focus", open);
  input.parentElement.addEventListener("click", event => {
    if (!event.target.closest("button")) {
      input.focus();
      open();
    }
  });
  input.addEventListener("input", () => openedFor ? refresh() : open());
  filters.addEventListener("mousedown", event => event.preventDefault());
  filters.addEventListener("click", event => {
    const button = event.target.closest("[data-search-filter]");
    if (!openedFor || !button || button.hidden) return;
    filter = button.dataset.searchFilter;
    input.focus({ preventScroll: true });
    refresh();
  });
  root.addEventListener("keydown", event => {
    if (event.isComposing || !["Escape", "ArrowUp", "ArrowDown", "Enter"].includes(event.key)) return;
    if (event.target !== input && event.key !== "Escape") return;
    event.stopPropagation();
    event.preventDefault();
    if (event.key === "Escape") {
      input.focus();
      return close();
    }
    open();
    if (event.key === "Enter") return choose(active);
    if (!rows.length) return;
    const next = event.key === "ArrowDown" ? active + 1 : active <= 0 ? rows.length - 1 : active - 1;
    highlight(next % rows.length);
  });
  // Keep keyboard focus in the field while selecting by pointer.
  list.addEventListener("mousedown", event => event.preventDefault());
  list.addEventListener("click", event => {
    const option = event.target.closest("[data-choice]");
    if (option) choose(Number(option.dataset.choice));
  });
  clear.addEventListener("mousedown", event => event.preventDefault());
  clear.addEventListener("click", () => {
    input.value = "";
    input.focus();
    refresh();
  });
  root.addEventListener("focusout", event => {
    if (openedFor && !root.contains(event.relatedTarget)) close();
  });
  doc.addEventListener("pointerdown", event => {
    if (openedFor && !root.contains(event.target)) close();
  }, true);
  doc.addEventListener("keydown", event => {
    if (event.defaultPrevented || event.repeat || event.isComposing || event.altKey || event.shiftKey) return;
    if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== "k" || !homeScope()) return;
    if (event.target !== input && event.target.closest?.("input, textarea, select, [contenteditable], [role=dialog]")) return;
    if (doc.querySelector("dialog[open], [role=dialog][aria-modal=true]:not([hidden])") || !input.getClientRects().length) return;
    event.preventDefault();
    input.focus();
    input.select();
    open();
  });
  doc.defaultView.addEventListener("platform:user-change", close);
  return { close, refresh };
}
