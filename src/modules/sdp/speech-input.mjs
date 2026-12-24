// Staff speech must never fall back to the browser's default (potentially remote) service.
const unavailable = "On-device speech is unavailable. You can still type notes.";
const interrupted = "Listening stopped unexpectedly. Check your notes before continuing.";
const incomplete = "Listening stopped. Check the last sentence before saving.";

function localSpeech(win, lang) {
  if (win.isSecureContext === false || !["sv-SE", "en-US"].includes(lang)) return;
  const Speech = win.SpeechRecognition || win.webkitSpeechRecognition;
  if (Speech?.prototype && "processLocally" in Speech.prototype && typeof Speech.available === "function") {
    return Speech;
  }
}

export async function speechAvailability(win, lang) {
  try {
    const Speech = localSpeech(win, lang);
    if (!Speech) return "unavailable";
    const state = await Speech.available({ langs: [lang], processLocally: true });
    if (state === "available") return state;
  } catch { /* Browser policy or language support can block the probe. */ }
  return "unavailable";
}

function notice(error) {
  switch (error) {
    case "not-allowed":
    case "NotAllowedError": return "Allow microphone access to listen, or type your notes.";
    case "audio-capture": return "Check your microphone and start listening again.";
    case "service-not-allowed":
    case "language-not-supported": return unavailable;
    case "no-speech": return "No speech detected. Start listening again when ready.";
    default: return interrupted;
  }
}

export function startSpeech(win, lang, { onText, onStart, onError }) {
  let listener, timeout, finish;
  let closed = false;
  let stopping = false;
  let cursor = 0;
  const done = new Promise(resolve => { finish = resolve; });

  function settle(message, cancel = false) {
    if (closed) return;
    closed = true;
    clearTimeout(timeout);
    if (listener) {
      listener.onresult = listener.onstart = listener.onerror = listener.onend = null;
      if (cancel) {
        try { listener.abort(); } catch { /* Device may already have detached. */ }
      }
    }
    finish();
    if (message) onError(message);
  }

  function stop() {
    if (!closed && !stopping) {
      stopping = true;
      // The last words can arrive after stop(), but a broken device must not block review.
      timeout = setTimeout(() => settle(incomplete, true), 2000);
      try { listener.stop(); } catch { settle(incomplete, true); }
    }
    return done;
  }

  function results({ results }) {
    // Final entries in the cumulative result list are immutable. Identical words
    // spoken twice at different indices are two real utterances.
    while (!closed && cursor < results.length && results[cursor].isFinal) {
      const text = results[cursor++][0]?.transcript?.trim();
      if (text) onText(text);
    }
  }

  try {
    const Speech = localSpeech(win, lang);
    if (!Speech) throw new Error();
    listener = new Speech();
    listener.lang = lang;
    listener.continuous = true;
    listener.interimResults = false;
    listener.processLocally = true;
    if (listener.processLocally !== true) throw new Error();
    listener.onstart = () => { if (!closed && !stopping) onStart?.(); };
    listener.onresult = results;
    listener.onerror = event => settle(notice(event.error), true);
    listener.onend = () => settle(stopping ? "" : interrupted);
    listener.start();
  } catch (error) {
    // Let the caller store the handle before handling synchronous start failures.
    queueMicrotask(() => settle(error.name === "NotAllowedError" ? notice(error.name) : unavailable, true));
  }

  return { stop, abort: () => settle("", true) };
}
