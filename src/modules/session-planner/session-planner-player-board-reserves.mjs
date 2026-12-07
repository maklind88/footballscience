const RESERVE_ROW_GAP = 7;
const MIN_VERTICAL_GAP = 5.5;
const RESERVE_COLUMN_GAP = 6;
const COLUMN_OFFSETS = [0, -1, 1, -2, 2];

function isOpenPosition(position, occupied) {
  return occupied.every(point =>
    Math.abs(point.x - position.x) >= RESERVE_COLUMN_GAP - 0.01 ||
    Math.abs(point.y - position.y) >= MIN_VERTICAL_GAP - 0.01
  );
}

function findPositionBelow(slot, cell, occupied) {
  const bottom = cell.top + cell.height - 5;
  const preferred = { x: slot.x, y: slot.y + RESERVE_ROW_GAP };
  if (preferred.y <= bottom && isOpenPosition(preferred, occupied)) return preferred;
  const betweenLines = { x: slot.x, y: slot.y + MIN_VERTICAL_GAP };
  if (betweenLines.y <= bottom && isOpenPosition(betweenLines, occupied)) return betweenLines;
  for (let y = preferred.y; y <= bottom; y += RESERVE_ROW_GAP) {
    for (const offset of COLUMN_OFFSETS) {
      const x = slot.x + offset * RESERVE_COLUMN_GAP;
      if (x < cell.left + 4 || x > cell.left + cell.width - 4) continue;
      const position = { x, y };
      if (isOpenPosition(position, occupied)) return position;
    }
  }
  return null;
}

export function placePlayerBoardPositionReserves(items, starters, {
  teamCount, bestXi, snapshot, getFit, getPriority, getTeamCell, createExtraSlots,
}) {
  const teams = Array.from({ length: teamCount }, (_, teamIndex) => ({
    cell: getTeamCell(teamIndex, teamCount), size: 0, unplaced: [],
  }));
  const anchors = starters.map(({ slot }) => {
    teams[slot.teamIndex].size++;
    return { slot, reserveCount: 0 };
  });
  const entries = items.map(item => {
    const candidates = anchors.flatMap(anchor => {
      const fit = getFit(item.player, anchor.slot, snapshot);
      if (!fit) return [];
      const naturalFit = getFit(item.player, anchor.slot, null);
      return [{ anchor, tier: naturalFit?.tier ?? fit.tier, rank: fit.rank }];
    });
    const depth = bestXi ? Math.min(...candidates.map(candidate => candidate.rank ?? Infinity)) : Infinity;
    return { item, candidates, depth };
  }).sort((a, b) => a.depth - b.depth || getPriority(b.item) - getPriority(a.item));

  const occupied = starters.map(({ slot }) => slot);
  const assignments = [];
  const append = (item, teamIndex, position) => {
    occupied.push(position);
    assignments.push({ playerId: item.player.id, teamIndex, reserve: true, position });
  };
  for (const { item, candidates } of entries) {
    candidates.sort((a, b) => {
      const aTeam = a.anchor.slot.teamIndex;
      const bTeam = b.anchor.slot.teamIndex;
      return a.tier - b.tier ||
        (bestXi ? Number(a.rank === null) - Number(b.rank === null) || bTeam - aTeam : 0) ||
        a.anchor.reserveCount - b.anchor.reserveCount ||
        teams[aTeam].size - teams[bTeam].size;
    });
    const anchor = candidates[0]?.anchor;
    const teamIndex = anchor?.slot.teamIndex ?? (bestXi ? teamCount - 1 :
      teams.reduce((smallest, team, index) => team.size < teams[smallest].size ? index : smallest, 0));
    const team = teams[teamIndex];
    team.size++;
    if (anchor) {
      anchor.reserveCount++;
      const position = findPositionBelow(anchor.slot, team.cell, occupied);
      if (position) {
        append(item, teamIndex, position);
        continue;
      }
    }
    team.unplaced.push(item);
  }
  teams.forEach(({ cell, unplaced }, teamIndex) => {
    const extraSlots = createExtraSlots(unplaced.length, cell);
    const fallbackStart = { x: cell.left + cell.width / 2, y: cell.top + 4 };
    unplaced.forEach((item, index) => {
      const { x, y } = extraSlots[index];
      const preferred = { x, y };
      const position = isOpenPosition(preferred, occupied) ? preferred
        : findPositionBelow(fallbackStart, cell, occupied) ?? preferred;
      append(item, teamIndex, position);
    });
  });
  return assignments;
}
