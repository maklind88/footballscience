const rowSelector = ".idp-clip-bank-row";
const inputSelector = "[data-idp-clip-select]";
const mounted = new WeakSet();

function selectionRow(target) {
  return target.closest(".idp-clip-bank-row__actions") ? null : target.closest(rowSelector);
}

function combine(initial, ids, remove = false) {
  const result = new Set(initial);
  for (const id of ids) {
    if (remove) result.delete(id);
    else result.add(id);
  }
  return [...result];
}

function range(ids, start, end) {
  const between = ids.slice(Math.min(start, end), Math.max(start, end) + 1);
  return start > end ? between.reverse() : between;
}

function updateAllCheckbox(bank, boxes) {
  const all = bank.querySelector("[data-idp-clip-select-visible]");
  if (!all) return;
  const count = boxes.filter(box => box.checked).length;
  all.checked = count === boxes.length;
  all.indeterminate = count > 0 && count < boxes.length;
}

function commit(runtime, ids, anchor) {
  runtime.clipSelectionAnchor = anchor;
  runtime.store.setState({ ui: { selectedClipBankIds: ids } });
}

function beginDrag(event, bank, runtime) {
  if (event.pointerType !== "mouse" || event.button !== 0 || !event.isPrimary) return;
  const startRow = selectionRow(event.target);
  if (!startRow) return;
  const list = startRow.parentElement;
  const rows = [...list.querySelectorAll(rowSelector)];
  const boxes = rows.map(row => row.querySelector(inputSelector));
  const ids = boxes.map(box => box.dataset.idpClipSelect);
  const first = rows.indexOf(startRow);
  const initial = runtime.store.getState().ui.selectedClipBankIds;
  const checkbox = event.target.closest(".idp-clip-bank-row__select");
  const keep = event.metaKey || event.ctrlKey || checkbox;
  const subtract = checkbox && boxes[first].checked;
  const win = bank.ownerDocument.defaultView;
  const controller = new AbortController();
  const options = { capture: true, signal: controller.signal };
  let last = -1;
  let preview;
  let frame;
  let y = event.clientY;

  function paint(selected) {
    const lookup = new Set(selected);
    boxes.forEach((box, index) => {
      const checked = lookup.has(ids[index]);
      rows[index].classList.toggle("is-selected", checked);
      box.checked = checked;
    });
    updateAllCheckbox(bank, boxes);
  }

  // Project the full range from the original selection, including skipped rows on a fast drag.
  function update() {
    if (!list.isConnected) return cancel();
    const index = rows.findIndex(row => row.getBoundingClientRect().bottom >= y);
    const end = index < 0 ? rows.length - 1 : index;
    if (last === end) return;
    last = end;
    preview = combine(keep ? initial : [], range(ids, first, end), subtract);
    paint(preview);
  }

  function scroll() {
    frame = null;
    const step = y < 36 ? -14 : y > win.innerHeight - 36 ? 14 : 0;
    if (!step || !list.isConnected) return;
    const previous = win.scrollY;
    win.scrollBy(0, step);
    if (previous === win.scrollY) return;
    update();
    frame = win.requestAnimationFrame(scroll);
  }

  function move(e) {
    if (e.pointerId !== event.pointerId) return;
    if (!e.buttons || !list.isConnected) return cancel();
    if (!preview) {
      if (Math.hypot(e.clientX - event.clientX, e.clientY - event.clientY) < 5) return;
      // Capture on the list, never on a Play, Share or Remove button.
      list.setPointerCapture(e.pointerId);
      list.classList.add("is-selecting");
    }
    y = e.clientY;
    update();
    if (!frame) frame = win.requestAnimationFrame(scroll);
  }

  function stop() {
    controller.abort();
    win.cancelAnimationFrame(frame);
    list.classList.remove("is-selecting");
  }

  function cancel() {
    stop();
    if (preview && list.isConnected) paint(initial);
  }

  win.addEventListener("pointermove", move, options);
  win.addEventListener("pointerup", e => {
    if (e.pointerId !== event.pointerId) return;
    stop();
    if (!preview || !list.isConnected) return;
    y = e.clientY;
    update();
    commit(runtime, preview, ids[first]);
  }, options);
  win.addEventListener("pointercancel", cancel, options);
  // Capturing blur here would cancel a drag when focus moves from the search box to a row.
  win.addEventListener("blur", cancel, { signal: controller.signal });
  win.addEventListener("keydown", e => {
    if (preview && e.key === "Escape") {
      e.preventDefault();
      cancel();
    }
  }, options);
}

export function mountClipBankSelection(root, runtime) {
  const bank = root.querySelector(".idp-clip-bank-organizer");
  if (!bank) return;
  const boxes = () => [...bank.querySelectorAll(inputSelector)];
  updateAllCheckbox(bank, boxes());
  if (mounted.has(bank)) return;
  mounted.add(bank);
  bank.addEventListener("pointerdown", e => beginDrag(e, bank, runtime));
  bank.addEventListener("change", e => {
    if (!e.target.matches("[data-idp-clip-select-visible]")) return;
    const visible = boxes().map(box => box.dataset.idpClipSelect);
    commit(runtime, combine(runtime.store.getState().ui.selectedClipBankIds, visible, !e.target.checked), null);
  });
  bank.addEventListener("click", e => {
    if (e.target.closest("[data-idp-clip-clear]")) {
      commit(runtime, [], null);
      return;
    }
    const row = selectionRow(e.target);
    if (!row || !(e.metaKey || e.ctrlKey || e.shiftKey)) return;
    e.preventDefault();
    e.stopPropagation();
    const id = row.querySelector(inputSelector).dataset.idpClipSelect;
    const initial = runtime.store.getState().ui.selectedClipBankIds;
    const ids = boxes().map(box => box.dataset.idpClipSelect);
    const anchor = ids.indexOf(runtime.clipSelectionAnchor);
    if (e.shiftKey && anchor >= 0 && initial.includes(ids[anchor])) {
      commit(runtime, combine(initial, range(ids, anchor, ids.indexOf(id))), ids[anchor]);
    } else {
      commit(runtime, combine(initial, [id], initial.includes(id)), id);
    }
  }, true);
}
