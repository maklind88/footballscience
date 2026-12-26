const searchSelector = "[data-video-library-search]";
const filterSelector = "[data-video-analysis-library-filter]";
const resultsSelector = "#video-library-search-results";
const resultSelector = ".video-analysis-library-row__main, [data-video-library-more]";
const linkSelector = "[data-video-library-day-link]";
const bindings = new WeakMap();

function positionSearchResults(bar, results) {
  const header = bar.closest(".video-analysis-calendar-overview__header");
  const { top, bottom } = header.getBoundingClientRect();
  const above = top - 16;
  const below = bar.ownerDocument.documentElement.clientHeight - bottom - 16;
  const dropDown = above < 300 && below > above;
  results.classList.toggle("opens-below", dropDown);
  results.style.setProperty("--video-library-results-height", `${Math.max(60, dropDown ? below : above)}px`);
}

export function revealVideoLibrarySearch(target) {
  const bar = target.closest(searchSelector);
  const results = bar?.querySelector(resultsSelector);
  if (!results) return;
  if (target.matches(filterSelector)) results.querySelector(".video-analysis-library__list").scrollTop = 0;
  positionSearchResults(bar, results);
  results.hidden = false;
}

export function preserveVideoLibrarySearch(root) {
  bindings.get(root)?.abort();
  const previous = root.querySelector(resultsSelector);
  const preserved = previous && !previous.hidden ? {
    openLinks: new Set([...previous.querySelectorAll(`${linkSelector}[open]`)].map(link => link.dataset.videoLibraryDayLink)),
    scroll: previous.querySelector(".video-analysis-library__list").scrollTop,
    nextRow: previous.querySelector("[data-video-library-more]:focus") ? previous.querySelectorAll(resultSelector).length - 1 : null,
  } : null;
  return renderLink => bindVideoLibrarySearch(root, preserved, renderLink);
}

function bindVideoLibrarySearch(root, preserved, renderLink) {
  const bar = root.querySelector(searchSelector);
  if (!bar) return;
  const results = bar.querySelector(resultsSelector);
  const query = bar.querySelector('[type="search"]');
  const list = results.querySelector(".video-analysis-library__list");
  const controller = new AbortController();
  bindings.set(root, controller);
  const options = { capture: true, signal: controller.signal };
  const reveal = () => revealVideoLibrarySearch(bar);
  const close = (returnFocus = false) => {
    if (returnFocus) query.focus({ preventScroll: true });
    results.hidden = true;
  };
  const dismissOutside = event => { if (!bar.contains(event.target)) close(); };
  const reposition = event => {
    if (!results.hidden && (event.type === "resize" || !results.contains(event.target))) positionSearchResults(bar, results);
  };
  const hydrate = link => {
    const fields = link.querySelector("[data-video-library-day-link-fields]");
    if (!fields.firstElementChild) fields.innerHTML = renderLink(link.dataset.videoLibraryDayLink);
  };

  if (preserved) {
    for (const link of results.querySelectorAll(linkSelector)) {
      if (!preserved.openLinks.has(link.dataset.videoLibraryDayLink)) continue;
      hydrate(link);
      link.open = true;
    }
    reveal();
    list.scrollTop = preserved.scroll;
    if (preserved.nextRow !== null) list.querySelectorAll(resultSelector)[preserved.nextRow]?.focus();
  }
  bar.ownerDocument.addEventListener("pointerdown", dismissOutside, options);
  bar.ownerDocument.addEventListener("focusin", dismissOutside, options);
  bar.ownerDocument.defaultView.addEventListener("resize", reposition, options);
  bar.ownerDocument.addEventListener("scroll", reposition, options);
  bar.addEventListener("focusin", event => { if (event.target === query) reveal(); }, options);
  bar.addEventListener("toggle", event => {
    if (event.target.matches(linkSelector) && event.target.open) hydrate(event.target);
  }, options);
  bar.addEventListener("click", event => {
    if (event.target.closest("[data-video-library-search-close]")) close(true);
    if (event.target.closest(filterSelector)) reveal();
  }, options);
  bar.addEventListener("keydown", event => {
    if (event.isComposing || event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key === "Escape" && !results.hidden) {
      event.preventDefault();
      close(results.contains(event.target));
      return;
    }
    if (event.target === query && ["ArrowDown", "Enter"].includes(event.key)) {
      event.preventDefault();
      reveal();
      const first = results.querySelector(resultSelector);
      if (event.key === "Enter") first?.click();
      else first?.focus();
    } else if (event.target.matches(resultSelector) && ["ArrowDown", "ArrowUp"].includes(event.key)) {
      event.preventDefault();
      const rows = [...results.querySelectorAll(resultSelector)];
      const next = rows.indexOf(event.target) + (event.key === "ArrowDown" ? 1 : -1);
      (next < 0 ? query : rows[next])?.focus();
    }
  }, options);
}
