// Native drag keeps clicks on the thumbnail available for opening a slide.
// Only an internal drag may change the order. Never interpret dropped text or files.
export function bindFinderReorder(list, order, notice) {
  const doc = list.ownerDocument;
  const win = doc.defaultView;
  let source = null;
  let marker = null;
  let frame = 0;

  function clearMarker() {
    if (frame) win.cancelAnimationFrame(frame);
    frame = 0;
    marker?.classList.remove("is-drop-before", "is-drop-after");
    marker = null;
  }

  function begin(row) {
    if (!row?.draggable || !order.begin(row.dataset.slideKey)) return false;
    notice.hidden = true;
    source = row;
    source.classList.add("is-dragging");
    list.classList.add("is-reordering");
    return true;
  }

  function finish(target, after) {
    if (!source) return;
    clearMarker();
    source.classList.remove("is-dragging");
    source = null;
    list.classList.remove("is-reordering");
    const message = order.finish(target?.dataset.slideKey, after);
    if (message) {
      notice.textContent = message;
      notice.hidden = false;
    }
  }

  function indicate(x, y) {
    clearMarker();
    const bounds = list.getBoundingClientRect();
    if (x < bounds.left || x > bounds.right || y < bounds.top || y > bounds.bottom) return;
    // Include the narrow gap between rows. Re-hit-test while edge scrolling,
    // even if the pointer stays still.
    const rowAt = py => doc.elementFromPoint(x, py)?.closest("button[data-slide-key]");
    let row = rowAt(y) || rowAt(y + 4) || rowAt(y - 4);
    if (row && list.contains(row)) {
      const rect = row.getBoundingClientRect();
      let after = y >= rect.top + rect.height / 2;
      // Generated birthdays stay attached to Cover. Never offer a gap between them.
      if (!row.draggable) after = true;
      if (after && row.nextElementSibling?.draggable === false && !row.nextElementSibling.hidden) {
        row = row.nextElementSibling;
      }
      const above = after ? row : row.previousElementSibling;
      const below = after ? row.nextElementSibling : row;
      const previous = above?.draggable === false ? above.previousElementSibling : above;
      if (previous !== source && below !== source) {
        marker = row;
        marker.classList.add(after ? "is-drop-after" : "is-drop-before");
      }
    }
    const edge = Math.min(36, bounds.height / 4);
    const speed = Math.max(0, y - bounds.bottom + edge) - Math.max(0, bounds.top + edge - y);
    if (speed) {
      frame = win.requestAnimationFrame(() => {
        frame = 0;
        const old = list.scrollTop;
        list.scrollTop += Math.sign(speed) * Math.ceil(Math.abs(speed) / 4);
        if (list.scrollTop !== old) indicate(x, y);
      });
    }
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
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "z") {
      event.preventDefault();
      if (event.shiftKey) order.redo();
      else order.undo();
      return;
    }
    if (!event.altKey || !["ArrowUp", "ArrowDown"].includes(event.key)) return;
    event.preventDefault();
    event.stopPropagation();
    const rows = [...list.querySelectorAll('button[draggable="true"]:not([hidden])')];
    const down = event.key === "ArrowDown";
    const target = rows[rows.indexOf(event.target) + (down ? 1 : -1)];
    if (target && begin(event.target)) {
      finish(target, down);
      doc.activeElement?.scrollIntoView({ block: "nearest" });
    }
  });
  return cancel;
}
