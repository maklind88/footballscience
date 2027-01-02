import { customSlideName, slideTitle } from "./presentation-slide-names.mjs";
import { bindFinderReorder, gridStep } from "./presentation-slide-reorder.mjs";
import { createSlideSelection } from "./presentation-slide-selection.mjs";
import { createSlideBatchControls } from "./presentation-slide-batch.mjs";

const icon = paths => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${paths}</svg>`;
const grip = icon('<path stroke-width="3" d="M9 5h.01M15 5h.01M9 12h.01M15 12h.01M9 19h.01M15 19h.01"/>');
const lock = icon('<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 1 1 8 0v3"/>');
const grid = icon('<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>');
const transition = icon('<rect x="2" y="4" width="13" height="11" rx="2"/><path d="M9 15v3a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2v-7a2 2 0 0 0-2-2h-5M6 9.5h5m-2-2 2 2-2 2"/>');

function renderTab(slide, index, active, escape) {
  const title = slideTitle(slide);
  const name = customSlideName(slide);
  const label = name || slide.label;
  const hint = slide.readOnly ? `${title} is generated from player profiles` : dragHint(title);
  return `<button type="button" class="${active ? "is-active" : ""}" ${active ? 'aria-current="page"' : 'tabindex="-1"'}
    data-presentation-goto="${index}" data-presentation-slide-tab data-presentation-slide-index="${index}"
    data-slide-key="${escape(slide.id)}" data-slide-title="${escape(title)}" ${name ? "data-custom-name" : ""}
    aria-haspopup="menu" aria-keyshortcuts="Shift+F10${slide.readOnly ? "" : " F2"}"
    data-editable="${slide.removableOverview ? "delete" : Boolean(slide.infoSlide?.id && !slide.readOnly)}"
    data-presentation-slide-read-only="${Boolean(slide.readOnly)}" draggable="${!slide.readOnly}"
    aria-label="${escape(`Go to ${label}`)}" aria-description="${escape(hint)}">
    <i class="presentation-slide-mini" aria-hidden="true" inert style="--mini-bg:${escape(slide.style?.backgroundColor || "#27333b")}"></i>
    <span>${String(index + 1).padStart(2, "0")}</span>
    <strong>${escape(label)}</strong>
  </button>`;
}

export function renderSlideNavigator({ slides, slideIndex }, escape) {
  return `<footer class="presentation-footer-nav">
    <nav class="presentation-slide-tabs" aria-label="Presentation slides">
      ${slides.map((slide, index) => renderTab(slide, index, index === slideIndex, escape)).join("")}
    </nav>
    <div class="presentation-footer-pager">
      <button type="button" class="presentation-nav-button" data-presentation-prev ${slideIndex <= 0 ? "disabled" : ""} aria-label="Previous slide" title="Previous slide">${icon('<path d="m15 5-7 7 7 7"/>')}</button>
      <button type="button" class="presentation-progress" data-slide-jump aria-haspopup="dialog" aria-label="All slides" aria-describedby="presentationPosition" title="Find a slide">
        ${grid}<span id="presentationPosition"><strong>${slideIndex + 1}</strong> / ${slides.length}</span><span data-slide-selection-count aria-live="polite" hidden></span>
      </button>
      <button type="button" class="presentation-nav-button" data-presentation-next ${slideIndex >= slides.length - 1 ? "disabled" : ""} aria-label="Next slide" title="Next slide">${icon('<path d="m9 5 7 7-7 7"/>')}</button>
    </div>
  </footer>`;
}

const strip = root => root?.querySelector(".presentation-slide-tabs");
const activeTab = nav => nav?.querySelector('[aria-current="page"]');
const dragHint = title => `Drag to reorder ${title}. Command or Ctrl-click to select multiple slides. Shift-click for a range.`;

// Reflect the input without re-rendering the canvas or committing a draft.
export function updateSlideTabTitle(root, input, label) {
  const tab = activeTab(strip(root));
  if (!tab || tab.hasAttribute("data-custom-name") || tab.dataset.slideKey !== input.dataset.presentationInfoId) return;
  const title = input.value.trim() || label;
  tab.dataset.slideTitle = title;
  tab.querySelector("strong").textContent = label;
  tab.setAttribute("aria-label", `Go to ${label}`);
  tab.setAttribute("aria-description", dragHint(title));
}

export function revealActiveSlide(root) {
  const nav = strip(root);
  const active = activeTab(nav);
  if (!active || nav.scrollWidth <= nav.clientWidth) return;
  // Scroll only the strip. Scrolling an ancestor also moves the slide canvas.
  const edge = nav.getBoundingClientRect();
  const rect = active.getBoundingClientRect();
  if (rect.left < edge.left) nav.scrollLeft += Math.floor(rect.left - edge.left);
  else if (rect.right > edge.right) nav.scrollLeft += Math.ceil(rect.right - edge.right);
}

export function retainSlideNavigation(root) {
  const nav = strip(root);
  if (!nav) return null;
  const focused = nav.closest("footer").querySelector("button:focus-visible");
  const control = ["data-presentation-prev", "data-presentation-next", "data-slide-jump"]
    .find(name => focused?.hasAttribute(name));
  return {
    key: activeTab(nav)?.dataset.slideKey,
    left: nav.scrollLeft,
    keyboard: Boolean(focused),
    control,
  };
}

export function restoreSlideNavigation(root, previous) {
  const nav = strip(root);
  if (!nav) return;
  const active = activeTab(nav);
  if (previous) nav.scrollLeft = previous.left;
  if (previous?.key !== active?.dataset.slideKey) revealActiveSlide(root);
  if (previous?.keyboard) {
    const control = previous.control && root.querySelector(`[${previous.control}]:enabled`);
    (control || active)?.focus({ preventScroll: true });
  }
}

// Build the list on demand from the current strip, including after an async refresh.
// Only the live slide button owns navigation, permissions and saving the previous edit.
export function openSlideFinder(root, onClose, thumbnails, order) {
  const doc = root.ownerDocument;
  const dialog = doc.createElement("dialog");
  dialog.className = "presentation-slide-finder";
  dialog.setAttribute("aria-label", "All slides");
  dialog.innerHTML = `<header>${grid}<h2>All slides</h2><span class="presentation-slide-count" aria-live="polite"></span>
    <label class="presentation-slide-search">${icon('<circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/>')}
      <input type="search" aria-label="Find a slide" placeholder="Name or #" autocomplete="off" autofocus>
    </label>
    <button type="button" data-batch-transition aria-haspopup="dialog">${transition}Transition</button>
    <button type="button" class="presentation-slide-select" title="Select slides to move, edit transitions, duplicate or delete" aria-pressed="false">Select</button>
    <button type="button" data-close-finder aria-label="Close slide list">×</button></header>
    <div class="presentation-slide-results"></div>
    <p role="status" hidden>No matching slides</p>
    <div role="alert" hidden></div>
    <div data-transition-notice role="status" hidden></div>`;
  const list = dialog.querySelector(".presentation-slide-results");
  const search = dialog.querySelector("input");
  const count = dialog.querySelector(".presentation-slide-count");
  const afterBatch = copies => {
    if (search.value) {
      search.value = "";
      filter();
    }
    selection.replace(copies);
    const focus = list.querySelector('[aria-pressed="true"]') || list.querySelector("[aria-current]");
    focus?.focus({ preventScroll: true });
    focus?.scrollIntoView({ block: "nearest" });
  };
  const batch = createSlideBatchControls(dialog, list, order, afterBatch);
  const transitions = dialog.querySelector("[data-batch-transition]");
  const notice = dialog.querySelector("[data-transition-notice]");
  const selection = createSlideSelection(() => list, (active, keys) => {
    notice.hidden = true;
    batch.update(active, keys);
  }, { toggle: dialog.querySelector(".presentation-slide-select"), count });
  let closeTransition;
  transitions.onclick = () => {
    if (list.classList.contains("is-reordering")) return;
    batch.cancelDelete();
    dialog.querySelector("[role=alert]").hidden = notice.hidden = true;
    transitions.focus({ preventScroll: true });
    closeTransition = order.transition(selection.keys(), quantity => {
      notice.textContent = `Transition applied to ${quantity} slide${quantity === 1 ? "" : "s"}.`;
      notice.hidden = false;
    });
  };
  const cancelDrag = bindFinderReorder(list, order, dialog.querySelector("[role=alert]"), selection);
  const empty = dialog.querySelector("p");
  const choices = () => [...list.querySelectorAll("button:not([hidden])")];
  // All cells share the same track width. Scale the actual 1280px slides
  // together when the grid reflows, without rebuilding any thumbnails.
  const sizing = new doc.defaultView.ResizeObserver(([entry]) => {
    if (entry.contentRect.width) list.style.setProperty("--mini-width", entry.contentRect.width);
  });

  function filter() {
    const text = search.value.trim().toLowerCase();
    // Keep the search field stationary as results narrow.
    if (!text) dialog.style.height = "";
    else if (dialog.open && !dialog.style.height) dialog.style.height = dialog.offsetHeight + "px";
    const number = /^#?\d+$/.test(text) ? Number(text.replace("#", "")) : null;
    [...list.children].forEach((button, i) => {
      button.hidden = number === null ? !button.dataset.search.includes(text) : number !== i + 1;
    });
    const results = choices();
    selection.refresh();
    empty.hidden = results.length > 0;
    list.hidden = !results.length;
    sizing.disconnect();
    if (results.length) sizing.observe(results[0].querySelector(".presentation-slide-mini"));
    list.scrollTop = 0;
  }

  function refresh() {
    const nav = strip(root);
    if (!nav) return close();
    transitions.hidden = !order?.canTransition?.();
    const focusedKey = doc.activeElement?.dataset.slideKey;
    const top = list.scrollTop;
    const rows = [...nav.children].map(tab => {
      const row = doc.createElement("button");
      row.type = "button";
      row.dataset.slideKey = tab.dataset.slideKey;
      row.dataset.editable = tab.dataset.editable;
      row.draggable = tab.draggable;
      row.setAttribute("aria-description", tab.getAttribute("aria-description"));
      row.setAttribute("aria-haspopup", "menu");
      row.setAttribute("aria-keyshortcuts", tab.getAttribute("aria-keyshortcuts") +
        (row.draggable ? " Alt+ArrowLeft Alt+ArrowRight Alt+ArrowUp Alt+ArrowDown" : ""));
      row.dataset.search = [tab.dataset.slideTitle, tab.querySelector("strong").textContent].join(" ").toLowerCase();
      if (tab.hasAttribute("aria-current")) row.setAttribute("aria-current", "page");
      const label = doc.createElement("strong");
      label.textContent = tab.dataset.slideTitle;
      const tile = tab.querySelector(".presentation-slide-mini").cloneNode(false);
      delete tile.dataset.ready;
      row.append(tab.querySelector("span").cloneNode(true), tile, label);
      row.insertAdjacentHTML("beforeend", row.draggable ? grip : lock);
      return row;
    });
    dialog.style.setProperty("--finder-columns", Math.min(6, Math.max(3, rows.length)));
    list.replaceChildren(...rows);
    thumbnails?.observeList(list);
    filter();
    list.scrollTop = top;
    if (focusedKey) {
      const visible = choices();
      // Undo may remove the focused copy. Keep subsequent shortcuts in the grid.
      (visible.find(row => row.dataset.slideKey === focusedKey)
        || visible.find(row => row.hasAttribute("aria-current")) || visible[0] || search).focus({ preventScroll: true });
    }
  }

  function close() {
    closeTransition?.();
    cancelDrag();
    sizing.disconnect();
    thumbnails?.observeList(null);
    dialog.close();
    dialog.remove();
    onClose();
    root.querySelector("[data-slide-jump]")?.focus({ preventScroll: true });
  }

  function choose(row) {
    if (!row) return;
    const tab = [...strip(root).children].find(item => item.dataset.slideKey === row.dataset.slideKey);
    if (!tab) return refresh();
    close();
    tab.click();
    revealActiveSlide(root);
    activeTab(strip(root))?.focus({ preventScroll: true });
  }

  search.addEventListener("input", filter);
  dialog.querySelector("[data-close-finder]").addEventListener("click", close);
  list.addEventListener("click", event => {
    const card = event.target.closest("button");
    if (!card) return;
    if (!selection.click(card, event)) choose(card);
    else card.focus({ preventScroll: true });
  });
  function escape(event) {
    event.preventDefault();
    if (!batch.cancelDelete() && !selection.clear()) close();
  }
  dialog.addEventListener("cancel", escape);
  dialog.addEventListener("click", event => {
    if (event.target !== dialog) return;
    const rect = dialog.getBoundingClientRect();
    if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) close();
  });
  dialog.addEventListener("keydown", event => {
    event.stopPropagation();
    if (event.key === "Escape") return escape(event);
    if (event.target === search && event.key === "Enter") {
      event.preventDefault();
      const first = choices()[0];
      if (first && !selection.click(first, event)) choose(first);
      return;
    }
    if (event.target === search && !["ArrowUp", "ArrowDown"].includes(event.key)) return;
    const step = gridStep(list, event.key);
    if (!step) return;
    event.preventDefault();
    const rows = choices();
    const index = rows.indexOf(event.target);
    if (index < 0) (step > 0 ? rows[0] : rows.at(-1))?.focus();
    else if (index + step < 0) search.focus();
    else rows[Math.min(rows.length - 1, index + step)]?.focus();
  });
  doc.body.append(dialog);
  refresh();
  dialog.showModal();
  list.querySelector("[aria-current]")?.scrollIntoView({ block: "center" });
  return { close, refresh, list, afterBatch, contextKeys: card => {
    batch.cancelDelete();
    return selection.contextKeys(card);
  } };
}
