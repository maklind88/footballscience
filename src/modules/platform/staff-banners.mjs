import { reminderKey } from "./coach-reminders.mjs";
import { staffAlertBrand } from "./staff-alert-brand.mjs";
import { homeIcon } from "../home/home-icons.mjs";

export function staffBannerLabel(rows) {
  const [row] = rows;
  if (rows.some(item => item.kind !== row.kind || item.type !== row.type)) {
    return ["reminder", "New reminders and updates", "View all in Notifications"];
  }
  if (row.kind === "reflections") return ["feedback", "New player feedback in IDP"];
  if (row.kind === "schedule-change") return ["schedule", "Team calendar updated"];
  if (row.kind === "training-review") return ["training", "Training reflection reminder", "Sessions · Reflection due"];
  if (row.kind === "idp-training") return ["idp", "IDP exercise ready", "Review on Player Board"];
  if (row.kind === "idp-reviews") return ["idp", "IDP review due", "Player development"];
  if (row.kind === "availability") return ["squad", "Player availability updated", "Squad Room"];
  if (row.type === "task") return ["task", rows.length === 1 ? "New assignment for you" : "New assignments for you", "Home · Tasks"];
  return ["reminder", "New reminders and updates", "Review in Notifications"];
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
  function show([kind, title, detail = ""]) {
    hide();
    banner = doc.createElement("aside");
    banner.className = "staff-arrival";
    banner.setAttribute("aria-label", "Staff notification");
    banner.innerHTML = `<button type="button" class="staff-alert-open" data-open-notices>
        ${staffAlertBrand(kind)}
        <strong class="staff-alert-title" role="status"></strong>
        ${detail ? '<span class="staff-alert-detail"></span>' : ""}
      </button>
      <button type="button" class="staff-alert-close" aria-label="Dismiss banner">${homeIcon("x")}</button>`;
    banner.addEventListener("click", event => {
      const view = event.target.closest("[data-open-notices]");
      hide();
      if (view && owner && scope() === owner) open();
    });
    doc.body.append(banner);
    banner.querySelector('[role="status"]').textContent = title;
    if (detail) banner.querySelector(".staff-alert-detail").textContent = detail;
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
    show(staffBannerLabel(fresh));
  };
}
