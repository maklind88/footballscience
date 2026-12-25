const rowSelector = ".video-analysis-clip-library-card";
const selectSelector = "[data-video-analysis-clip-library-select]";
const clipId = row => row.dataset.videoAnalysisClip;
const rowsFor = row => [...row.closest("[data-video-analysis-clip-library]").querySelectorAll(rowSelector)];

function commit(store, selected, anchor) {
  store.update(state => ({
    ...state,
    clipLibrary: {
      ...state.clipLibrary,
      selectedClipIds: [...selected],
      selectionAnchor: selected.size ? anchor : null,
      outputMode: "",
    },
  }));
}

function addRange(rows, from, to, base = []) {
  const selected = new Set(base);
  for (let i = Math.min(from, to); i <= Math.max(from, to); i++) selected.add(clipId(rows[i]));
  return selected;
}

export function selectLibraryGroup(input, store) {
  const selected = new Set(store.getState().clipLibrary.selectedClipIds);
  for (const row of input.closest(".video-analysis-clip-library-group").querySelectorAll(rowSelector)) {
    if (input.checked) selected.add(clipId(row));
    else selected.delete(clipId(row));
  }
  commit(store, selected, null);
}

export function selectLibraryRow(row, store, { checked, shiftKey, metaKey, ctrlKey }) {
  const library = store.getState().clipLibrary;
  const selected = new Set(library.selectedClipIds);
  const rows = rowsFor(row);
  const index = rows.indexOf(row);
  const id = clipId(row);
  const anchor = library.selectionAnchor;
  if (shiftKey && anchor) {
    const from = rows[anchor.index]?.dataset.videoAnalysisClip === anchor.id
      ? anchor.index : rows.findIndex(item => clipId(item) === anchor.id);
    if (from >= 0) {
      commit(store, addRange(rows, from, index, metaKey || ctrlKey ? selected : []), anchor);
      return;
    }
  }
  if (checked ?? !selected.has(id)) selected.add(id);
  else selected.delete(id);
  commit(store, selected, { id, index });
}

function scrollingParent(row, win) {
  for (let parent = row.parentElement; parent; parent = parent.parentElement) {
    if (parent.scrollHeight > parent.clientHeight && /auto|scroll/.test(win.getComputedStyle(parent).overflowY)) return parent;
  }
  return win;
}

// Native click follows pointerup even when a drag ends over its starting button.
function suppressClick(doc) {
  const block = event => {
    event.preventDefault();
    event.stopImmediatePropagation();
  };
  doc.addEventListener("click", block, true);
  doc.defaultView.setTimeout(() => doc.removeEventListener("click", block, true), 0);
}

export function startLibraryDrag(event, row, store) {
  if (event.button !== 0 || !event.isPrimary || event.pointerType === "touch"
    || event.target.closest(".video-analysis-clip-library-card__actions")) return false;
  const doc = row.ownerDocument;
  const win = doc.defaultView;
  const events = new win.AbortController();
  const options = { capture: true, signal: events.signal };
  const original = store.getState().clipLibrary.selectedClipIds;
  const base = event.metaKey || event.ctrlKey ? original : [];
  let rows, from, scroller, selected, frame;
  let escaped = false;
  let last = -1;
  let y = event.clientY;

  // Paint the range in place so a store render cannot replace the list mid-gesture.
  function paint(ids) {
    for (const item of rows) {
      const checked = ids.has(clipId(item));
      if (item.classList.contains("is-selected") === checked) continue;
      item.classList.toggle("is-selected", checked);
      item.querySelector(selectSelector).checked = checked;
    }
  }

  function update() {
    let low = 0, high = rows.length - 1;
    while (low < high) {
      const mid = Math.floor((low + high) / 2);
      if (rows[mid].getBoundingClientRect().bottom <= y) low = mid + 1;
      else high = mid;
    }
    if (last === low) return;
    last = low;
    selected = addRange(rows, from, last, base);
    paint(selected);
  }

  function scroll() {
    if (!row.isConnected) return cancel();
    const bounds = scroller === win ? { top: 0, bottom: win.innerHeight } : scroller.getBoundingClientRect();
    const direction = y < bounds.top + 32 ? -1 : y > bounds.bottom - 32 ? 1 : 0;
    if (direction) scroller.scrollBy(0, direction * 12);
    update();
    frame = win.requestAnimationFrame(scroll);
  }

  function move(e) {
    if (escaped || e.pointerId !== event.pointerId || !row.isConnected) return;
    y = e.clientY;
    if (!rows) {
      if (Math.abs(y - event.clientY) < 5) return;
      rows = rowsFor(row);
      from = rows.indexOf(row);
      if (row.hasPointerCapture(e.pointerId) === false && e.buttons === 1) row.setPointerCapture(e.pointerId);
      scroller = scrollingParent(row, win);
      frame = win.requestAnimationFrame(scroll);
    }
    update();
  }

  function cancel() {
    events.abort();
    win.cancelAnimationFrame(frame);
    if (rows) paint(new Set(original));
  }

  function finish(e) {
    if (e.pointerId !== event.pointerId) return;
    events.abort();
    win.cancelAnimationFrame(frame);
    if (!rows) return;
    suppressClick(doc);
    if (escaped || !row.isConnected) return;
    y = e.clientY;
    update();
    commit(store, selected, { id: clipId(row), index: from });
  }

  doc.addEventListener("pointermove", move, options);
  doc.addEventListener("pointerup", finish, options);
  doc.addEventListener("pointercancel", cancel, options);
  win.addEventListener("blur", cancel, { signal: events.signal });
  doc.addEventListener("keydown", e => {
    if (e.key !== "Escape" || !rows) return;
    escaped = true;
    win.cancelAnimationFrame(frame);
    paint(new Set(original));
  }, options);
  return true;
}
