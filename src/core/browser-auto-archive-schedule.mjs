import { preferenceChanged, readAutoArchive } from "./browser-auto-archive-policy.mjs";

// Installed once after startup. Nothing here is awaited by login, save or sync.
export function scheduleAutoArchive({ win, getScope, epoch, quiet }) {
  const doc = win.document, minute = 60000;
  let timer, due = Infinity, running = false, lastInput = 0;
  const activity = () => { lastInput = Date.now(); };
  const idle = () => doc.visibilityState === "visible" && Date.now() - lastInput > 15000 &&
    !doc.querySelector("dialog[open]") &&
    !Array.from(doc.querySelectorAll("video")).some(video => !video.paused && !video.ended) &&
    !doc.activeElement?.matches?.("input, textarea, [contenteditable=true]") && quiet();
  function schedule(delay = minute) {
    if (running || due <= Date.now() + delay) return;
    due = Date.now() + delay;
    win.clearTimeout(timer);
    timer = win.setTimeout(() => {
      if (typeof win.requestIdleCallback === "function") win.requestIdleCallback(tick);
      else void tick();
    }, delay);
  }
  async function tick() {
    if (running) return;
    due = Infinity;
    running = true;
    let next = 0;
    try {
      const scope = getScope(), initial = epoch();
      const current = () => scope && getScope() === scope && epoch() === initial;
      if (!scope || !doc.defaultView) return;
      const setting = await readAutoArchive(win, scope);
      if (!current()) { next = minute; return; }
      if (!setting?.enabled) return;
      if (!idle()) { next = minute; return; }
      const { runAutoArchive } = await import("./browser-auto-archive.mjs");
      const result = await runAutoArchive({ win, scope, current, idle });
      next = result.more || result.status === "deferred" ? minute : 60 * minute;
    } catch { next = 15 * minute; }
    finally {
      running = false;
      if (next) schedule(next);
    }
  }
  for (const event of ["keydown", "pointerdown", "wheel", "touchstart"]) {
    doc.addEventListener(event, activity, { passive: true, capture: true });
  }
  const wake = () => schedule();
  win.addEventListener("platform:user-change", wake);
  win.addEventListener(preferenceChanged, wake);
  win.addEventListener("storage", event => {
    if (!event.key?.startsWith("football-data-safety-auto-archive-v1:")) return;
    // Routine progress writes from another tab must not start a ping-pong.
    try {
      const before = JSON.parse(event.oldValue), after = JSON.parse(event.newValue);
      if (before?.enabled !== after?.enabled || before?.since !== after?.since) wake();
    } catch { /* Invalid preferences cannot authorize work. */ }
  });
  doc.addEventListener("visibilitychange", () => { if (!doc.hidden) wake(); });
  void tick();
}
