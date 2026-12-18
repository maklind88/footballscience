import { bindFinderReorder } from "./presentation-slide-reorder.mjs";

const icon = paths => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${paths}</svg>`;
const grip = icon('<path stroke-width="3" d="M9 5h.01M15 5h.01M9 12h.01M15 12h.01M9 19h.01M15 19h.01"/>');
const lock = icon('<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 1 1 8 0v3"/>');
const grid = icon('<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>');

function renderTab(slide, index, active, escape) {
  const title = slide.systemKind ? slide.label : slide.infoSlide?.title?.trim() || slide.label;
  const hint = slide.readOnly ? `${title} is generated from player profiles` : `Drag to reorder ${title}`;
  return `<button type="button" class="${active ? "is-active" : ""}" ${active ? 'aria-current="page"' : 'tabindex="-1"'}
    data-presentation-goto="${index}" data-presentation-slide-tab data-presentation-slide-index="${index}"
    data-slide-key="${escape(slide.id)}" data-slide-title="${escape(title)}"
    data-presentation-slide-read-only="${Boolean(slide.readOnly)}" draggable="${!slide.readOnly}"
    aria-label="${escape(`Go to ${slide.label}`)}" aria-description="${escape(hint)}">
    <i class="presentation-slide-mini" aria-hidden="true" inert style="--mini-bg:${escape(slide.style?.backgroundColor || "#27333b")}"></i>
    <span>${String(index + 1).padStart(2, "0")}</span>
    <strong>${escape(slide.label)}</strong>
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
        ${grid}<span id="presentationPosition"><strong>${slideIndex + 1}</strong> / ${slides.length}</span>
      </button>
      <button type="button" class="presentation-nav-button" data-presentation-next ${slideIndex >= slides.length - 1 ? "disabled" : ""} aria-label="Next slide" title="Next slide">${icon('<path d="m9 5 7 7-7 7"/>')}</button>
    </div>
  </footer>`;
}

const strip = root => root?.querySelector(".presentation-slide-tabs");
const activeTab = nav => nav?.querySelector('[aria-current="page"]');

// Reflect the input without re-rendering the canvas or committing a draft.
export function updateSlideTabTitle(root, input, label) {
  const tab = activeTab(strip(root));
  if (!tab || tab.dataset.slideKey !== input.dataset.presentationInfoId) return;
  const title = input.value.trim() || label;
  tab.dataset.slideTitle = title;
  tab.querySelector("strong").textContent = label;
  tab.setAttribute("aria-label", `Go to ${label}`);
  tab.setAttribute("aria-description", `Drag to reorder ${title}`);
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
  dialog.innerHTML = `<header>${grid}<h2>All slides</h2><button type="button" aria-label="Close slide list">×</button></header>
    <input type="search" aria-label="Find a slide" placeholder="Slide name or number" autocomplete="off" autofocus>
    <div class="presentation-slide-results"></div>
    <p role="status" hidden>No matching slides</p>
    <div role="alert" hidden></div>`;
  const list = dialog.querySelector(".presentation-slide-results");
  const cancelDrag = bindFinderReorder(list, order, dialog.querySelector("[role=alert]"));
  const search = dialog.querySelector("input");
  const empty = dialog.querySelector("p");
  const choices = () => [...list.querySelectorAll("button:not([hidden])")];

  function filter() {
    const text = search.value.trim().toLowerCase();
    const number = /^#?\d+$/.test(text) ? Number(text.replace("#", "")) : null;
    [...list.children].forEach((button, i) => {
      button.hidden = number === null ? !button.dataset.search.includes(text) : number !== i + 1;
    });
    empty.hidden = choices().length > 0;
    list.scrollTop = 0;
  }

  function refresh() {
    const nav = strip(root);
    if (!nav) return close();
    const focusedKey = doc.activeElement?.dataset.slideKey;
    const top = list.scrollTop;
    const rows = [...nav.children].map(tab => {
      const row = doc.createElement("button");
      row.type = "button";
      row.dataset.slideKey = tab.dataset.slideKey;
      row.draggable = tab.draggable;
      row.setAttribute("aria-description", tab.getAttribute("aria-description"));
      if (row.draggable) row.setAttribute("aria-keyshortcuts", "Alt+ArrowUp Alt+ArrowDown");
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
    list.replaceChildren(...rows);
    thumbnails?.observeList(list);
    filter();
    list.scrollTop = top;
    if (focusedKey) {
      (choices().find(row => row.dataset.slideKey === focusedKey) || search).focus({ preventScroll: true });
    }
  }

  function close() {
    cancelDrag();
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
  dialog.querySelector("header button").addEventListener("click", close);
  list.addEventListener("click", event => choose(event.target.closest("button")));
  dialog.addEventListener("cancel", event => { event.preventDefault(); close(); });
  dialog.addEventListener("click", event => {
    if (event.target !== dialog) return;
    const rect = dialog.getBoundingClientRect();
    if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) close();
  });
  dialog.addEventListener("keydown", event => {
    event.stopPropagation();
    if (event.key === "Escape") { event.preventDefault(); close(); return; }
    if (event.target === search && event.key === "Enter") {
      event.preventDefault();
      choose(choices()[0]);
      return;
    }
    if (!["ArrowUp", "ArrowDown"].includes(event.key)) return;
    event.preventDefault();
    const rows = choices();
    const index = rows.indexOf(event.target);
    if (event.key === "ArrowDown") (rows[index + 1] || search).focus();
    else (index < 0 ? rows.at(-1) : rows[index - 1] || search)?.focus();
  });
  doc.body.append(dialog);
  refresh();
  dialog.showModal();
  list.querySelector("[aria-current]")?.scrollIntoView({ block: "center" });
  return { close, refresh };
}
