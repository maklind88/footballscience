import { playerProfileRoleOptions } from "./player-profile-options.mjs";

export function createPlayerProfileOrdering({ comparePlayers, normalizePlayerProfileRole }) {
  function getPlayerProfileSquadSortGroup(player = {}) {
    const role = normalizePlayerProfileRole(player.primaryRole, "");
    if (role === "GK") return 0;
    if (["LB", "RB", "LWB", "RWB"].includes(role)) return 1;
    if (role === "CB") return 2;
    if (["6", "8", "10"].includes(role)) return 3;
    if (["LW", "RW"].includes(role)) return 4;
    if (role === "ST") return 5;

    const position = String(player.position || "").trim().toLowerCase();
    if (position.includes("goal")) return 0;
    if (position.includes("fullback") || position.includes("full back") || position.includes("wingback") || position.includes("wing back")) return 1;
    if (position.includes("centre back") || position.includes("center back") || position.includes("central defender")) return 2;
    if (position.includes("def") || position.includes("back")) return 2;
    if (position.includes("wing") || position.includes("wide")) return 4;
    if (position.includes("mid")) return 3;
    if (position.includes("for") || position.includes("strik")) return 5;
    return 9;
  }

  function getPlayerProfileRoleSortIndex(player = {}) {
    const role = normalizePlayerProfileRole(player.primaryRole, "");
    const sortOrder = {
      GK: 0,
      LB: 10,
      RB: 11,
      LWB: 12,
      RWB: 13,
      CB: 20,
      6: 30,
      8: 31,
      10: 32,
      LW: 40,
      RW: 41,
      ST: 50,
    };
    return sortOrder[role] ?? playerProfileRoleOptions.length * 10;
  }

  function comparePlayerProfiles(first, second) {
    const groupComparison = getPlayerProfileSquadSortGroup(first) - getPlayerProfileSquadSortGroup(second);
    if (groupComparison !== 0) {
      return groupComparison;
    }
    const roleComparison = getPlayerProfileRoleSortIndex(first) - getPlayerProfileRoleSortIndex(second);
    if (roleComparison !== 0) {
      return roleComparison;
    }
    const firstName = String(first?.name || "").trim();
    const secondName = String(second?.name || "").trim();
    const nameComparison = firstName.localeCompare(secondName);
    if (nameComparison !== 0) {
      return nameComparison;
    }
    const firstId = String(first?.id || "").trim();
    const secondId = String(second?.id || "").trim();
    if (firstId !== secondId) {
      return firstId.localeCompare(secondId);
    }
    return comparePlayers(first, second);
  }

  return { getPlayerProfileSquadSortGroup, getPlayerProfileRoleSortIndex, comparePlayerProfiles };
}
