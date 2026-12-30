import { renderPresentationToolIcon as icon } from "./presentation-toolbar-icons.mjs";

export function createSlideBatchControls(dialog, list, order, onComplete) {
  const notice = dialog.querySelector("[role=alert]");
  const bar = dialog.ownerDocument.createElement("div");
  bar.className = "presentation-slide-batch";
  bar.setAttribute("role", "group");
  bar.setAttribute("aria-label", "Selected slides");
  bar.innerHTML = `<span aria-live="polite"></span>
    <button type="button" data-copy aria-keyshortcuts="Meta+D Control+D">${icon("duplicate")}Duplicate</button>
    <button type="button" data-remove aria-keyshortcuts="Delete Backspace">${icon("trash")}Delete</button>
    <button type="button" data-confirm></button>
    <button type="button" data-cancel>Cancel</button>`;
  dialog.append(bar);
  const status = bar.querySelector("span");
  const [copy, remove, confirm, cancel] = bar.querySelectorAll("button");
  let duplicable = new Set();
  let removable = new Set();
  let protectedCount = 0;
  let pending = null;

  function show(request = null) {
    pending = request;
    copy.hidden = remove.hidden = Boolean(request);
    cancel.hidden = confirm.hidden = !request;
    copy.disabled = !duplicable.size;
    remove.disabled = !removable.size;
    const quantity = `${removable.size} slide${removable.size === 1 ? "" : "s"}`;
    confirm.textContent = `Delete ${quantity}`;
    if (removable.size !== duplicable.size && !request) {
      status.textContent = `${removable.size} removable · ${duplicable.size} can be copied`;
    } else if (protectedCount) {
      status.textContent = `${removable.size} removable · ${protectedCount} protected from deletion`;
    } else if (request) {
      status.textContent = "Remove from this meeting?";
    } else {
      status.textContent = removable.size ? "Drag to move" : "Select slides";
    }
  }

  function update(active, selected) {
    bar.hidden = !active;
    const rows = [...list.children].filter(row => selected.has(row.dataset.slideKey));
    duplicable = new Set(rows.filter(row => row.dataset.editable === "true").map(row => row.dataset.slideKey));
    removable = new Set(duplicable);
    for (const row of rows) if (row.dataset.editable === "delete") removable.add(row.dataset.slideKey);
    protectedCount = selected.size - removable.size;
    show();
  }

  function cancelDelete() {
    if (!pending) return false;
    show();
    remove.focus();
    return true;
  }

  function run(action) {
    const targets = action === "duplicate" ? duplicable : removable;
    if (!targets.size || bar.hidden || list.classList.contains("is-reordering")) return;
    notice.hidden = true;
    try {
      const request = action === "confirm" ? pending : order.prepareBatch(action, targets);
      if (!request) return;
      if (!request.error && action === "delete") {
        show(request);
        cancel.focus();
        return;
      }
      const result = request.error ? request : request.commit();
      if (!result.error) {
        onComplete(result.copies);
        return;
      }
      notice.textContent = result.error;
    } catch {
      notice.textContent = "Could not save the slides. Please try again.";
    }
    cancelDelete();
    notice.hidden = false;
  }

  copy.addEventListener("click", () => run("duplicate"));
  remove.addEventListener("click", () => run("delete"));
  cancel.addEventListener("click", cancelDelete);
  confirm.addEventListener("click", () => run("confirm"));
  dialog.addEventListener("keydown", event => {
    if (event.defaultPrevented || event.isComposing || event.target.matches("input") || event.altKey) return;
    const command = event.ctrlKey || event.metaKey;
    const key = event.key.toLowerCase();
    const history = command && key === "z";
    const duplicate = command && key === "d" && !event.shiftKey;
    const deletion = !command && ["backspace", "delete"].includes(key);
    if (!history && (bar.hidden || !(duplicate || deletion))) return;
    event.preventDefault();
    if (event.repeat || pending || list.classList.contains("is-reordering")) return;
    if (history) {
      if (event.shiftKey) order.redo();
      else order.undo();
    } else run(duplicate ? "duplicate" : "delete");
  });
  return { update, cancelDelete };
}
