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

function findOpenTeamPosition(cell, occupied) {
  const centerX = cell.left + cell.width / 2;
  for (let y = cell.top + 11; y <= cell.top + cell.height - 5; y += RESERVE_ROW_GAP) {
    for (const offset of COLUMN_OFFSETS) {
      const x = centerX + offset * RESERVE_COLUMN_GAP;
      if (x < cell.left + 4 || x > cell.left + cell.width - 4) continue;
      const position = { x, y };
      if (isOpenPosition(position, occupied)) return position;
    }
  }
  return null;
}

function placeReserveStack(starter, reserveCount, cell, occupied, keepStarterPosition) {
  const { x, y } = starter;
  let top = cell.top + 5;
  let bottom = cell.top + cell.height - (keepStarterPosition ? 8 : 5);
  for (const gap of [RESERVE_ROW_GAP, MIN_VERTICAL_GAP]) {
    if (y + reserveCount * gap > bottom) continue;
    const stack = Array.from({ length: reserveCount }, (_, index) => ({ x, y: y + (index + 1) * gap }));
    if (stack.every(position => isOpenPosition(position, occupied))) return stack;
  }
  for (const point of occupied) {
    if (point === starter || Math.abs(point.x - x) >= RESERVE_COLUMN_GAP - 0.01) continue;
    if (point.y < y) top = Math.max(top, point.y + MIN_VERTICAL_GAP);
    else bottom = Math.min(bottom, point.y - MIN_VERTICAL_GAP);
  }
  const capacity = Math.floor((bottom - (keepStarterPosition ? y : top) + 0.01) / MIN_VERTICAL_GAP);
  const count = Math.min(reserveCount, capacity);
  if (count <= 0) return [];
  // Make room for a compact stack when the next formation line or the pitch edge is close.
  if (!keepStarterPosition) {
    starter.y = Math.max(top, Math.min(y, bottom - count * MIN_VERTICAL_GAP));
  }
  return Array.from({ length: count }, (_, index) => ({ x, y: starter.y + (index + 1) * MIN_VERTICAL_GAP }));
}

function findColumnPositionBelow({ x, y }, cell, occupied) {
  for (let nextY = y + MIN_VERTICAL_GAP; nextY <= cell.top + cell.height - 5; nextY += MIN_VERTICAL_GAP) {
    const position = { x, y: nextY };
    if (isOpenPosition(position, occupied)) return position;
  }
  return null;
}

export function placePlayerBoardPositionReserves(items, starters, {
  teamCount, bestXi, keepStarterPositions, snapshot, getFit, getPriority, getTeamCell, createExtraSlots,
}) {
  const teams = Array.from({ length: teamCount }, (_, teamIndex) => ({
    cell: getTeamCell(teamIndex, teamCount), size: 0, unplaced: [],
  }));
  const anchors = starters.map(({ slot, position }) => {
    teams[slot.teamIndex].size++;
    return { slot, position, reserves: [] };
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

  const occupied = starters.map(({ position }) => position);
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
        a.anchor.reserves.length - b.anchor.reserves.length ||
        teams[aTeam].size - teams[bTeam].size;
    });
    const anchor = candidates[0]?.anchor;
    const teamIndex = anchor?.slot.teamIndex ?? (bestXi ? teamCount - 1 :
      teams.reduce((smallest, team, index) => team.size < teams[smallest].size ? index : smallest, 0));
    const team = teams[teamIndex];
    team.size++;
    (anchor?.reserves ?? team.unplaced).push(item);
  }
  for (const { slot, position, reserves } of anchors) {
    if (!reserves.length) continue;
    const { teamIndex } = slot;
    const team = teams[teamIndex];
    const stack = placeReserveStack(position, reserves.length, team.cell, occupied, keepStarterPositions);
    let previous = position;
    reserves.forEach((item, index) => {
      const next = stack[index] ?? (!keepStarterPositions && findColumnPositionBelow(previous, team.cell, occupied));
      if (next) {
        append(item, teamIndex, next);
        previous = next;
      } else {
        team.unplaced.push(item);
      }
    });
  }

  teams.forEach(({ cell, unplaced }, teamIndex) => {
    const extraSlots = createExtraSlots(unplaced.length, cell);
    unplaced.forEach((item, index) => {
      const { x, y } = extraSlots[index];
      const preferred = { x, y };
      const position = isOpenPosition(preferred, occupied) ? preferred
        : findOpenTeamPosition(cell, occupied) ?? preferred;
      append(item, teamIndex, position);
    });
  });
  return assignments;
}
