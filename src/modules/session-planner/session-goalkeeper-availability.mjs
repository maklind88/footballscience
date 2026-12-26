import { escapeHtml } from "../../core/runtime-ui-helpers.mjs";
import { getTeamGoalkeeperAvailability } from "./session-goalkeeper-requirements.mjs";

function getParticipation({ record, participation, planningOnly }) {
  if (planningOnly) return { label: "Planning only", tone: "pending" };
  if (!record || !Number.isFinite(participation) || participation < 0 || participation > 100) {
    return { label: "Not set", tone: "pending" };
  }
  const tone = participation === 100 ? "full" : participation === 0 ? "out" : "limited";
  return { label: `${participation}%`, tone };
}

// Session Planner has already applied the selected date and Squad exclusions.
// Training guests are visible to the coach but do not increase the squad count.
export function getGoalkeeperPlanningContext(blocks, items, { getRoleProfile, isTemporary, includeRoster = false }) {
  const squad = [];
  const goalkeeperRoster = [];
  for (const item of items) {
    const { player } = item;
    const guest = isTemporary(player);
    if (guest && !includeRoster) continue;
    if (getRoleProfile(player).roleKey !== "goalkeeper") continue;
    if (!guest) squad.push(item);
    if (!includeRoster) continue;
    goalkeeperRoster.push({
      name: player.name,
      group: guest ? (player.rosterType === "academy" ? "Academy" : "Guest") : "",
      ...getParticipation(item),
    });
  }
  return { goalkeeperAvailability: getTeamGoalkeeperAvailability(blocks, squad), goalkeeperRoster };
}

export function renderGoalkeeperAvailability(roster = []) {
  return `
    <section class="session-medical-availability session-gk-availability" aria-label="Goalkeeper availability">
      <header><span>GK availability</span></header>
      ${roster.length ? `
        <dl>
          ${roster.map(({ name, group, label, tone }) => `
            <div>
              <dt>${escapeHtml(name)}${group ? ` <small>${escapeHtml(group)}</small>` : ""}</dt>
              <dd class="is-${escapeHtml(tone)}">${escapeHtml(label)}</dd>
            </div>
          `).join("")}
        </dl>
      ` : "<p>No goalkeepers listed for this day.</p>"}
    </section>
  `;
}
