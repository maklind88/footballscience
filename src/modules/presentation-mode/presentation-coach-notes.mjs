// One private entry per coach and playback step, outside the presentation deck.
const coachNotesStorageKey = "football-presentation-coach-notes-v1";
const panelMarkup = `
  <div class="coach-notes-private">
    <svg aria-hidden="true" viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round">
      <rect x="4" y="10" width="16" height="12" rx="3"/><path d="M7 10V7a5 5 0 0 1 10 0v3M12 15v2"/>
    </svg>Presenter · Visible on this screen
  </div>
  <h3>Coach notes</h3>
  <textarea data-coach-note-input aria-label="Coach notes" dir="auto" placeholder="Add a note for this step…"
    spellcheck="false" autocomplete="off" autocorrect="off"></textarea>
  <div class="coach-notes-feedback">
    <span role="status" data-coach-note-status></span>
    <button type="button" data-coach-note-retry hidden>Retry</button>
  </div>
  <div class="coach-notes-upcoming"><span>Up next</span><strong data-coach-note-next></strong></div>`;

function noteKey(scope, { dateValue, meetingType, slideId, step = 0 }) {
  if (!scope || !dateValue || !meetingType || !slideId) return "";
  return coachNotesStorageKey + ":" + JSON.stringify([scope, dateValue, meetingType, slideId, String(step)]);
}

export function createCoachNotes({ win, getScope }) {
  const pending = new Map();
  let current = null;
  let selection = null;

  function scope() {
    try { return String(getScope?.() || "").trim(); }
    catch { return ""; }
  }

  function warnBeforeLeaving(event) {
    if (![...pending.values()].some(entry => entry.scope === scope())) return;
    event.preventDefault();
    event.returnValue = "";
  }

  function beforeRender(root) {
    selection = null;
    const input = current?.input;
    if (input && root?.contains(input) && input.ownerDocument.activeElement === input) {
      selection = { key: current.key, start: input.selectionStart, end: input.selectionEnd,
        direction: input.selectionDirection, scroll: input.scrollTop };
    }
    current = null;
  }

  function mount(root, context) {
    const panel = root?.querySelector("[data-coach-notes]");
    if (!panel) return;
    const owner = scope();
    const key = noteKey(owner, context);
    if (current?.input && panel.contains(current.input)) beforeRender(root);
    panel.innerHTML = panelMarkup;
    panel.querySelector("[data-coach-note-next]").textContent = context.next || "End of meeting";
    const input = panel.querySelector("[data-coach-note-input]");
    const status = panel.querySelector("[data-coach-note-status]");
    const retry = panel.querySelector("[data-coach-note-retry]");
    current = { key, input };

    function report(message, failed = false) {
      if (status.textContent !== message) status.textContent = message;
      status.classList.toggle("is-warning", failed);
      retry.hidden = !failed || !key;
    }

    function valid() {
      if (current?.input !== input || !root.contains(input)) return false;
      if (key && scope() === owner) return true;
      input.value = "";
      input.readOnly = true;
      report("Notes unavailable for this account.", true);
      retry.hidden = true;
      return false;
    }

    function load() {
      if (!valid()) return;
      try {
        input.value = win.sessionStorage.getItem(key) ?? "";
        input.readOnly = false;
        report(input.value ? "Saved in this tab" : "This tab only");
      } catch {
        // Never replace a note with an empty field after a failed read.
        input.readOnly = true;
        report("Could not load this note.", true);
      }
    }

    function save() {
      if (!valid() || input.readOnly) return;
      const value = input.value;
      try {
        const store = win.sessionStorage;
        if (value) store.setItem(key, value);
        else store.removeItem(key);
        if (store.getItem(key) !== (value || null)) throw new Error("Note read-back failed");
        pending.delete(key);
        if (!pending.size) win.removeEventListener("beforeunload", warnBeforeLeaving);
        report(value ? "Saved in this tab" : "This tab only");
      } catch {
        pending.set(key, { scope: owner, value });
        win.addEventListener("beforeunload", warnBeforeLeaving);
        report("Save failed. Copy before reloading.", true);
      }
    }

    if (pending.has(key)) {
      input.value = pending.get(key).value;
      report("Save failed. Copy before reloading.", true);
    } else load();
    input.addEventListener("focus", valid);
    input.addEventListener("input", save);
    retry.addEventListener("click", () => input.readOnly ? load() : save());
    if (selection?.key === key && !input.readOnly) {
      input.focus({ preventScroll: true });
      input.setSelectionRange(selection.start, selection.end, selection.direction);
      input.scrollTop = selection.scroll;
    }
    selection = null;
  }

  return { beforeRender, mount };
}
