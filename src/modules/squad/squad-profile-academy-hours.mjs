import { defaultEscapeHtml as esc } from "../../core/default-escape-html.mjs";
import { formatHours, playerHours } from "../academy/academy-hours.mjs";

const monthLabel = new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
const sourceKeys = new Set(["football-player-profiles-v1", "football-workspace-hub-v3", "football-schedule-v1"]);

function renderSummary({ month, minutes, yearMinutes, plannedMinutes, yearMissing, days }) {
  const period = monthLabel.format(new Date(month + "-01T00:00:00Z"));
  const metric = (label, value) => `<div><dt>${esc(label)}</dt><dd>${esc(formatHours(value))}</dd></div>`;
  const count = yearMissing + days.filter(day => day.planned && day.missing).length;
  const review = count ? `<small>Review ${count} ${count === 1 ? "day" : "days"} with missing times in Academy.</small>` : "";
  return `<section class="squad-profile-section squad-academy-hours" aria-label="PBR hours">
    <h3>PBR hours</h3>
    <dl>${metric(period, minutes)}${metric("Year to date", yearMinutes)}
      ${plannedMinutes ? metric("Planned this month", plannedMinutes) : ""}</dl>
    ${review}
  </section>`;
}

// Profile edits defer full workspace refreshes. Refresh the read-only summary
// independently, including when the server withdraws Academy access mid-edit.
export function createSquadAcademyHours({ win, getScope, canView, readPlayerProfilesState, readScheduleState }) {
  let slot, playerId, scope;
  function refresh() {
    if (!slot?.isConnected) {
      slot = null;
      return;
    }
    let html = "";
    if (scope === getScope() && canView?.()) {
      const state = readPlayerProfilesState();
      if (state?.academy && !state.academyRestricted && state.players.some(p => p.id === playerId)) {
        const hours = playerHours({ state, events: readScheduleState()?.events || [], playerId });
        if (hours) html = renderSummary(hours);
      }
    }
    if (html !== slot.innerHTML) slot.innerHTML = html;
    slot.hidden = !html;
  }
  for (const name of ["footballscience:central-state-ready", "footballscience:central-state-partial", "platform:user-change", "pageshow"]) {
    win.addEventListener?.(name, refresh);
  }
  win.addEventListener?.("storage", event => {
    if (!event.key || sourceKeys.has(event.key)) refresh();
  });
  return (node, id, state) => {
    slot = node && state?.academy?.members?.some(member => member.playerId === id) && !state.academyRestricted ? node : null;
    if (!slot) return;
    playerId = id;
    scope = getScope();
    refresh();
  };
}
