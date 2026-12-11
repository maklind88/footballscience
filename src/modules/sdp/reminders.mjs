// The same deadlines drive Requires Attention and the anonymous navigation reminder.
export function dueSoon(model) {
  return model.attention.some(item => item.kind !== "plan" && item.date && item.date <= model.horizon &&
    (item.ref || item.overdue || item.kind !== "meeting"));
}

export function createReminder({ root, win, scope, getAuthToken, canView }) {
  let timer, previous, pending, activeView = "";
  const doc = root.ownerDocument;
  const current = key => scope().key === key && activeView !== "sdp";
  function mark(value) {
    for (const entry of doc.querySelectorAll('[data-open-workspace="sdp"]')) {
      if (!entry.matches(".platform-nav-item, .top-icon-menu-item")) continue;
      entry.classList.toggle("has-notification", value);
      if (value) entry.setAttribute("aria-description", "Development follow-ups due soon or overdue");
      else entry.removeAttribute("aria-description");
    }
  }
  function reset() {
    pending?.abort();
    win.clearTimeout(timer);
    previous = null;
    mark(false);
  }
  async function check() {
    const { key, teamId, actorId } = scope();
    if (!actorId || !current(key) || !canView() || doc.hidden) return;
    if (previous?.key === key && Date.now() - previous.at < 900000) return mark(previous.value);
    if (pending) return;
    pending = new AbortController();
    try {
      const token = await getAuthToken();
      if (!token || !current(key)) return;
      const params = new URLSearchParams({ reminders: "1" });
      if (teamId) params.set("teamId", teamId);
      const res = await win.fetch("/api/sdp?" + params, {
        headers: { Authorization: "Bearer " + token }, redirect: "error", cache: "no-store", signal: pending.signal,
      });
      const result = res.ok ? await res.json() : null;
      if (!current(key) || !canView()) return;
      const value = Boolean(result?.ok && result.actorId === actorId && result.dueSoon);
      previous = { key, value, at: Date.now() };
      mark(value);
    } catch {
      if (current(key)) mark(false);
    } finally { pending = null; }
  }
  function schedule() {
    win.clearTimeout(timer);
    if (activeView === "home") timer = win.setTimeout(async () => {
      await check();
      if (activeView === "home") timer = win.setTimeout(schedule, 900000);
    }, 3000);
  }
  win.addEventListener("platform:user-change", reset);
  return view => {
    activeView = view;
    if (view === "sdp" || (previous && previous.key !== scope().key)) reset();
    if (previous) queueMicrotask(() => mark(Boolean(previous?.value && current(previous.key))));
    schedule();
  };
}
