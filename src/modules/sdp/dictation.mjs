// Never start a remote recognizer for staff records. Keep only the reviewed text.
export function bindDictation(dialog) {
  const field = dialog.querySelector("[name=observation]");
  const control = dialog.querySelector("[data-dictate]");
  if (!field || !control) return;
  const view = dialog.ownerDocument.defaultView;
  const Speech = view.SpeechRecognition || view.webkitSpeechRecognition;
  const lang = view.navigator.language || "en-US";
  if (!Speech?.available || !("processLocally" in Speech.prototype)) return;
  const status = dialog.querySelector("[data-speech-status]");
  const current = () => !dialog.ownerDocument.hidden && dialog.open && field.isConnected && !field.form.inert;
  let active;
  const hide = () => { if (dialog.ownerDocument.hidden) cancel(); };
  const reset = text => {
    dialog.ownerDocument.removeEventListener("visibilitychange", hide);
    active = null;
    control.textContent = "Dictate";
    status.textContent = text;
  };
  function cancel() {
    const listener = active;
    reset("Dictation stopped.");
    try { listener?.abort(); } catch { /* Already stopped by the device. */ }
  }
  // Opening a text field must not initialize a speech service or query language packs.
  control.hidden = false;
  status.textContent = "On-device dictation · " + lang;
  control.addEventListener("click", () => {
    if (!current()) return;
    if (active) {
      status.textContent = "Finishing dictation…";
      try { active.stop(); } catch { cancel(); }
      return;
    }
    const fallback = "Dictation unavailable. Type or use your keyboard’s dictation.";
    try {
      const listener = new Speech();
      listener.processLocally = true;
      if (listener.processLocally !== true) return reset(fallback);
      active = listener;
      listener.lang = lang;
      listener.onresult = event => {
        if (listener !== active || !current()) return;
        const words = event.results[0][0].transcript.trim();
        const value = [field.value.trimEnd(), words].filter(Boolean).join(" ");
        if (value.length > field.maxLength) return reset("Text limit reached. Shorten your observation and try again.");
        field.value = value;
        field.dispatchEvent(new view.Event("input", { bubbles: true }));
        reset("Check the text before saving.");
        field.focus();
      };
      listener.onerror = () => { if (active === listener) reset(fallback); };
      listener.onend = () => { if (active === listener) reset("No speech captured. Try again or type."); };
      dialog.ownerDocument.addEventListener("visibilitychange", hide);
      listener.start();
      control.textContent = "Stop dictation";
      status.textContent = "Listening on this device…";
    } catch { reset(fallback); }
  });
  return () => { if (active) cancel(); };
}
