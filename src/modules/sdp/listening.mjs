import { bindVoice } from "../season-review/voice.mjs";
import { recordButton, voiceStatus, voiceClip } from "../season-review/voice-controls.mjs";
import { icon } from "./day-identity.mjs";
import { conversationDraft, draftContext, renderReview } from "./assistant-review.mjs";

const maxText = 120000;
const markup = `<div class="sd-line">
  ${recordButton(icon("mic"))}
  ${voiceStatus}
  <button type="button" class="quiet" data-note-toggle aria-expanded="false" hidden>${icon("note")}<span>Add note</span></button>
  <small class="sd-audio-privacy">${icon("lock")} Audio stays on this device</small>
  <button type="button" class="quiet" data-transcript-toggle aria-controls="sd-transcript" aria-expanded="false" hidden>
    Transcript ${icon("down")}</button>
</div>
<div data-consent hidden>
  <strong>Ask everyone before recording</strong>
  <p>Swedish and English · Up to 90 minutes. Audio stays on this device until you close the conversation. Only approved notes are saved.</p>
  <div class="sd-line">
    <button type="button" data-agree>Everyone agrees · Start</button>
    <button type="button" class="quiet" data-type>Use text instead</button>
  </div>
</div>
${voiceClip}
<div id="sd-transcript" hidden>
  <textarea aria-label="Temporary transcript" spellcheck="false" autocomplete="off" maxlength="${maxText}" rows="5"></textarea>
  <small>Temporary transcript. Check for missed words before finishing the conversation.</small>
</div>`;

// One instance per person and editor, never shared through app state or form fields.
export function createListener(editor, model, setListening) {
  const { el, row } = editor;
  const doc = el.ownerDocument, win = doc.defaultView;
  const panel = doc.createElement("div");
  panel.className = "sd-listening";
  panel.innerHTML = markup;
  const get = selector => panel.querySelector(selector);
  const control = get("[data-dictate]"), consent = get("[data-consent]");
  const agree = get("[data-agree]");
  const remove = get("[data-speech-clear]");
  remove.title = remove.textContent;
  remove.setAttribute("aria-label", remove.textContent);
  remove.innerHTML = `${icon("trash")}<span>Remove audio</span>`;
  const language = win.navigator.language?.startsWith("sv") ? "sv-SE" : "en-US";
  const transcript = get("textarea"), expand = get("[data-transcript-toggle]");
  function showTranscript(open) {
    expand.hidden = false;
    expand.setAttribute("aria-expanded", String(open));
    get("#sd-transcript").hidden = !open;
  }
  expand.addEventListener("click", () => showTranscript(expand.getAttribute("aria-expanded") !== "true"));
  const note = el.querySelector('[name="notes"]'), toggle = get("[data-note-toggle]");
  function showNote(open) {
    note.closest("label").hidden = !open;
    toggle.setAttribute("aria-expanded", String(open));
    toggle.querySelector("span").textContent = open ? "Hide note" : "Add note";
  }
  toggle.addEventListener("click", () => {
    showNote(toggle.getAttribute("aria-expanded") !== "true");
    if (!note.closest("label").hidden) note.focus();
  });
  function focusMode(on) {
    const live = panel.closest("[data-live-view]");
    if (!live || live.hasAttribute("data-listening") === on) return;
    toggle.hidden = !on;
    showNote(!on);
    setListening(live, on);
    if (on) {
      control.focus({ preventScroll: true });
      el.scrollTop = 0;
    }
  }

  let review, attempted = false, warning = "", closed = false, revision = 0;
  function settings(open) {
    consent.hidden = !open;
    control.querySelector("span").textContent = open ? "Cancel" : "Record";
    control.setAttribute("aria-expanded", String(open));
    if (open) agree.focus();
  }
  const draft = conversationDraft(language);
  let prepareNotes;
  function clearPending() {
    win.clearTimeout(prepareNotes);
  }
  const voice = bindVoice(el, {
    onText(text) {
      // No DOM controls, storage or form changes while listening. Coalesce
      // decoder updates and invalidate tentative conclusions on corrections.
      clearPending();
      prepareNotes = win.setTimeout(() => {
        if (closed || editor.row !== row || !panel.hasAttribute("data-active")) return;
        const source = [transcript.value.trim(), text].filter(Boolean).join("\n");
        if (source.length <= maxText) draft.read(source, draftContext(editor, model));
      }, 350);
    },
    panel, transcript,
    isCurrent: () => !closed && editor.row === row,
    consent: () => settings(consent.hidden),
    warn(message) { warning = message; },
    onStage(stage, busy) {
      transcript.readOnly = busy;
      const active = stage === "recording";
      if (!active) clearPending();
      if (active) {
        attempted = true;
        editor.dirty = editor.otherEdits = true;
      }
      panel.toggleAttribute("data-active", active);
      focusMode(active);
    },
  });

  transcript.addEventListener("input", () => {
    expand.hidden = false;
    editor.dirty = editor.otherEdits = true;
  });
  agree.addEventListener("click", () => {
    if (consent.hidden || !el.classList.contains("sd-in-session")) return;
    settings(false);
    voice.record();
  });
  get("[data-type]").addEventListener("click", () => {
    settings(false);
    showTranscript(true);
    transcript.focus();
  });
  return {
    panel,
    async stop() {
      const now = ++revision;
      if (!consent.hidden) settings(false);
      return await voice.finish() && !closed && revision === now;
    },
    interrupt() {
      revision++;
      if (!consent.hidden) settings(false);
      voice.pause();
    },
    review() {
      const source = transcript.value.trim();
      if (!source && !review && !attempted) return;
      const message = warning || (!source ? "No speech captured. Check your written notes before saving." : "");
      review = renderReview(editor, model, source, language, message, review, draft);
    },
    get hasDraft() { return Boolean(review || attempted || voice.hasDraft() || transcript.value.trim()); },
    get slot() { return this.reviewing ? review.slot : null; },
    get reviewing() { return !!review && el.classList.contains("sd-closing"); },
    approved(command) { return review.approved(command); },
    destroy() {
      closed = true;
      clearPending();
      draft.clear();
      voice.close();
      editor.assistantSlot = false;
      transcript.value = "";
      review?.remove();
      review = null;
      panel.remove();
    },
  };
}
