// Reported exercises retain their original slots. Use only the remaining slots for a move.
function arrangement(items, moving, boundary) {
  const movable = items.map((item, i) => item.response ? null : i).filter(i => i !== null);
  const group = movable.filter(i => moving.has(i));
  const rest = movable.filter(i => !moving.has(i));
  rest.splice(rest.filter(i => i < boundary).length, 0, ...group);
  const order = items.map(x => x.id);
  movable.forEach((slot, i) => { order[slot] = items[rest[i]].id; });
  return order;
}

export function attachRehabOrder({ dayPanel, current, available, selected, rows, save, restore }) {
  const doc = dayPanel.ownerDocument;
  let drag, menu, ignoreClick = false, frame;
  const index = element => Number(element.closest("[data-rx-index]").dataset.rxIndex);
  const group = i => selected.has(i) ? new Set(selected) : new Set([i]);

  function closeMenu() {
    if (!menu) return;
    const closing = menu;
    menu = null;
    closing.parentElement?.querySelector(".rx-grip")?.setAttribute("aria-expanded", "false");
    closing.remove();
  }

  async function move(i, boundary) {
    closeMenu();
    if (!available()) return;
    const { exercises, day, revision } = current();
    const exerciseIds = arrangement(exercises, group(i), boundary);
    if (exerciseIds.every((id, pos) => id === exercises[pos].id)) return;
    const picked = [...selected].map(n => exercises[n].id);
    dayPanel.setAttribute("aria-busy", "true");
    try {
      const saved = await save({ action: "reorder", exerciseIds, revision });
      if (!saved || !available() || current()?.day !== day || current().revision === revision) return;
      restore(picked);
      const pos = current().exercises.findIndex(item => item.id === exercises[i].id);
      const grip = rows()[pos]?.querySelector(".rx-grip");
      grip?.focus({ preventScroll: true });
      grip?.scrollIntoView({ block: "nearest" });
    } finally {
      dayPanel.removeAttribute("aria-busy");
    }
  }

  function adjacent(i, step) {
    const moving = group(i);
    const items = current().exercises;
    const positions = [...moving].filter(n => !items[n].response);
    let pos = step < 0 ? Math.min(...positions) : Math.max(...positions);
    do { pos += step; } while (items[pos]?.response);
    if (items[pos]) return pos + (step > 0 ? 1 : 0);
  }

  function step(i, direction) {
    const boundary = adjacent(i, direction);
    if (boundary !== undefined) void move(i, boundary);
  }

  dayPanel.addEventListener("keydown", event => {
    if (!available() || !event.target.closest(".rx-grip") || !["ArrowUp", "ArrowDown"].includes(event.key)) return;
    event.preventDefault();
    step(index(event.target), event.key === "ArrowUp" ? -1 : 1);
  });
  dayPanel.addEventListener("click", event => {
    if (ignoreClick && event.detail) {
      event.preventDefault();
      event.stopImmediatePropagation();
      ignoreClick = false;
      return;
    }
    if (!available()) return;
    const arrow = event.target.closest("[data-rx-step]");
    if (arrow) return step(index(arrow), Number(arrow.dataset.rxStep));
    const grip = event.target.closest(".rx-grip");
    const open = grip?.getAttribute("aria-expanded") === "true";
    closeMenu();
    if (!grip || open) return;
    menu = doc.createElement("div");
    menu.className = "rx-move-menu";
    for (const direction of [-1, 1]) {
      const button = doc.createElement("button");
      button.type = "button";
      button.className = "rehab-icon";
      button.title = direction < 0 ? "Move up" : "Move down";
      button.setAttribute("aria-label", button.title);
      button.dataset.rxStep = direction;
      button.disabled = adjacent(index(grip), direction) === undefined;
      menu.append(button);
    }
    grip.setAttribute("aria-expanded", "true");
    grip.after(menu);
  }, true);
  dayPanel.addEventListener("focusout", event => {
    if (menu && !menu.parentElement?.contains(event.relatedTarget)) closeMenu();
  });

  function cancel() {
    const handled = Boolean(menu || drag);
    closeMenu();
    if (drag) {
      doc.defaultView.cancelAnimationFrame(frame);
      const { pointer, target, list } = drag;
      drag = null;
      if (target.hasPointerCapture(pointer)) target.releasePointerCapture(pointer);
      for (const row of list) row.classList.remove("rx-moving", "rx-drop-before", "rx-drop-after");
      dayPanel.classList.remove("rx-sorting");
    }
    return handled;
  }

  function preview() {
    if (!drag) return;
    if (!available() || !dayPanel.isConnected) return cancel();
    const { list, x, y } = drag;
    const rect = dayPanel.getBoundingClientRect();
    drag.line?.classList.remove("rx-drop-before", "rx-drop-after");
    drag.boundary = undefined;
    if (x < rect.left || x > rect.right || y < list[0].getBoundingClientRect().top - 36 || y > rect.bottom + 36) return;
    let boundary = list.findIndex(row => {
      const box = row.getBoundingClientRect();
      return y < box.top + box.height / 2;
    });
    if (boundary < 0) boundary = list.length;
    drag.boundary = boundary;
    drag.line = list[boundary] || list.at(-1);
    drag.line.classList.add(list[boundary] ? "rx-drop-before" : "rx-drop-after");
    const scroller = drag.scroller;
    const bounds = scroller === doc.scrollingElement ? { top: 0, bottom: doc.defaultView.innerHeight } : scroller.getBoundingClientRect();
    const delta = y < bounds.top + 48 ? -12 : y > bounds.bottom - 48 ? 12 : 0;
    if (!delta) return;
    const old = scroller.scrollTop;
    scroller.scrollTop += delta;
    if (scroller.scrollTop !== old) frame = doc.defaultView.requestAnimationFrame(preview);
  }

  dayPanel.addEventListener("pointerdown", event => {
    ignoreClick = false;
    if (!event.isPrimary || event.button !== 0 || !available() || drag) return;
    const row = event.target.closest("[data-rx-index]");
    const grip = event.target.closest(".rx-grip");
    if (!row?.querySelector(".rx-grip") || (!grip && (event.pointerType !== "mouse" ||
        event.target.closest("button, input, a") || event.shiftKey || event.metaKey || event.ctrlKey))) return;
    const target = grip || row;
    const i = index(target);
    let scroller = dayPanel.parentElement;
    while (scroller && !(scroller.scrollHeight > scroller.clientHeight &&
        /auto|scroll/.test(doc.defaultView.getComputedStyle(scroller).overflowY))) scroller = scroller.parentElement;
    drag = { target, pointer: event.pointerId, i, start: event.clientY, list: rows(), scroller: scroller || doc.scrollingElement };
    target.setPointerCapture(event.pointerId);
  });
  dayPanel.addEventListener("pointermove", event => {
    if (!drag || drag.pointer !== event.pointerId) return;
    if (!drag.moved) {
      if (Math.abs(event.clientY - drag.start) < 5) return;
      closeMenu();
      drag.moved = true;
      ignoreClick = true;
      dayPanel.classList.add("rx-sorting");
      for (const pos of group(drag.i)) {
        if (drag.list[pos]?.querySelector(".rx-grip")) drag.list[pos].classList.add("rx-moving");
      }
    }
    drag.x = event.clientX;
    drag.y = event.clientY;
    doc.defaultView.cancelAnimationFrame(frame);
    preview();
  });
  dayPanel.addEventListener("pointerup", event => {
    if (!drag || drag.pointer !== event.pointerId) return;
    const { moved, boundary, i } = drag;
    if (!moved) { drag = null; return; }
    cancel();
    if (boundary !== undefined) void move(i, boundary);
  });
  for (const name of ["pointercancel", "lostpointercapture"]) {
    dayPanel.addEventListener(name, event => {
      if (drag?.pointer === event.pointerId) cancel();
    });
  }
  return { cancel, get dragging() { return !!drag; } };
}
