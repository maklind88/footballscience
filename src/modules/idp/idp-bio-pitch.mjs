import { escapeHtml } from "../../core/runtime-ui-helpers.mjs";
import { createPlayerProfileAgeHelpers } from "../squad/player-profile-age-helpers.mjs";
import { playerProfilePreferredSideOptions } from "../squad/player-profile-options.mjs";
import { getPlayerProfileAgeCacheEntry } from "../squad/player-profile-runtime-accessors.mjs";
import { findSquadPlayer } from "./idp-adapter.mjs";

const { getPlayerProfileDisplayAgeValue } = createPlayerProfileAgeHelpers({
  getAgeCacheEntry(player) {
    // The standalone IDP workspace can run before the Squad facade is mounted.
    try { return getPlayerProfileAgeCacheEntry(player); }
    catch (error) {
      if (error instanceof ReferenceError) return null;
      throw error;
    }
  },
});

export function getSquadFacts({ ui, playerDetail }, context) {
  if (ui.profileView !== "player-profile" || !ui.selectedPlayerId
    || playerDetail?.profile?.playerId !== ui.selectedPlayerId) return null;
  const player = findSquadPlayer(context.getPlayerProfilesState() || {}, ui.selectedPlayerId);
  if (!player || player.deletedAt || player.archivedAt) return null;
  return {
    age: getPlayerProfileDisplayAgeValue(player),
    secondaryRoles: Array.isArray(player.secondaryRoles) ? player.secondaryRoles : [],
    side: playerProfilePreferredSideOptions.find(({ key }) => key === player.preferredSide)?.label,
  };
}

// Percentage anchors for Squad role codes, attacking up the pitch. A position
// group such as Defender alone cannot tell us which specific role to plot.
const anchors = {
  GK: [50, 86],
  LB: [16, 70], CB: [50, 73], RB: [84, 70],
  LWB: [15, 49], RWB: [85, 49],
  6: [50, 60], 8: [50, 47], 10: [50, 34],
  LW: [17, 22], ST: [50, 16], RW: [83, 22],
};

function normalizeRole(value) {
  const role = String(value ?? "").trim();
  const code = role.toUpperCase();
  if (code === "GOALKEEPER") return "GK";
  return Object.hasOwn(anchors, code) ? code : role;
}

// As in Sessions Planner, the base of each post is 88% down the goal image.
const goalEnd = `<path d="M69 26v60h162V26M113 26v20h74V26M123 86a34 34 0 0 0 54 0M13 32a6 6 0 0 0 6-6m262 0a6 6 0 0 0 6 6"/>
  <circle cx="150" cy="65" r="1.7" fill="currentColor" stroke="none"/>
  <image href="assets/set-pieces/pitch-goal-reference.png" x="129.3" y="4.18" width="41.4" height="24.8"/>`;

const pitchLines = `<svg viewBox="0 0 300 410" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.3">
  <path d="M13 26h274v358H13zM13 205h274"/>
  ${goalEnd}<g transform="rotate(180 150 205)">${goalEnd}</g>
  <circle cx="150" cy="205" r="34"/><circle cx="150" cy="205" r="1.8" fill="currentColor"/>
</svg>`;

function renderPitch(primary, others) {
  const secondary = others.filter((role) => Object.hasOwn(anchors, role));
  const hasPrimary = Object.hasOwn(anchors, primary);
  const plotted = hasPrimary ? [primary, ...secondary] : secondary;
  const label = [
    hasPrimary ? `Primary position ${primary}` : "",
    secondary.length ? `Also plays ${secondary.join(", ")}` : "",
  ].filter(Boolean).join(". ");
  const markers = plotted.map((role) => {
    const [x, y] = anchors[role];
    return `<span class="idp-bio-pin${role === primary ? "" : " is-secondary"}" data-role="${role}" style="left:${x}%;top:${y}%">${role}</span>`;
  }).join("");
  return `<div class="idp-bio-pitch" role="img" aria-label="${label || "No position mapped"}">
    ${pitchLines}
    ${markers || '<span class="idp-bio-pitch-empty">No position mapped</span>'}
  </div>`;
}

export function renderBioPitch(profile, squad, strongFoot = "") {
  const position = normalizeRole(profile.position);
  const primary = normalizeRole(profile.role) || (Object.hasOwn(anchors, position) ? position : "");
  const others = [...new Set((squad?.secondaryRoles || []).map(normalizeRole))]
    .filter((role) => role && role !== primary);
  const fact = (label, value) => `<div><dt>${label}</dt><dd>${escapeHtml(value || "—")}</dd></div>`;
  return `<article class="idp-bio-facts" aria-label="Player details">
    <div class="idp-bio-pitch-layout">
      ${renderPitch(primary, others)}
      <div>
        <dl class="idp-bio-role-key">
          ${fact("Primary", primary)}
          ${others.length ? fact("Also plays", others.join(", ")) : ""}
        </dl>
        <dl class="idp-bio-attributes">
          ${fact("Age", squad?.age)}
          ${fact("Squad no.", profile.squadNumber)}
          ${fact("Side", squad?.side)}
          ${fact("Strong foot", strongFoot)}
        </dl>
      </div>
    </div>
  </article>`;
}
