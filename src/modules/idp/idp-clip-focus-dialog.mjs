import { playerHeaderIcon } from "../video-analysis/components/playerHeaderIcons.js";
import { isClipFocusOption } from "./idp-clip-bank-renderer.mjs";
import { activePreviewClip } from "./idp-clip-preview-controller.mjs";
import { canEditIdpClipPrinciples } from "./idp-clip-principles.mjs";

export function openIdpClipFocus(trigger, runtime) {
  const clip = activePreviewClip(runtime);
  const panel = trigger.closest(".idp-clip-preview-panel");
  const doc = trigger.ownerDocument;
  if (!clip?.rowVersion || !panel || !runtime.context.canEdit?.() || clip.status === "Marked As Evidence"
    || !canEditIdpClipPrinciples(clip.status) || doc.querySelector("dialog.idp-clip-tool-dialog[open]")) return;
  const stillCurrent = () => panel.isConnected && activePreviewClip(runtime)?.id === clip.id
    && runtime.store.getState().ui.selectedPlayerId === clip.playerId;
  if (!stillCurrent()) return;
  const choices = (runtime.store.getState().playerDetail.focuses || [])
    .filter((focus) => isClipFocusOption(focus) && focus.playerId === clip.playerId);
  const video = panel.querySelector("[data-idp-clip-preview-video]");
  const wasPlaying = video && !video.paused;
  const dialog = doc.createElement("dialog");
  dialog.className = "idp-clip-tool-dialog idp-clip-edit-dialog";
  dialog.setAttribute("aria-labelledby", "idp-clip-focus-title");
  dialog.innerHTML = `<form>
    <header><h2 id="idp-clip-focus-title">Link clip to focus</h2>
      <button type="button" aria-label="Close">${playerHeaderIcon("x")}</button></header>
    <fieldset class="idp-clip-edit-fields">
      <label>Player focus<select autofocus><option value="">No focus</option></select></label>
      <small>Linking does not share this clip. In FS Player, the link appears only when both the clip and focus are shared.</small>
    </fieldset>
    <p role="alert" hidden></p>
    <footer><button type="button">Cancel</button><button type="submit" disabled>Save link</button></footer>
  </form>`;
  const select = dialog.querySelector("select");
  const submit = dialog.querySelector('[type="submit"]');
  const error = dialog.querySelector('[role="alert"]');
  for (const focus of choices) select.add(new Option(focus.title, focus.id));
  if (clip.linkedFocusId && !choices.some((focus) => focus.id === clip.linkedFocusId)) {
    select.add(new Option("Previous focus", clip.linkedFocusId));
  }
  select.value = clip.linkedFocusId || "";
  const original = select.value;
  select.onchange = () => {
    submit.disabled = select.value === original;
    submit.textContent = select.value ? "Save link" : "Remove link";
  };
  dialog.querySelectorAll('[type="button"]').forEach((button) => { button.onclick = () => dialog.close(); });
  dialog.oncancel = (event) => { if (select.disabled) event.preventDefault(); };
  dialog.querySelector("form").onsubmit = async (event) => {
    event.preventDefault();
    if (submit.disabled || !stillCurrent()) return;
    dialog.querySelectorAll("button, select").forEach((control) => { control.disabled = true; });
    error.hidden = true;
    submit.textContent = "Saving…";
    try {
      await runtime.actions.updateClipFocus({
        id: clip.id, playerId: clip.playerId, rowVersion: clip.rowVersion, focusId: select.value,
      });
      dialog.close();
    } catch (failure) {
      error.textContent = failure?.message || "Could not save the link.";
      error.hidden = false;
      dialog.querySelectorAll("button, select").forEach((control) => { control.disabled = false; });
      select.onchange();
    }
  };
  dialog.onclose = () => {
    dialog.remove();
    if (!stillCurrent()) return;
    panel.querySelector("[data-idp-clip-focus-open]")?.focus({ preventScroll: true });
    if (wasPlaying && video.isConnected) video.play().catch(() => {});
  };
  doc.body.append(dialog);
  dialog.showModal();
  if (wasPlaying) video.pause();
}
