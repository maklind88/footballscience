import { findSquadPlayer } from "./idp-adapter.mjs";
import { pitchPositions } from "./idp-position-ratings.mjs";

// Squad and Game Model use different labels for the striker and midfielders.
// Wing-backs use the same-side full-back catalogue until they have their own.
function exerciseRole(value) {
  const code = String(value ?? "").trim().toUpperCase().replace(/^CMF[- –]+/, "");
  if (code === "9") return "ST";
  if (code === "CMF") return code;
  return pitchPositions.find(({ role, name }) => code === role || code === name.toUpperCase())?.role;
}

function modelPosition(role) {
  if (role === "ST") return "9";
  if (["6", "8", "10"].includes(role)) return "CMF-" + role;
  if (role === "LWB" || role === "RWB") return role[0] + "B";
  return role;
}

export function exercisePositions(profile, squad = {}) {
  const player = findSquadPlayer(squad, profile.playerId);
  const active = player && !player.archivedAt && !player.deletedAt ? player : null;
  const primary = exerciseRole(active?.primaryRole || active?.primary_role)
    || exerciseRole(profile.role) || exerciseRole(profile.position) || exerciseRole(active?.position);
  // A rating, a shirt number or an old focus is not a position assignment.
  const secondary = active?.secondaryRoles ?? active?.secondary_roles;
  const roles = [...new Set([primary, ...(Array.isArray(secondary) ? secondary.map(exerciseRole) : [])].filter(Boolean))];
  return {
    label: roles.map(role => role === "ST" ? "ST (9)" : role).join(" · "),
    positions: [...new Set(roles.map(modelPosition))],
  };
}
