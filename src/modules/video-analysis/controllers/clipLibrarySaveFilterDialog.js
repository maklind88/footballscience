export function openClipLibrarySaveFilterDialog(doc, { suggestedName, save, restoreFocus }) {
  const existing = doc.querySelector(".video-analysis-save-filter-dialog[open]");
  if (existing) return;
  const dialog = doc.createElement("dialog");
  dialog.className = "video-analysis-save-filter-dialog";
  dialog.setAttribute("aria-labelledby", "video-analysis-save-filter-title");
  dialog.innerHTML = `
    <form>
      <header><h2 id="video-analysis-save-filter-title">Save filter</h2></header>
      <div class="video-analysis-save-filter-dialog__body">
        <label>Filter name<input name="filterName" type="text" maxlength="180" required autofocus></label>
        <p role="alert" hidden></p>
      </div>
      <footer><button type="button" data-cancel>Cancel</button><button type="submit">Save</button></footer>
    </form>`;
  const form = dialog.querySelector("form");
  const name = form.elements.filterName;
  const cancel = dialog.querySelector("[data-cancel]");
  const submit = dialog.querySelector('[type="submit"]');
  const error = dialog.querySelector('[role="alert"]');
  name.value = suggestedName;
  let saving = false;

  cancel.addEventListener("click", () => dialog.close());
  dialog.addEventListener("cancel", event => { if (saving) event.preventDefault(); });
  dialog.addEventListener("close", () => { dialog.remove(); restoreFocus(); }, { once: true });
  name.addEventListener("input", () => { name.setCustomValidity(""); error.hidden = true; });
  form.addEventListener("submit", async event => {
    event.preventDefault();
    if (saving) return;
    const title = name.value.trim();
    if (!title) {
      name.setCustomValidity("Enter a filter name.");
      name.reportValidity();
      return;
    }
    saving = name.readOnly = cancel.disabled = submit.disabled = true;
    error.hidden = true;
    try {
      await save(title);
      dialog.close();
    } catch {
      error.textContent = "Could not save filter. Try again.";
      error.hidden = false;
      saving = name.readOnly = cancel.disabled = submit.disabled = false;
      name.focus();
    }
  });
  doc.body.append(dialog);
  dialog.showModal();
  name.select();
}
