import { reminderKey } from "./coach-reminders.mjs";

function label(row) {
  if (row.kind === "reflections") return "New player feedback";
  if (row.kind === "schedule-change") return "Schedule updated";
  if (row.kind === "training-review") return "Training reflection reminder";
  if (row.type === "task") return "A task was assigned to you";
  return "New reminders or updates";
}

function keys(row) {
  if (row.kind === "training-review") return [
    row.personalPending && JSON.stringify(["personal", row.id, row.remindedAt || 0]),
    row.teamPending && JSON.stringify(["team", row.id]),
  ].filter(Boolean);
  return [reminderKey(row)];
}

// Compare settled bell snapshots in memory only. The banner is a preview,
// never a receipt. Neither showing it nor dismissing it moves editor focus.
export function createStaffBanners({ doc, scope, open }) {
  const win = doc.defaultView;
  let owner, previous, feedbackCount, banner, timer;
  function hide() {
    win.clearTimeout(timer);
    banner?.remove();
    banner = null;
  }
  function show(text) {
    hide();
    banner = doc.createElement("aside");
    banner.className = "staff-arrival";
    banner.setAttribute("aria-label", "Staff notification");
    banner.innerHTML = `<button type="button" data-open-notices>
        <img width="34" height="34" src="/assets/football-science-mark.png" alt="">
        <span><strong>Football Science</strong><span role="status"></span></span>
      </button>
      <button type="button" aria-label="Dismiss banner">×</button>`;
    banner.addEventListener("click", event => {
      const view = event.target.closest("[data-open-notices]");
      hide();
      if (view && owner && scope() === owner) open();
    });
    doc.body.append(banner);
    banner.querySelector('[role="status"]').textContent = text;
    function expire() {
      if (banner?.matches(":hover, :focus-within")) timer = win.setTimeout(expire, 2000);
      else hide();
    }
    timer = win.setTimeout(expire, 7000);
  }

  const reset = () => { hide(); owner = previous = null; };
  win.addEventListener("pagehide", reset);
  win.addEventListener("platform:user-change", () => { if (owner !== scope()) reset(); });
  doc.addEventListener("visibilitychange", () => { if (doc.hidden) hide(); });
  return (current, rows, ready, dialogOpen, partial) => {
    if (current !== owner) reset();
    owner = current;
    if (dialogOpen) hide();
    if (!owner || !ready || !rows) return;
    const nextFeedback = rows.find(row => row.kind === "reflections")?.count || 0;
    const fresh = previous ? rows.filter(row => {
      if (row.kind === "reflections" && nextFeedback !== feedbackCount) return nextFeedback > feedbackCount;
      return keys(row).some(key => !previous.has(key));
    }) : [];
    if (!partial || nextFeedback) feedbackCount = nextFeedback;
    // Keep a short history so a failed fetch followed by a recovery is silent.
    previous = new Set([...new Set([...rows.flatMap(keys), ...(previous || [])])].slice(0, 1024));
    if (dialogOpen || doc.hidden || !doc.hasFocus() || !fresh.length) return;
    show(fresh.length > 1 ? "New reminders or updates" : label(fresh[0]));
  };
}
