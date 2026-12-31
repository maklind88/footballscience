import { copySelection, outsidePlan, pasteBlock } from "./rehab-calendar.mjs";
import { attachRehabOrder } from "./rehab-order.mjs";

// The copied exercises stay in this mounted player/plan, not on the system clipboard.
export function mountRehabSelection({ head, dayPanel, state, active, save, updateClipboard, signal }) {
  const doc = dayPanel.ownerDocument;
  const current = () => state.days.find(x => x.day === state.date);
  const rows = () => [...dayPanel.querySelectorAll("[data-rx-index]")];
  const selected = new Set();
  let anchor, whole = false, selectionDate, revision;

  function reset() {
    selected.clear();
    whole = false;
    anchor = undefined;
  }

  function paint() {
    const all = dayPanel.querySelector("[data-rx-all]");
    const list = rows();
    if (all) {
      all.checked = selected.size === list.length;
      all.indeterminate = selected.size > 0 && !all.checked;
    }
    list.forEach((row, i) => {
      row.querySelector("[data-rx-select]").checked = selected.has(i);
      row.classList.toggle("rx-selected", selected.has(i));
    });
    const copy = dayPanel.querySelector("[data-rx=copy-day]");
    if (copy) {
      const count = whole ? 0 : selected.size;
      copy.textContent = count ? "Copy (" + count + ")" : "Copy day";
      copy.classList.toggle("rx-picked", whole || !!count);
      copy.title = count ? "Copy selected exercises" : "Copy whole day";
    }
    head.querySelector('.rx-day[aria-pressed="true"]')?.classList.toggle("rx-picked", whole);
  }

  function selectAll(day = false, checked = true) {
    reset();
    whole = day && checked && Boolean(copySelection(current()));
    if (checked) rows().forEach((_, i) => selected.add(i));
    paint();
  }

  function select(i, range) {
    whole = false;
    if (range && anchor !== undefined) {
      for (let j = Math.min(i, anchor); j <= Math.max(i, anchor); j++) selected.add(j);
    } else {
      if (selected.has(i)) selected.delete(i);
      else selected.add(i);
      anchor = i;
    }
    paint();
  }

  function copy(index) {
    const single = index !== undefined && (whole || !selected.has(index));
    const indices = single ? [index] : !whole && selected.size ? [...selected].sort((a, b) => a - b) : undefined;
    const value = copySelection(current(), indices);
    if (!value) return;
    state.clipboard = value;
    reset();
    paint();
    updateClipboard();
    head.querySelector('.rx-day[aria-pressed="true"]')?.focus({ preventScroll: true });
    head.scrollIntoView({ block: "nearest" });
    return true;
  }

  function paste() {
    if (!state.clipboard) return;
    if (pasteBlock(state)) {
      head.querySelector(".rx-clipboard")?.scrollIntoView({ block: "nearest" });
      return;
    }
    const { source, sourceRevision, exerciseId, exerciseIds } = state.clipboard;
    return save({ action: "paste", source, sourceRevision, exerciseId, exerciseIds });
  }

  const available = () => !state.busy && !state.follow && !state.templates && state.date &&
    !head.inert && !dayPanel.inert && active();
  const order = attachRehabOrder({ dayPanel, current, available, selected, rows, save, restore(ids) {
    reset();
    current().exercises.forEach((item, i) => { if (ids.includes(item.id)) selected.add(i); });
    paint();
  } });
  dayPanel.addEventListener("click", event => {
    if (event.defaultPrevented) return;
    if (!available()) {
      if (event.target.matches("[data-rx-select], [data-rx-all]")) event.preventDefault();
      return;
    }
    const target = event.target;
    if (target.matches("[data-rx-all]")) return selectAll(false, target.checked);
    const row = target.closest("[data-rx-index]");
    if (!row || target.closest("button, a, [data-rx-move]")) return;
    select(Number(row.dataset.rxIndex), event.shiftKey);
    if (!target.matches("input")) row.querySelector("[data-rx-select]").focus({ preventScroll: true });
  });

  function shortcut(event) {
    if (event.defaultPrevented || event.isComposing || event.altKey || !available() ||
        !dayPanel.getClientRects().length || outsidePlan(state.date, state.plan)) return;
    const target = event.target === doc.body ? doc.activeElement : event.target;
    if (!target?.closest) return;
    if (target !== doc.body && !head.contains(target) && !dayPanel.contains(target) &&
        !target.closest("[data-medical-programs-back]")) return;
    if (target.closest('textarea, select, input:not([type="checkbox"]), [contenteditable], [role="textbox"], dialog, [role="dialog"]') ||
        [...doc.querySelectorAll('dialog[open], [role="dialog"]:not([hidden])')].some(el => el.getClientRects().length)) return;
    const keyboard = event.type === "keydown";
    const key = keyboard ? event.key.toLowerCase() : event.type === "copy" ? "c" : "v";
    if (key === "escape") {
      if (!order.cancel()) {
        if (!whole && !selected.size) return;
        selectAll(false, false);
      }
    } else {
      if ((keyboard && !event.metaKey && !event.ctrlKey) || order.dragging || !doc.getSelection()?.isCollapsed) return;
      if (key === "a" && current()?.exercises.length) selectAll();
      else if (key === "c" && (whole || selected.size || target.closest(".rx-day"))) {
        if (!event.repeat && !copy()) return;
        // Some hosts only enable Paste after a non-empty native Copy. No player or exercise data.
        if (!keyboard) event.clipboardData?.setData("text/plain", "Football Science");
      } else if (key === "v" && state.clipboard) {
        if (!event.repeat) void paste();
      } else return;
    }
    event.preventDefault();
    event.stopPropagation();
  }
  for (const type of ["keydown", "copy", "paste"]) doc.addEventListener(type, shortcut, { signal });

  return {
    refresh(daySelected = false) {
      order.cancel();
      const row = current();
      if (daySelected || state.follow || state.templates || selectionDate !== state.date || revision !== row?.revision) reset();
      selectionDate = state.date;
      revision = row?.revision;
      if (daySelected) selectAll(true);
      else if (selected.size || whole) paint();
    },
    reset, copy, paste,
    get dragging() { return order.dragging; },
  };
}
