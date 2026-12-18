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
  GK: [50, 88],
  LB: [16, 70], CB: [50, 74], RB: [84, 70],
  LWB: [15, 49], RWB: [85, 49],
  6: [50, 60], 8: [50, 47], 10: [50, 34],
  LW: [17, 22], ST: [50, 14], RW: [83, 22],
};

function normalizeRole(value) {
  const role = String(value ?? "").trim();
  const code = role.toUpperCase();
  if (code === "GOALKEEPER") return "GK";
  return Object.hasOwn(anchors, code) ? code : role;
}

const goalEnd = `<path d="M67 15v56h166V15M112 15v19h76V15M123 71a31 31 0 0 0 54 0M13 22a7 7 0 0 0 7-7m260 0a7 7 0 0 0 7 7"/>
  <circle cx="150" cy="55" r="1.7" fill="currentColor" stroke="none"/>
  <rect x="133" y="6" width="34" height="9" rx="1"/>
  <path d="M133 10.5h34m-28-4v8m7-8v8m8-8v8m7-8v8" opacity=".65" stroke-width=".65"/>`;

const pitchLines = `<svg viewBox="0 0 300 372" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.45">
  <path d="M13 15h274v342H13zM13 186h274"/>
  ${goalEnd}<g transform="rotate(180 150 186)">${goalEnd}</g>
  <circle cx="150" cy="186" r="32"/><circle cx="150" cy="186" r="1.8" fill="currentColor"/>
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
    <header><h3>On the pitch</h3>${profile.position ? `<span>${escapeHtml(profile.position)}</span>` : ""}</header>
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
