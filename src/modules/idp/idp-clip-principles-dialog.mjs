import { escapeHtml } from "../video-analysis/components/renderHelpers.js";
import { playerHeaderIcon } from "../video-analysis/components/playerHeaderIcons.js";
import { idpClipBankPrincipleSelection } from "./domain/idp.models.mjs";
import { activePreviewClip } from "./idp-clip-preview-controller.mjs";
import { canEditIdpClipPrinciples, idpClipPrinciples, MAX_IDP_CLIP_PRINCIPLES } from "./idp-clip-principles.mjs";

function searchKey(value) {
  return String(value).normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

function renderForm(selected, canEdit) {
  const choices = idpClipPrinciples
    .filter(({ id }) => canEdit || selected.has(id))
    .sort((a, b) => Number(selected.has(b.id)) - Number(selected.has(a.id)) || a.label.localeCompare(b.label));
  return `
    <form>
      <header>
        <h2 id="idp-clip-principles-title">Principles</h2>
        <button type="button" data-idp-clip-principles-close aria-label="Close principles">${playerHeaderIcon("x")}</button>
      </header>
      <input type="search" data-idp-clip-principles-search aria-label="Search principles"
        placeholder="Search principles" aria-controls="idp-clip-principles-list" autocomplete="off" autofocus>
      <fieldset id="idp-clip-principles-list" aria-label="Clip principles" ${canEdit ? "" : "disabled"}>
        ${choices.map(({ id, label, group }) => `
          <label data-idp-principle-option data-search="${escapeHtml(searchKey(`${label} ${group}`))}">
            <input type="checkbox" value="${escapeHtml(id)}" ${selected.has(id) ? "checked" : ""}>
            <span>${escapeHtml(label)}<small>${escapeHtml(group)}</small></span>
          </label>
        `).join("")}
      </fieldset>
      <p data-idp-clip-principles-empty role="status" hidden></p>
      <p data-idp-clip-principles-error role="alert" hidden></p>
      <footer>
        <span data-idp-clip-principles-count aria-live="polite"></span>
        <button type="button" data-idp-clip-principles-close>${canEdit ? "Cancel" : "Done"}</button>
        ${canEdit ? '<button type="submit">Save principles</button>' : ""}
      </footer>
    </form>`;
}

function bindSearch(dialog, search) {
  const empty = dialog.querySelector("[data-idp-clip-principles-empty]");
  const list = dialog.querySelector("fieldset");
  const options = [...list.querySelectorAll("[data-idp-principle-option]")];

  function filterChoices() {
    const words = searchKey(search.value).trim().split(/\s+/).filter(Boolean);
    for (const option of options) option.hidden = !words.every((word) => option.dataset.search.includes(word));
    empty.textContent = words.length ? "No matching principles." : "No principles selected.";
    const hasResults = options.some((option) => !option.hidden);
    list.hidden = !hasResults;
    empty.hidden = hasResults;
  }

  search.addEventListener("input", filterChoices);
  search.addEventListener("keydown", (event) => {
    if (event.key === "Enter") event.preventDefault();
  });
  filterChoices();
}

function bindSave(dialog, runtime, clip, form, fieldset, stillCurrent, canEdit) {
  const options = [...fieldset.querySelectorAll("input[type='checkbox']")];
  const count = dialog.querySelector("[data-idp-clip-principles-count]");
  const error = dialog.querySelector("[data-idp-clip-principles-error]");
  const save = form.querySelector("[type='submit']");
  const closeButtons = dialog.querySelectorAll("[data-idp-clip-principles-close]");
  let saving = false;

  function updateCount() {
    const selected = options.filter((option) => option.checked).length;
    count.textContent = canEdit ? `${selected} / ${MAX_IDP_CLIP_PRINCIPLES} selected` : `${selected} selected`;
    for (const option of options) option.disabled = !option.checked && selected >= MAX_IDP_CLIP_PRINCIPLES;
  }

  dialog.addEventListener("cancel", (event) => {
    if (saving) event.preventDefault();
  });
  for (const button of closeButtons) button.addEventListener("click", () => dialog.close());
  form.addEventListener("change", updateCount);
  updateCount();

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!canEdit || saving || !stillCurrent()) return;
    saving = true;
    error.hidden = true;
    fieldset.disabled = true;
    save.disabled = true;
    save.textContent = "Saving…";
    for (const button of closeButtons) button.disabled = true;
    try {
      await runtime.actions.updateClipBankPrinciples({
        id: clip.id, playerId: clip.playerId, rowVersion: clip.rowVersion,
        principleIds: options.filter((option) => option.checked).map((option) => option.value),
      });
      if (dialog.open) dialog.close();
    } catch (failure) {
      error.textContent = failure?.message || "Could not save the principles. Try again.";
      error.hidden = false;
    } finally {
      saving = false;
      fieldset.disabled = false;
      save.disabled = false;
      save.textContent = "Save principles";
      for (const button of closeButtons) button.disabled = false;
    }
  });
}

export function openIdpClipPrinciples(trigger, runtime) {
  const clip = activePreviewClip(runtime);
  const panel = trigger.closest(".idp-clip-preview-panel");
  const doc = trigger.ownerDocument;
  if (!clip || !panel || doc.querySelector("dialog.idp-clip-principles-dialog[open]")) return;
  const video = panel.querySelector("[data-idp-clip-preview-video]");
  const wasPlaying = video && !video.paused;
  const { playerDetail } = runtime.store.getState();
  const canEdit = runtime.context.canEdit?.() && playerDetail?.profile?.status?.toLowerCase() !== "none"
    && Boolean(clip.rowVersion) && canEditIdpClipPrinciples(clip.status);
  const dialog = doc.createElement("dialog");
  dialog.className = "idp-clip-principles-dialog";
  dialog.setAttribute("aria-labelledby", "idp-clip-principles-title");
  dialog.innerHTML = renderForm(new Set(idpClipBankPrincipleSelection(clip)), canEdit);
  const form = dialog.querySelector("form");
  const search = dialog.querySelector("[data-idp-clip-principles-search]");
  const fieldset = dialog.querySelector("fieldset");
  const stillCurrent = () => panel.isConnected && activePreviewClip(runtime)?.id === clip.id
    && runtime.store.getState().ui.selectedPlayerId === clip.playerId;

  bindSearch(dialog, search);
  bindSave(dialog, runtime, clip, form, fieldset, stillCurrent, canEdit);
  dialog.addEventListener("close", () => {
    dialog.remove();
    if (!stillCurrent()) return;
    panel.querySelector("[data-idp-clip-principles-open]")?.focus({ preventScroll: true });
    if (wasPlaying && video.isConnected) video.play().catch(() => {});
  }, { once: true });
  doc.body.append(dialog);
  dialog.showModal();
  if (wasPlaying) video.pause();
}
