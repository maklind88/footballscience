import { scoutingShadowSlots } from "../scouting/scouting-defaults.mjs";
import { createScoutingMyTeamPitchService } from "../scouting/scouting-my-team-pitch-service.mjs";

// Read-only consumer of Scouting My Team's ordered squad-player IDs.
export function readSessionPlannerMyTeamSnapshot(storage, key) {
  try {
    const value = JSON.parse(storage.getItem(key) || "null")?.myTeam;
    return value && typeof value === "object" ? value : null;
  } catch { return null; }
}

const aliases = {
  gk: "gk", goalkeeper: "gk", keeper: "gk", goalie: "gk", malvakt: "gk",
  centraldefender: "cb", leftback: "lb", rightback: "rb", centralmidfielder: "8", holdingmidfielder: "6", attackingmidfielder: "10",
  cb: "cb", centerback: "cb", centreback: "cb", lcb: "lcb", rcb: "rcb",
  lb: "lb", lwb: "lb", rb: "rb", rwb: "rb",
  dm: "6", dmf: "6", cdm: "6", "6": "6",
  cm: "8", cmf: "8", lcmf: "l8", rcmf: "r8", "8": "8",
  am: "10", amf: "10", cam: "10", "10": "10",
  lw: "lw", lwf: "lw", lm: "lw", rw: "rw", rwf: "rw", rm: "rw",
  st: "st", cf: "st", striker: "st", forward: "st",
};
function role(value) {
  return aliases[String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "")] || "";
}
function roles(value) {
  const direct = role(value);
  return direct ? [direct] : String(value || "").split(/[\s,;/|+-]+/).map(role).filter(Boolean);
}
function matches(candidate, target) {
  if (candidate === target) return true;
  return (candidate === "cb" && ["lcb", "rcb"].includes(target))
    || (target === "cb" && ["lcb", "rcb"].includes(candidate))
    || (candidate === "8" && ["l8", "r8"].includes(target))
    || (target === "8" && ["l8", "r8"].includes(candidate));
}

export function formationPositionKeys(formation, lineIndex, slotIndex) {
  const count = formation[lineIndex];
  const last = formation.length - 1;
  if (lineIndex === 0 && last > 0) {
    if (count === 4) return [["lb"], ["lcb"], ["rcb"], ["rb"]][slotIndex];
    if (count === 3) return [["lcb"], ["cb"], ["rcb"]][slotIndex];
    if (count === 5) return [["lb"], ["lcb"], ["cb"], ["rcb"], ["rb"]][slotIndex];
    return ["cb"];
  }
  if (lineIndex === last && last > 0) {
    if (count === 3) return [["lw"], ["st"], ["rw"]][slotIndex];
    return ["st"];
  }
  if (last >= 3 && lineIndex === 1) return ["6"];
  if (last >= 3 && lineIndex === last - 1) {
    if (count === 3) return [["lw"], ["10"], ["rw"]][slotIndex];
    return ["10", "8"];
  }
  if (count === 3) return [["l8"], ["6"], ["r8"]][slotIndex];
  if (count === 4) return [["lw"], ["6", "8"], ["6", "8"], ["rw"]][slotIndex];
  return ["6", "8", "10"];
}

export function getMyTeamFormation(snapshot) {
  const value = String(snapshot?.formation || "4-3-3");
  const formation = value.split("-").map(Number);
  if (!scoutingShadowSlots.some(slot => { const ids = snapshot?.slots?.[slot.id]; return Array.isArray(ids) ? ids.some(Boolean) : Boolean(ids); }) || !formation.every(n => Number.isInteger(n) && n > 0)
    || formation.reduce((sum, n) => sum + n, 0) !== 10) return null;
  return formation;
}

export function createMyTeamSlots(snapshot) {
  const pitch = createScoutingMyTeamPitchService({
    getMyTeamState: () => snapshot,
    normalizeFormation: value => value || "4-3-3",
  });
  return scoutingShadowSlots.map(slot => {
    const key = role(slot.id);
    const roleKey = key === "gk" ? "goalkeeper" : ["lb", "rb", "lcb", "rcb"].includes(key) ? "defender"
      : ["6", "l8", "r8"].includes(key) ? "midfielder" : "forward";
    const point = pitch.getSlotPitchPosition(slot, snapshot?.formation);
    return {
      myTeamSlotId: slot.id, positionKeys: [key], roleKey,
      roleOrder: ["goalkeeper", "defender", "midfielder", "forward"].indexOf(roleKey),
      side: point.x < 45 ? "left" : point.x > 55 ? "right" : "center",
      // Match the compact Session Player Board pitch scale, including custom My Team positions.
      x: 50 + (point.x - 50) * .4, y: point.y,
    };
  });
}

// Minimum-cost matching preserves specialists for slots a versatile player can also fill.
function minimumCostColumns(costs) {
  const rows = costs.length;
  if (!rows) return [];
  const columns = costs[0].length;
  const u = Array(rows + 1).fill(0), v = Array(columns + 1).fill(0);
  const p = Array(columns + 1).fill(0), way = Array(columns + 1).fill(0);
  for (let i = 1; i <= rows; i++) {
    p[0] = i;
    let j0 = 0;
    const min = Array(columns + 1).fill(Infinity), used = Array(columns + 1).fill(false);
    do {
      used[j0] = true;
      const i0 = p[j0];
      let delta = Infinity, j1 = 0;
      for (let j = 1; j <= columns; j++) if (!used[j]) {
        const current = costs[i0 - 1][j - 1] - u[i0] - v[j];
        if (current < min[j]) { min[j] = current; way[j] = j0; }
        if (min[j] < delta) { delta = min[j]; j1 = j; }
      }
      for (let j = 0; j <= columns; j++) {
        if (used[j]) { u[p[j]] += delta; v[j] -= delta; }
        else min[j] -= delta;
      }
      j0 = j1;
    } while (p[j0] !== 0);
    do { const j1 = way[j0]; p[j0] = p[j1]; j0 = j1; } while (j0);
  }
  const result = Array(rows).fill(-1);
  for (let j = 1; j <= columns; j++) if (p[j]) result[p[j] - 1] = j - 1;
  return result;
}

export function createPositionSelection({ getMyTeam = () => null, getPlayerRoleProfile = () => ({}) } = {}) {
  function getFit(player, slot, snapshot) {
    if (player?.playerBoardCustom) return null;
    const target = slot.positionKeys || ({ goalkeeper: ["gk"], defender: slot.side === "left" ? ["lb", "lcb"] : slot.side === "right" ? ["rb", "rcb"] : ["cb"], midfielder: ["6", "8", "10"], forward: slot.side === "left" ? ["lw"] : slot.side === "right" ? ["rw"] : ["st"] }[slot.roleKey] || []);
    const primary = roles(player.primaryRole || player.position || player.role);
    const secondary = [...(Array.isArray(player.secondaryRoles) ? player.secondaryRoles : []), player.position, player.role].flatMap(roles);
    const explicit = [...primary, ...secondary];
    const ranks = [];
    for (const [slotId, values] of Object.entries(snapshot?.slots || {})) {
      const slotRole = role(slotId);
      const ids = Array.isArray(values) ? values : [values];
      const rank = ids.findIndex(id => String(id) === String(player.id));
      if (rank >= 0 && (slot.myTeamSlotId ? slotId === slot.myTeamSlotId : target.some(key => matches(slotRole, key)))) ranks.push(rank);
    }
    const rank = ranks.length ? Math.min(...ranks) : null;
    const primaryFit = target.some(key => primary.some(candidate => matches(candidate, key)));
    const secondaryFit = target.some(key => secondary.some(candidate => matches(candidate, key)));
    // Goalkeepers never become outfield substitutes, even if a stale My Team slot suggests it.
    if (explicit.includes("gk") !== target.includes("gk") && (explicit.includes("gk") || target.includes("gk"))) {
      if (!(target.includes("gk") && rank !== null && !explicit.length)) return null;
    }
    if (rank !== null || primaryFit || secondaryFit) return { rank, tier: rank !== null || primaryFit ? 0 : secondaryFit ? 1 : 0 };
    // Broad profile groups remain usable only when no specific position is recorded.
    const profile = getPlayerRoleProfile(player);
    const broadRoles = new Set(["defender", "defenders", "def", "midfielder", "midfielders", "midfield", "mid", "forwards", "fwd"]);
    const knownGroup = [player.primaryRole, player.position, player.role, player.roleGroup]
      .some(value => broadRoles.has(String(value || "").trim().toLowerCase()));
    if (!explicit.length && knownGroup && profile.roleKey === slot.roleKey && slot.roleKey !== "goalkeeper") return { rank: null, tier: 2 };
    return null;
  }
  function assign(items, slots, { bestXi = false, score = () => 0, snapshot = getMyTeam() } = {}) {
    const fits = slots.map(slot => items.map(item => getFit(item.player, slot, snapshot)));
    const costs = slots.map((slot, i) => [
      ...items.map((item, j) => {
        const fit = fits[i][j];
        if (!fit) return 1e9;
        const rankCost = bestXi ? (fit.rank === null ? 100000 : Math.min(fit.rank, 99) * 500) : 0;
        return rankCost + fit.tier * 10000 + Math.max(-40, Math.min(40, score(item, slot))) + j * .0001;
      }),
      ...slots.map(() => 1e7),
    ]);
    return minimumCostColumns(costs).flatMap((column, i) => column < items.length && fits[i][column]
      ? [{ item: items[column], slot: slots[i] }] : []);
  }
  return { assign, getFit };
}

// Improve team balance/relations only by swapping players who fit both positions.
export function refinePositionTeams(matches, { mode, getFit, snapshot, priority, relation }) {
  if (!["balanced", "relations"].includes(mode)) return matches;
  const objective = () => {
    const totals = new Map();
    for (const match of matches) totals.set(match.slot.teamIndex, (totals.get(match.slot.teamIndex) || 0) + priority(match.item));
    if (mode === "balanced") return [...totals.values()].reduce((sum, value) => sum + value * value, 0);
    let value = 0;
    for (let i = 0; i < matches.length; i++) for (let j = i + 1; j < matches.length; j++) {
      if (matches[i].slot.teamIndex === matches[j].slot.teamIndex) value -= relation(matches[i].item, matches[j].item);
    }
    return value;
  };
  for (let pass = 0; pass < 4; pass++) {
    let improved = false, current = objective();
    for (let i = 0; i < matches.length; i++) for (let j = i + 1; j < matches.length; j++) {
      const a = matches[i], b = matches[j];
      if (a.slot.teamIndex === b.slot.teamIndex) continue;
      const aFit = getFit(a.item.player, b.slot, snapshot), bFit = getFit(b.item.player, a.slot, snapshot);
      if (!aFit || !bFit || aFit.tier > getFit(a.item.player, a.slot, snapshot).tier || bFit.tier > getFit(b.item.player, b.slot, snapshot).tier) continue;
      [a.item, b.item] = [b.item, a.item];
      const next = objective();
      if (next < current - .0001) { current = next; improved = true; }
      else [a.item, b.item] = [b.item, a.item];
    }
    if (!improved) break;
  }
  return matches;
}
