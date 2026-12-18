import { escapeHtml } from "../../core/runtime-ui-helpers.mjs";
import { createPlayerProfileAgeHelpers } from "../squad/player-profile-age-helpers.mjs";
import { playerProfilePreferredSideOptions } from "../squad/player-profile-options.mjs";
import { getPlayerProfileAgeCacheEntry } from "../squad/player-profile-runtime-accessors.mjs";
import { isPitchRole, pitchPositions, renderPositionButton, renderPositionSummary } from "./idp-position-ratings.mjs";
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

function normalizeRole(value) {
  const role = String(value ?? "").trim();
  const code = role.toUpperCase();
  if (code === "GOALKEEPER") return "GK";
  return isPitchRole(code) ? code : role;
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

function renderPitch(primary, others, ratings, positions) {
  if (ratings) {
    const buttons = positions.map((p) => renderPositionButton(p, primary, others, ratings)).join("");
    return `<div id="idp-profile-positions" class="idp-bio-pitch is-interactive" role="group" aria-label="Rate positions">
      ${pitchLines}${buttons || '<span class="idp-bio-pitch-empty">No position mapped</span>'}
    </div>`;
  }
  // Without staff access, show only positions already visible in Squad.
  const secondary = others.filter(isPitchRole);
  const label = [
    isPitchRole(primary) ? `Primary position ${primary}` : "",
    secondary.length ? `Also plays ${secondary.join(", ")}` : "",
  ].filter(Boolean).join(". ");
  const markers = positions
    .map(({ role, x, y }) => `<span class="idp-bio-pin ${role === primary ? "is-primary" : "is-secondary"}" data-role="${role}" style="left:${x}%;top:${y}%">${role}</span>`).join("");
  return `<div class="idp-bio-pitch" role="img" aria-label="${label || "No position mapped"}">
    ${pitchLines}
    ${markers || '<span class="idp-bio-pitch-empty">No position mapped</span>'}
  </div>`;
}

export function renderBioPitch(profile, squad, strongFoot = "", ratings = null, expanded = false) {
  const position = normalizeRole(profile.position);
  const primary = normalizeRole(profile.role) || (isPitchRole(position) ? position : "");
  const others = [...new Set((squad?.secondaryRoles || []).map(normalizeRole))]
    .filter((role) => role && role !== primary);
  const playerPositions = pitchPositions.filter(({ role }) =>
    role === primary || others.includes(role) || ratings?.[role]);
  const canExpand = ratings && playerPositions.length < pitchPositions.length;
  const fact = (label, value) => `<div><dt>${label}</dt><dd>${escapeHtml(value || "—")}</dd></div>`;
  return `<article class="idp-bio-facts" aria-label="Player details">
    <div class="idp-bio-pitch-layout">
      ${renderPitch(primary, others, ratings, canExpand && expanded ? pitchPositions : playerPositions)}
      <div>
        <dl class="idp-bio-role-key">
          ${fact("Primary", primary)}
          ${others.length ? fact("Also plays", others.join(", ")) : ""}
        </dl>
        ${canExpand ? `<button type="button" class="idp-position-toggle" data-idp-toggle-positions
          aria-controls="idp-profile-positions" aria-expanded="${expanded}">${expanded ? "Hide other positions" : "Show all positions"}</button>` : ""}
        ${ratings ? renderPositionSummary(ratings) : ""}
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
