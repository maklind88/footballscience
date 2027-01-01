// Measure the drop gap in the original deck, then remove every selected
// slide before inserting the group once, in deck order. Generated slides
// are reattached by the deck builder and never become part of slideOrder.
export function movedSlideOrder(slides, keys, gap) {
  if (!keys.size || !Number.isInteger(gap) || gap < 0 || gap > slides.length) return null;
  const original = [];
  const moving = [];
  const remaining = [];
  let insertAt = 0;
  slides.forEach(({ id, readOnly }, index) => {
    if (readOnly) return;
    original.push(id);
    if (keys.has(id)) moving.push(id);
    else {
      remaining.push(id);
      if (index < gap) insertAt++;
    }
  });
  if (moving.length !== keys.size) return null;
  remaining.splice(insertAt, 0, ...moving);
  return remaining.some((id, index) => id !== original[index]) ? remaining : null;
}

function columns(style) {
  return style.gridTemplateColumns.split(" ").length;
}

export function gridStep(list, key) {
  if (key === "ArrowLeft" || key === "ArrowRight") return key === "ArrowLeft" ? -1 : 1;
  if (key !== "ArrowUp" && key !== "ArrowDown") return 0;
  const count = columns(list.ownerDocument.defaultView.getComputedStyle(list));
  return key === "ArrowUp" ? -count : count;
}

// Cards are uniform. Resolve the nearest cell even in a gutter, and treat
// the unused space at the end of a short last row as an append target.
function gridTarget(list, cards, x, y) {
  const first = cards[0].getBoundingClientRect();
  const style = list.ownerDocument.defaultView.getComputedStyle(list);
  const width = first.width + parseFloat(style.columnGap);
  const height = first.height + parseFloat(style.rowGap);
  const count = columns(style);
  const column = Math.round((x - first.left - first.width / 2) / width);
  const row = Math.max(0, Math.round((y - first.top - first.height / 2) / height));
  const index = row * count + Math.min(count - 1, Math.max(0, column));
  if (index >= cards.length) return { card: cards.at(-1), after: true };
  const card = cards[index];
  const rect = card.getBoundingClientRect();
  return { card, after: x >= rect.left + rect.width / 2 };
}

// Resolve a drop once against the original layout. Both the footer and grid
// keep generated birthdays next to Cover and ignore drops onto the moving cards.
export function slideDropResolver(list, moving) {
  const movable = [...list.children].filter(card => card.draggable);
  const first = movable.findIndex(card => moving.has(card.dataset.slideKey));
  const inGroup = card => moving.has(card?.dataset.slideKey);
  const contiguous = movable.slice(first, first + moving.size).every(inGroup);
  return (card, after) => {
    if (!card) return null;
    if (!card.draggable) after = true;
    if (after && card.nextElementSibling?.draggable === false && !card.nextElementSibling.hidden) {
      card = card.nextElementSibling;
    }
    const beforeGap = after ? card : card.previousElementSibling;
    const afterGap = after ? card.nextElementSibling : card;
    const previous = beforeGap?.draggable === false ? beforeGap.previousElementSibling : beforeGap;
    if (inGroup(card) || (!card.draggable && inGroup(previous))) return null;
    if (contiguous && (inGroup(previous) || inGroup(afterGap))) return null;
    return { card, after };
  };
}

// Native drag keeps clicks on the thumbnail available for opening a slide.
// Only an internal drag may change the order. Never interpret dropped text or files.
export function bindFinderReorder(list, order, notice, selection) {
  const doc = list.ownerDocument;
  const win = doc.defaultView;
  let source = null;
  let moving = null;
  let resolveDrop = null;
  let cards = [];
  let marker = null;
  let frame = 0;
  let edgeScroll = null;

  function mark(card, after) {
    const side = after ? "is-drop-after" : "is-drop-before";
    if (card === marker && marker?.classList.contains(side)) return;
    marker?.classList.remove("is-drop-before", "is-drop-after");
    marker = card;
    marker?.classList.add(side);
  }

  function stopScrolling() {
    if (frame) win.cancelAnimationFrame(frame);
    frame = 0;
    edgeScroll = null;
  }

  function clearMarker() {
    stopScrolling();
    mark(null);
  }

  function begin(row) {
    if (!row?.draggable || !order.begin(row.dataset.slideKey)) return false;
    notice.hidden = true;
    cards = [...list.querySelectorAll("button:not([hidden])")];
    source = row;
    // WebKit does not focus a button during mouse drag. Give refresh()
    // a key to restore so Undo targets the move as soon as it is dropped.
    source.focus({ preventScroll: true });
    moving = selection.dragKeys(row);
    resolveDrop = slideDropResolver(list, moving);
    for (const card of cards) {
      if (moving.has(card.dataset.slideKey)) card.classList.add("is-dragging");
    }
    if (moving.size > 1) source.dataset.dragCount = String(moving.size);
    list.classList.add("is-reordering");
    return true;
  }

  function finish(target, after) {
    if (!source) return;
    clearMarker();
    for (const card of cards) card.classList.remove("is-dragging");
    delete source.dataset.dragCount;
    const keys = moving;
    moving = null;
    resolveDrop = null;
    source = null;
    cards = [];
    list.classList.remove("is-reordering");
    const message = order.finish(target?.dataset.slideKey, after, keys);
    if (message) {
      notice.textContent = message;
      notice.hidden = false;
    }
  }

  // Mounting another row of previews can slow down frames. Use elapsed
  // time for a steady scroll speed, with a cap to avoid skipping cards.
  function scrollFrame(now) {
    frame = 0;
    const { x, y, speed, time } = edgeScroll;
    const elapsed = Math.min(80, Math.max(1, now - time));
    const old = list.scrollTop;
    list.scrollTop += Math.sign(speed) * Math.ceil(Math.abs(speed) * elapsed * .015);
    if (list.scrollTop !== old) indicate(x, y, now);
    else edgeScroll = null;
  }

  function indicate(x, y, time = edgeScroll?.time ?? win.performance.now()) {
    const bounds = list.getBoundingClientRect();
    if (x < bounds.left || x > bounds.right || y < bounds.top || y > bounds.bottom) return clearMarker();
    const { card, after } = gridTarget(list, cards, x, y);
    const target = resolveDrop(card, after);
    mark(target?.card ?? null, target?.after);
    const edge = Math.min(36, bounds.height / 4);
    const speed = Math.max(0, y - bounds.bottom + edge) - Math.max(0, bounds.top + edge - y);
    if (!speed) return stopScrolling();
    edgeScroll = { x, y, speed, time };
    if (!frame) frame = win.requestAnimationFrame(scrollFrame);
  }

  const cancel = () => finish();
  list.addEventListener("dragstart", event => {
    if (!begin(event.target.closest("button"))) return event.preventDefault();
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("application/x-presentation-slide", source.dataset.slideKey);
  });
  // WebKit can go directly from dragenter to drop when a new row has
  // scrolled under a stationary pointer. Accept the move on both events.
  function acceptMove(event) {
    if (!source) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    indicate(event.clientX, event.clientY);
  }
  list.addEventListener("dragenter", acceptMove);
  list.addEventListener("dragover", acceptMove);
  list.addEventListener("dragleave", event => {
    if (!source) return;
    const next = event.relatedTarget || doc.elementFromPoint(event.clientX, event.clientY);
    if (!list.contains(next)) clearMarker();
  });
  list.addEventListener("drop", event => {
    if (!source) return;
    event.preventDefault();
    indicate(event.clientX, event.clientY);
    finish(marker, marker?.classList.contains("is-drop-after"));
  });
  list.addEventListener("dragend", cancel);
  list.addEventListener("keydown", event => {
    if (source) return;
    if (!event.altKey) return;
    const step = gridStep(list, event.key);
    if (!step) return;
    event.preventDefault();
    event.stopPropagation();
    const rows = [...list.querySelectorAll("button:not([hidden])")];
    const down = step > 0;
    if (!begin(event.target)) return;
    const group = rows.filter(card => moving.has(card.dataset.slideKey));
    const next = rows.indexOf(down ? group.at(-1) : group[0]) + step;
    const target = rows[next]?.draggable === false ? rows[next + (down ? 1 : -1)] : rows[next];
    finish(target, down);
    doc.activeElement?.scrollIntoView({ block: "nearest" });
  });
  return cancel;
}
