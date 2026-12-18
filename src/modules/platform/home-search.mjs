import { getCoachResults } from "./coach-search.mjs";

export function bindHomeSearch({ api, scope, activate, resultContent }) {
  const { doc } = api;
  const input = doc.getElementById("coachSearch");
  const list = doc.getElementById("coachSearchResults");
  const root = input.closest(".home-search");
  const status = root.querySelector('[role="status"]');
  const clear = root.querySelector(".home-search-clear");
  // The season label and sidebar can change the space available at the same viewport width.
  const longHint = input.placeholder;
  new ResizeObserver(([entry]) => {
    const width = entry.contentRect.width;
    input.placeholder = width >= 260 ? longHint : width >= 188 ? "Name, number or date" : "Search";
  }).observe(input);
  root.querySelector("kbd").textContent = /Mac|iPad|iPhone/.test(doc.defaultView.navigator.platform) ? "⌘ K" : "Ctrl K";
  const homeScope = () => api.getActive() === "home" ? scope() : "";
  let openedFor = "";
  let rows = [];
  let active = -1;

  function close() {
    openedFor = "";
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
    rows = getCoachResults(api, term);
    const options = rows.map((row, index) => {
      const el = doc.createElement("div");
      el.id = "coach-result-" + index;
      el.dataset.choice = String(index);
      el.setAttribute("role", "option");
      el.setAttribute("aria-selected", "false");
      resultContent(el, row);
      return el;
    });
    list.replaceChildren(...options);
    list.scrollTop = 0;
    clear.hidden = !input.value;
    status.textContent = !rows.length ? "No matches. Try a name, number or date."
      : !term ? "Quick links" : rows.length === 1 ? "1 result" : rows.length === 30 ? "Top 30 results" : rows.length + " results";
    active = -1;
    highlight(term && rows.length ? 0 : -1);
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
    const current = getCoachResults(api, input.value).find(item =>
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
    if (event.key === "Enter") return choose(Math.max(0, active));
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
