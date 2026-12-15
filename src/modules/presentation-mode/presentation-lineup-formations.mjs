import { presentationLineupFormationOptions } from './presentation-lineup-contract.mjs';

// Default: ten outfield players, one 6 behind two 8s, plus a goalkeeper.
export const lineupBoardSlots = Object.freeze([
  { id: 'gk', label: 'GK', x: 50, y: 88 },
  { id: 'lb', label: 'LB', x: 15, y: 68 },
  { id: 'lcb', label: 'LCB', x: 38, y: 68 },
  { id: 'rcb', label: 'RCB', x: 62, y: 68 },
  { id: 'rb', label: 'RB', x: 85, y: 68 },
  { id: 'dm', label: '6', x: 50, y: 49 },
  { id: 'lcm', label: '8', x: 29, y: 34 },
  { id: 'rcm', label: '8', x: 71, y: 34 },
  { id: 'lw', label: 'LW', x: 17, y: 13 },
  { id: 'st', label: '9', x: 50, y: 11 },
  { id: 'rw', label: 'RW', x: 83, y: 13 },
]);

// Stagger the central midfield three so the five players never share one row of tags.
function boardSlots(option) {
  if (option.id === '4-3-3') return lineupBoardSlots;
  if (option.id !== '3-5-2') return option.slots;
  const positions = {
    lcb: [22, 69], cb: [50, 69], rcb: [78, 69], lwb: [12, 48], rwb: [88, 48],
    lcm: [32, 32], cm: [50, 49], rcm: [68, 32], lst: [31, 12], rst: [69, 12],
  };
  return option.slots.map(slot => {
    const point = positions[slot.id];
    return point ? { ...slot, x: point[0], y: point[1] } : slot;
  });
}

export const lineupBoardFormations = Object.freeze(presentationLineupFormationOptions.map(option => ({
  ...option, slots: boardSlots(option),
})));
export function getLineupBoardFormation(id = '4-3-3') {
  return lineupBoardFormations.find(option => option.id === id) || lineupBoardFormations[0];
}
// Keep matching roles first, then place remaining players into the nearest free
// positions. All formations have ten outfield slots; GK is never reassigned.
export function remapLineupBoard(assignments, fromId, toId) {
  const from = getLineupBoardFormation(fromId), to = getLineupBoardFormation(toId);
  const next = {}, used = new Set();
  for (const slot of to.slots) {
    const player = assignments?.[slot.id];
    if (player && !used.has(player)) { next[slot.id] = player; used.add(player); }
  }
  for (const source of from.slots) {
    const player = assignments?.[source.id];
    if (!player || used.has(player)) continue;
    const target = to.slots.filter(slot => slot.id !== 'gk' && !next[slot.id])
      .sort((a, b) => (a.x-source.x)**2 + (a.y-source.y)**2 - (b.x-source.x)**2 - (b.y-source.y)**2)[0];
    if (target) { next[target.id] = player; used.add(player); }
  }
  return Object.fromEntries(to.slots.filter(slot => next[slot.id]).map(slot => [slot.id, next[slot.id]]));
}
