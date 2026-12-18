const rootSelector = "[data-clip-library-search]";
const resultSelector = "[data-clip-library-search-result]";
const popupSelector = "#clip-library-search-results";
const bindings = new WeakMap();

export function revealClipLibrarySearchOverlay(query) {
  const bar = query.closest(rootSelector);
  if (bar) bar.dataset.clipSearchOpen = String(Boolean(query.value.trim()));
}

export function preserveClipLibrarySearchOverlay(root) {
  const previous = bindings.get(root);
  const open = root.querySelector(rootSelector)?.dataset.clipSearchOpen === "true";
  const focusedResult = root.ownerDocument.activeElement?.dataset.clipLibrarySearchResult;
  previous?.abort();
  bindings.delete(root);
  return () => bindOverlay(root, open, focusedResult);
}

function bindOverlay(root, wasOpen, focusedResult) {
  const bar = root.querySelector(rootSelector);
  if (!bar) return;
  const doc = root.ownerDocument;
  const query = bar.querySelector('input[type="search"]');
  const popup = bar.querySelector(popupSelector);
  const controller = new AbortController();
  const options = { capture: true, signal: controller.signal };
  let open = false;
  bindings.set(root, controller);

  function position() {
    if (!popup || !open) return;
    const { top } = bar.getBoundingClientRect();
    const { bottom } = (bar.closest(".video-analysis-clip-library-toolbar__fields") || bar).getBoundingClientRect();
    popup.style.setProperty("--clip-filter-height", (bottom-top) + "px");
    const below = doc.documentElement.clientHeight - bottom - 14;
    const above = top - 14;
    const opensAbove = below < 180 && above > below;
    popup.classList.toggle("opens-above", opensAbove);
    popup.style.setProperty("--clip-search-available-height", `${Math.max(70, opensAbove ? above : below)}px`);
  }

  function setOpen(value) {
    open = value && Boolean(query.value.trim());
    bar.dataset.clipSearchOpen = String(open);
    if (popup) popup.hidden = !open;
    position();
  }

  function closeOutside(event) {
    if (!bar.contains(event.target)) setOpen(false);
  }

  function focusClip(id) {
    const row = [...root.querySelectorAll("[data-video-analysis-clip]")]
      .find(item => item.dataset.videoAnalysisClip === id);
    if (!row) return;
    row.tabIndex = -1;
    row.focus({ preventScroll: true });
    row.scrollIntoView({ block: "nearest", inline: "nearest" });
  }

  doc.addEventListener("pointerdown", closeOutside, options);
  doc.addEventListener("focusin", closeOutside, options);
  doc.defaultView.addEventListener("resize", position, options);
  doc.addEventListener("scroll", position, options);
  bar.addEventListener("focusin", event => { if (event.target === query) setOpen(true); }, options);
  bar.addEventListener("click", event => {
    if (event.target === query) setOpen(true);
    if (event.target.closest("[data-clip-library-search-clear]")) {
      query.focus({ preventScroll: true });
      query.value = "";
      query.dispatchEvent(new doc.defaultView.Event("input", { bubbles: true }));
    }
    const hit = event.target.closest(resultSelector);
    if (hit) {
      setOpen(false);
      focusClip(hit.dataset.clipLibrarySearchResult);
    }
  }, options);
  bar.addEventListener("keydown", event => {
    if (event.isComposing || event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key === "Escape" && open) {
      event.preventDefault();
      if (event.target !== query) query.focus({ preventScroll: true });
      setOpen(false);
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      const rows = [...(popup?.querySelectorAll(resultSelector) || [])];
      if (!rows.length) return;
      const fromQuery = event.target === query;
      const index = rows.indexOf(event.target);
      if (!fromQuery && index < 0) return;
      event.preventDefault();
      setOpen(true);
      if (fromQuery) (event.key === "ArrowUp" ? rows.at(-1) : rows[0]).focus();
      else if (event.key === "ArrowUp" && index === 0) query.focus();
      else rows[index + (event.key === "ArrowDown" ? 1 : -1)]?.focus();
    } else if (event.target === query && event.key === "Enter" && open) {
      event.preventDefault();
      popup?.querySelector(resultSelector)?.click();
    }
  }, options);
  if (wasOpen) setOpen(true);
  if (open && focusedResult) {
    const restored = [...(popup?.querySelectorAll(resultSelector) || [])]
      .find(item => item.dataset.clipLibrarySearchResult === focusedResult);
    (restored || query).focus({ preventScroll: true });
  }
}
