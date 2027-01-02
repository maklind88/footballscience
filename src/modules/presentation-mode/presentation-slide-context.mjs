import { renderPresentationToolIcon as icon } from "./presentation-toolbar-icons.mjs";
import { customSlideName, maxSlideName, renameSlide, slideTitle } from "./presentation-slide-names.mjs";
import { movedSlideOrder } from "./presentation-slide-reorder.mjs";

const quantity = n => n + (n === 1 ? " slide" : " slides");
const changed = "Slides have changed. Reopen the menu and try again.";
const actionsFor = (slides, keys) => {
  const targets = slides.filter(slide => keys.has(slide.id));
  const copies = new Set(targets.filter(slide => slide.infoSlide?.id && !slide.readOnly).map(slide => slide.id));
  const removals = new Set(targets.filter(slide => copies.has(slide.id) || slide.removableOverview).map(slide => slide.id));
  return { targets, copies, removals };
};

function menuMarkup(slides, keys, { targets, copies, removals }) {
  const single = keys.size === 1;
  const one = targets[0];
  const item = (action, glyph, label, disabled = false, shortcut = "") =>
    `<button type="button" role="menuitem" data-action="${action}" ${disabled ? "disabled" : ""}>
      ${icon(glyph)}${label}${shortcut ? `<kbd aria-hidden="true">${shortcut}</kbd>` : ""}
    </button>`;
  const number = String(one.index + 1).padStart(2, "0");
  const heading = `<header><span>${single ? number : keys.size}</span><strong></strong></header>`;
  const present = single ? item("present", "present", "Present from here") : "";
  if (one.readOnly) return heading + present;
  return heading +
    (single ? item("rename", "rename", "Rename slide", false, "F2") : "") +
    (copies.size ? item("duplicate", "duplicate", single ? "Duplicate slide" : "Duplicate " + quantity(copies.size)) : "") +
    item("transition", "transition", "Transition…") +
    present + "<hr>" +
    item("first", "first", "Move to beginning", !movedSlideOrder(slides, keys, 0)) +
    item("last", "last", "Move to end", !movedSlideOrder(slides, keys, slides.length)) +
    (removals.size ? "<hr>" + item("delete", "trash", single ? "Delete slide…" : "Delete " + quantity(removals.size) + "…") : "");
}

// A second native dialog also works above the modal All slides grid. Keep
// keyboard commands local so Backspace in the input never deletes an object.
function popup(editor, card, point) {
  const { documentRef, win, view } = editor;
  view.cancelSlideDialog?.();
  const dialog = documentRef.createElement("dialog");
  dialog.className = "presentation-slide-context";
  const rect = card.getBoundingClientRect();
  const x = point?.x ?? rect.left;
  const y = point?.y ?? rect.bottom;
  function place() {
    const { offsetWidth: w, offsetHeight: h } = dialog;
    const top = y + h + 8 <= win.innerHeight ? y : Math.max(8, Math.min(rect.top - 4, y) - h);
    dialog.style.left = Math.max(8, Math.min(x, win.innerWidth - w - 8)) + "px";
    dialog.style.top = Math.max(8, Math.min(top, win.innerHeight - h - 8)) + "px";
  }
  function close() {
    if (view.cancelSlideDialog === close) view.cancelSlideDialog = null;
    win.removeEventListener("resize", place);
    card.removeAttribute("data-menu-target");
    dialog.close();
    dialog.remove();
  }
  function show(label, html, menu = false) {
    dialog.setAttribute("aria-label", label);
    dialog.innerHTML = menu ? '<div role="menu" aria-label="Slide actions">' + html + "</div>" : html;
    if (!dialog.open) {
      card.focus({ preventScroll: true });
      card.setAttribute("data-menu-target", "");
      documentRef.body.append(dialog);
      dialog.showModal();
    }
    place();
  }
  function error(message) {
    if (!dialog.open) return;
    show("Slide action", '<section><p role="alert"></p><footer><button data-cancel>Close</button></footer></section>');
    dialog.querySelector("p").textContent = message;
    dialog.querySelector("button").focus();
    place();
  }
  view.cancelSlideDialog = close;
  win.addEventListener("resize", place);
  dialog.addEventListener("cancel", e => { e.preventDefault(); close(); });
  dialog.addEventListener("click", e => {
    if (e.target.closest("[data-cancel]")) return close();
    if (e.target !== dialog) return;
    const r = dialog.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) close();
  });
  dialog.addEventListener("keydown", e => {
    e.stopPropagation();
    if (e.isComposing) return;
    const items = [...dialog.querySelectorAll('[role="menuitem"]:enabled')];
    if (e.key === "Escape" || (items.length && e.key === "Tab")) {
      e.preventDefault();
      return close();
    }
    if (!items.length) return;
    if (e.key === "F2") {
      e.preventDefault();
      dialog.querySelector('[data-action="rename"]')?.click();
      return;
    }
    const index = items.indexOf(e.target);
    const next = { ArrowUp: index - 1, ArrowDown: index + 1, Home: 0, End: items.length - 1 }[e.key];
    if (!Number.isInteger(next)) return;
    e.preventDefault();
    items[(next + items.length) % items.length].focus();
  });
  return { dialog, show, error, close, place };
}

function renameForm(ui, slide, onSave) {
  ui.show("Rename slide", `<form>
    <h2>Rename slide</h2>
    <input type="text" aria-label="Slide name" maxlength="${maxSlideName}" autocomplete="off" required>
    <p>Only the name in navigation changes.</p>
    <footer>${customSlideName(slide) ? '<button type="button" data-reset>Use original</button>' : ""}
      <button type="button" data-cancel>Cancel</button>
      <button type="submit">Rename</button>
    </footer></form>`);
  const input = ui.dialog.querySelector("input");
  input.value = slideTitle(slide);
  input.focus();
  input.select();
  input.oninput = () => { ui.dialog.querySelector("[type=submit]").disabled = !input.value.trim(); };
  ui.dialog.querySelector("[data-reset]")?.addEventListener("click", () => onSave(""));
  ui.dialog.querySelector("form").onsubmit = e => {
    e.preventDefault();
    if (input.value.trim()) onSave(input.value.trim());
  };
}

function confirmDelete(ui, { targets, removals }, onConfirm) {
  const count = removals.size;
  const protectedCount = targets.length - count;
  ui.show("Delete slides", `<section>
    <h2>Delete ${quantity(count)}?</h2>
    <p></p>
    <footer><button type="button" data-cancel>Cancel</button>
      <button type="button" data-confirm>Delete ${quantity(count)}</button>
    </footer></section>`);
  const title = slideTitle(targets.find(slide => removals.has(slide.id)));
  ui.dialog.querySelector("p").textContent =
    (count === 1 ? "Remove “" + title + "” from this meeting?" : "Remove these slides from this meeting?") +
    (protectedCount ? " " + quantity(protectedCount) + " will stay protected." : "");
  ui.dialog.querySelector("[data-confirm]").onclick = onConfirm;
  ui.dialog.querySelector("[data-cancel]").focus();
  ui.place();
}

export function createSlideContextMenu(editor) {
  const { state, view, order, decks, navigation } = editor;

  const editing = () => state.isOpen && !state.presenting && state.dragSlideIndex === null && !editor.access?.viewing();

  function fromCanvas(menu, rename) {
    const card = view.root.querySelector(".presentation-slide-tabs [aria-current]");
    view.root.querySelector("[data-presentation-context-menu]")?.remove();
    if (!editing() || !card || !card.draggable || card.dataset.slideKey !== menu.slideId) return;
    editor.drag.clearSelection();
    show(card, new Set([menu.slideId]), menu, rename);
  }

  function open(event) {
    if (!editing()) return false;
    const card = event.target.closest?.("button[data-slide-key]");
    if (!card || card.hidden) return false;
    const finder = view.slideFinder;
    const list = finder?.list || view.root?.querySelector(".presentation-slide-tabs");
    if (!list || card.parentElement !== list) return false;
    const rename = event.key === "F2";
    if (rename && !card.draggable) return false;
    event.preventDefault();
    event.stopPropagation();
    editor.menu.closeContextMenu();
    view.root.querySelector("[data-presentation-context-menu]")?.remove();
    const point = event.type === "contextmenu" && (event.clientX || event.clientY)
      ? { x: event.clientX, y: event.clientY } : null;
    show(card, (finder || editor.drag).contextKeys(card), point, rename);
    return true;
  }

  function show(card, keys, point, rename) {
    const { meetingSession, slideFinder: finder } = view;
    const { slides, dateValue, meetingType } = view.renderedModel;
    const id = card.dataset.slideKey;
    const group = actionsFor(slides, keys);
    const slide = group.targets.find(item => item.id === id);
    if (!slide || group.targets.length !== keys.size) return;
    const ui = popup(editor, card, point);

    function run(action) {
      if (!ui.dialog.open) return;
      try {
        if (!editing() || meetingSession !== view.meetingSession || meetingType !== state.meetingType
            || dateValue !== state.dateValue || view.slideFinder !== finder
            || (editor.access && !editor.access.canRender())) return ui.close();
        const current = view.renderedModel.slides;
        if (!decks.canWrite(decks.getDeckForDate()) || slides.length !== current.length ||
            slides.some((item, i) => item.id !== current[i].id || item.readOnly !== current[i].readOnly)) {
          return ui.error(changed);
        }
        action();
      } catch {
        ui.error("Could not save the change. Try again.");
      }
    }

    function focusCard(key) {
      const rows = finder?.list || view.root.querySelector(".presentation-slide-tabs");
      const row = [...rows.children].find(item => !item.hidden && item.dataset.slideKey === key);
      row?.focus({ preventScroll: true });
      row?.scrollIntoView({ block: "nearest", inline: "nearest" });
    }

    function batch(action) {
      const request = order.prepareSlideBatch(action, action === "delete" ? group.removals : group.copies);
      if (request.error) return ui.error(request.error);
      const commit = () => {
        const result = request.commit();
        if (result.error) return ui.error(result.error);
        ui.close();
        if (finder) finder.afterBatch(result.copies);
        else {
          editor.drag.clearSelection();
          focusCard(result.copies[0] || view.renderedModel.slides[state.slideIndex]?.id);
        }
      };
      if (action === "delete") confirmDelete(ui, group, () => run(commit));
      else commit();
    }

    function choose(action) {
      if (action === "present") {
        ui.close();
        finder?.close();
        navigation.goToSlide(slide.index);
        editor.player.playbackSession.begin(false);
      } else if (action === "rename") {
        renameForm(ui, slide, value => run(() => {
          const message = renameSlide(editor, slide, value);
          if (message) return ui.error(message);
          ui.close();
          editor.stage.render();
          focusCard(id);
        }));
      } else if (action === "transition") {
        ui.close();
        order.finderOrder.transition(keys);
      } else if (action === "first" || action === "last") {
        const end = action === "last";
        if (!order.drag.begin(id)) return ui.error(changed);
        const message = order.drag.finish(end ? slides.at(-1).id : slides[0].id, end, keys);
        if (message) return ui.error(message);
        ui.close();
        focusCard(id);
      } else if (action === "delete" || action === "duplicate") batch(action);
    }

    ui.show("Slide actions", menuMarkup(slides, keys, group), true);
    ui.dialog.querySelector("strong").textContent = keys.size > 1 ? "Slides selected" : slideTitle(slide);
    ui.dialog.querySelector('[role="menu"]').onclick = e => {
      const item = e.target.closest("button:enabled");
      if (item) run(() => choose(item.dataset.action));
    };
    if (rename && keys.size === 1) run(() => choose("rename"));
    else ui.dialog.querySelector("button:enabled").focus({ preventScroll: true });
  }

  function keyboard(event) {
    if (event.key === "ContextMenu" || event.key === "F2" || (event.shiftKey && event.key === "F10")) open(event);
  }
  return { open, keyboard, fromCanvas };
}
