import { speechAvailability, startSpeech } from "./speech-input.mjs";
import { startLocalListener } from "./local-listener.mjs";
import { icon } from "./day-identity.mjs";
import { renderReview } from "./assistant-review.mjs";

const maxText = 120000;
const markup = `<div class="sd-line">
  <button type="button" data-listen aria-expanded="false">${icon("mic")}<span>Start listening</span></button>
  <span data-mic-time hidden></span>
  <button type="button" class="quiet" data-note-toggle aria-expanded="false" hidden>${icon("note")}<span>Add note</span></button>
  <small role="status"></small>
</div>
<div data-consent hidden>
  <strong>On-device notes</strong>
  <p>Ask everyone first. Audio stays on this device and is discarded after transcription. Only notes you approve go into the meeting record.</p>
  <div class="sd-line">
    <select aria-label="Spoken language"><option value="en-US">English</option><option value="sv-SE">Svenska</option></select>
    <button type="button" data-agree>Everyone agrees · Start</button>
  </div>
  <button type="button" class="quiet" data-type>Use text instead</button>
</div>
<div data-pack hidden>
  <p>Download local speech recognition from Hugging Face and jsDelivr (101 MB). Only the language files are cached. Listening starts after setup.</p>
  <button type="button">Download & start</button>
</div>
<details hidden><summary>Captured text · temporary</summary>
  <textarea aria-label="Temporary transcript" spellcheck="false" autocomplete="off" maxlength="${maxText}" rows="5"></textarea>
  <small>Check for missed words. Finish the conversation to review your draft.</small>
</details>`;

// One instance per person and editor, never shared through app state or form fields.
export function createListener(editor, model, setListening) {
  const { el, row } = editor;
  const doc = el.ownerDocument, win = doc.defaultView;
  const panel = doc.createElement("div");
  panel.className = "sd-listening";
  panel.innerHTML = markup;
  const get = selector => panel.querySelector(selector);
  const control = get("[data-listen]"), consent = get("[data-consent]"), pack = get("[data-pack]");
  const language = get("select"), status = get("[role=status]"), time = get("[data-mic-time]");
  const details = get("details"), transcript = get("textarea");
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
    setListening(live, panel, on);
    if (on) {
      control.setAttribute("aria-label", "Stop listening");
      control.focus({ preventScroll: true });
      el.scrollTop = 0;
    } else control.removeAttribute("aria-label");
  }
  language.value = win.navigator.language?.startsWith("sv") ? "sv-SE" : "en-US";
  let session, timer, pending, review, started, attempted = false, warning = "";
  const active = () => el.open && panel.isConnected && !doc.hidden && editor.row === row && el.classList.contains("sd-in-session");
  const show = label => { control.querySelector("span").textContent = label; };
  const settings = open => {
    consent.hidden = !open;
    pack.hidden = true;
    show(open ? "Cancel" : "Start listening");
    control.setAttribute("aria-expanded", String(open));
  };
  function reset(message = "") {
    const previous = session;
    session = null;
    pending = null;
    win.clearInterval(timer);
    doc.removeEventListener("visibilitychange", visibility);
    win.removeEventListener("pagehide", interrupt);
    previous?.handle?.abort();
    focusMode(false);
    settings(false);
    control.disabled = false;
    panel.removeAttribute("data-active");
    time.hidden = true;
    transcript.readOnly = false;
    status.textContent = message;
  }
  function interrupt() {
    if (session) warning = "Listening stopped. Check for missing words.";
    reset(warning);
  }
  function visibility() { if (doc.hidden) interrupt(); }
  function tick() {
    const seconds = Math.max(0, Math.floor((Date.now() - started) / 1000));
    time.textContent = Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0");
    if (seconds >= 90 * 60 && !pending) {
      warning = "90-minute limit reached. Check the transcript before continuing.";
      stop();
    }
  }
  function stop() {
    if (pending) return pending;
    if (!session || !panel.hasAttribute("data-active")) {
      reset(warning);
      return Promise.resolve();
    }
    const current = session;
    control.disabled = true;
    panel.removeAttribute("data-active");
    focusMode(false);
    status.textContent = "";
    show("Finishing…");
    win.clearInterval(timer);
    pending = current.handle.stop().then(() => {
      if (current === session) reset(warning || (transcript.value.trim() ? "Ready for review" : "No speech detected."));
    });
    return pending;
  }
  async function begin(download) {
    if (!active() || session) return;
    settings(false);
    attempted = true;
    const current = session = {};
    const valid = () => session === current && active();
    doc.addEventListener("visibilitychange", visibility);
    win.addEventListener("pagehide", interrupt);
    transcript.readOnly = true;
    show("Cancel");
    status.textContent = "Preparing on-device listening…";
    const lang = language.value;
    const handlers = {
      onDownloadNeeded() {
        if (!valid()) return;
        reset();
        show("Cancel");
        pack.hidden = false;
        control.setAttribute("aria-expanded", "true");
        get("[data-pack] button").focus();
      },
      onProgress(mb) { if (valid()) status.textContent = "Preparing speech · " + mb + " MB"; },
      onStart() {
        if (!valid()) return;
        started = Date.now();
        time.hidden = false;
        show("Stop");
        panel.setAttribute("data-active", "");
        status.textContent = "Listening";
        focusMode(true);
        tick();
        timer = win.setInterval(tick, 1000);
      },
      onText(text) {
        if (!valid() || !text.trim()) return;
        if (transcript.value.length + text.length + 1 > maxText) {
          warning = "Transcript full. Listening stopped. Review before saving.";
          reset(warning);
          return;
        }
        transcript.value += (transcript.value ? "\n" : "") + text.trim();
        details.hidden = false;
        editor.dirty = editor.otherEdits = true;
      },
      onError(message) {
        if (current !== session) return;
        warning = message;
        reset(message);
        details.hidden = false;
      },
    };
    const native = !download && await speechAvailability(win, lang) === "available";
    if (valid()) current.handle = native ? startSpeech(win, lang, handlers) : startLocalListener(win, handlers, download);
  }

  control.addEventListener("click", () => {
    if (session) return stop();
    if (!pack.hidden) return reset();
    settings(consent.hidden);
    if (!consent.hidden) language.focus();
  });
  get("[data-agree]").addEventListener("click", () => begin(false));
  get("[data-pack] button").addEventListener("click", () => begin(true));
  get("[data-type]").addEventListener("click", () => {
    settings(false);
    details.hidden = false;
    details.open = true;
    transcript.focus();
  });
  return {
    panel, stop, interrupt,
    review() {
      const source = transcript.value.trim();
      if (!source && !review && !attempted) return;
      const message = warning || (!source ? "No speech captured. Check your written notes before saving." : "");
      review = renderReview(editor, model, source, language.value, message, review);
    },
    get hasDraft() { return Boolean(review || attempted || transcript.value.trim()); },
    get slot() { return this.reviewing ? review.slot : null; },
    get reviewing() { return !!review && el.classList.contains("sd-closing"); },
    approved(command) { return review.approved(command); },
    destroy() {
      reset();
      editor.assistantSlot = false;
      transcript.value = "";
      review?.remove();
      review = null;
      panel.remove();
    },
  };
}
