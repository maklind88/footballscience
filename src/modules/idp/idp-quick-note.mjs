import { escapeHtml } from "../../core/runtime-ui-helpers.mjs";
import { activeProfileFocuses, focusLevel, focusLevels } from "./domain/idp-focus-selection.mjs";

const formSelector = "[data-idp-quick-note]";
const noteLimit = 800; // Keep the entire note visible after normalizeIdpEvidence.

export function renderQuickNote(profile, focuses, selectedId) {
  const firstName = profile.playerName?.trim().split(/\s+/)[0];
  const prompt = firstName ? `What did you notice about ${firstName}?` : "What did you notice?";
  const options = focuses.map((focus) => {
    const level = focusLevels[focusLevel(focus)] || "Focus";
    const label = focus.title ? `${level} · ${focus.title}` : level;
    return `<option value="${escapeHtml(focus.id)}"${focus.id === selectedId ? " selected" : ""}>${escapeHtml(label)}</option>`;
  });
  return `<form class="idp-quick-note" data-idp-quick-note="${escapeHtml(profile.playerId)}" aria-label="Quick coach note">
    <textarea name="note" aria-label="Coach note" placeholder="${escapeHtml(prompt)}" maxlength="${noteLimit}" required rows="2"></textarea>
    <div class="idp-quick-note-tools">
      <label>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 7H7a5 5 0 0 0 0 10h3m4-10h3a5 5 0 0 1 0 10h-3M8 12h8"/></svg>
        <select name="focusId" aria-label="Link observation to focus" required>${options.join("")}</select>
        <svg class="idp-note-chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>
      </label>
      <div class="idp-quick-note-actions">
        <span><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="10" width="16" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3m-4 5v2"/></svg>Staff only</span>
        <button type="submit" disabled>Save note</button>
      </div>
    </div>
    <p role="status" aria-live="polite" hidden></p>
  </form>`;
}

function updateForm(form, draft) {
  const { note, focusId } = form.elements;
  const submit = form.querySelector("button");
  const feedback = form.querySelector('[role="status"]');
  if (note.value !== draft.text) note.value = draft.text;
  if (draft.focusId) focusId.value = draft.focusId;
  // A refresh may have archived the chosen focus. Never retarget an existing draft.
  if (!focusId.value && !focusId.querySelector('option[value=""]')) {
    focusId.add(new Option("Choose a current focus", "", false, true), 0);
  }
  note.readOnly = draft.pending;
  focusId.disabled = draft.pending || focusId.options.length === 1;
  submit.disabled = draft.pending || !note.value.trim() || !focusId.value;
  submit.textContent = draft.pending ? "Saving…" : "Save note";
  feedback.textContent = !focusId.value ? "That focus is no longer active. Choose another focus." : draft.message;
  feedback.classList.toggle("is-error", draft.failed || !focusId.value);
  feedback.hidden = !feedback.textContent;
}

function staffScope({ currentUser, team, teamName }) {
  return JSON.stringify([currentUser?.id || currentUser?.userId, currentUser?.role, team?.id || teamName]);
}

// In-memory only. Background refreshes and opening a card can replace the entire form.
export function mountQuickNote(runtime, root, canEdit) {
  const scope = staffScope(runtime.context);
  if (!canEdit(runtime.context) || runtime.noteScope !== scope) {
    runtime.noteDrafts = new Map();
    runtime.noteScope = scope;
  }
  const form = root.querySelector?.(formSelector);
  if (!form) return;
  const playerId = form.dataset.idpQuickNote;
  const drafts = runtime.noteDrafts;
  const draft = drafts.get(playerId) || { text: "", focusId: "", message: "", failed: false, pending: false };
  drafts.set(playerId, draft);
  const { note, focusId } = form.elements;
  updateForm(form, draft);
  form.oninput = form.onchange = () => {
    if (draft.pending) return;
    Object.assign(draft, { text: note.value, focusId: focusId.value, message: "", failed: false });
    updateForm(form, draft);
  };
  form.onsubmit = async (event) => {
    event.preventDefault();
    const { ui, playerDetail } = runtime.store.getState();
    const current = () => runtime.noteDrafts === drafts && runtime.store.getState().ui.selectedPlayerId === playerId;
    if (draft.pending || !root.contains(form) || !current() || !canEdit(runtime.context)
      || ui.actionMode || ui.clipPreviewOpen || ui.idpPlayerBoardOpen || playerDetail?.profile?.playerId !== playerId) return;
    const text = note.value.trim();
    if (!text || text.length > noteLimit || !activeProfileFocuses(playerDetail).some((f) => f.id === focusId.value)) return;
    const data = new FormData();
    data.set("focusId", focusId.value);
    data.set("note", text);
    data.set("evidenceType", "Coach Note");
    Object.assign(draft, { pending: true, text: note.value, focusId: focusId.value, message: "", failed: false });
    updateForm(form, draft);
    try {
      const refreshed = await runtime.actions.addEvidence(data, { inlineFor: current });
      draft.text = "";
      draft.message = refreshed ? "Note saved." : "Note saved. Reopen the profile to refresh observations.";
    } catch {
      draft.failed = true;
      draft.message = "Save not confirmed. Check the observations before trying again.";
    } finally {
      draft.pending = false;
      const visible = current() && root.querySelector(formSelector);
      if (visible?.dataset?.idpQuickNote === playerId) updateForm(visible, draft);
    }
  };
}
