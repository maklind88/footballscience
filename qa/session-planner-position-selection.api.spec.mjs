import { expect, test } from '@playwright/test';
import { createSessionPlannerPlayerBoardFormationHelpers } from '../src/modules/session-planner/session-planner-player-board-formation-helpers.mjs';
import { createSessionPlannerPlayerBoardProfileHelpers } from '../src/modules/session-planner/session-planner-player-board-profile-helpers.mjs';
import { createPositionSelection, readSessionPlannerMyTeamSnapshot, createMyTeamSlots, formationPositionKeys } from '../src/modules/session-planner/session-planner-position-selection.mjs';
const profile = createSessionPlannerPlayerBoardProfileHelpers();
const item = (id, primaryRole, priority = 50, secondaryRoles = []) => ({ player: { id, name: id, primaryRole, priority, secondaryRoles } });
const depth = { gk: ['gk1','gk2'], lb: ['lb1','lb2'], lcb: ['lcb1','lcb2'], rcb: ['rcb1','rcb2'], rb: ['rb1','rb2'], dmf: ['dm1','dm2'], lcmf: ['lm1','lm2'], rcmf: ['rm1','rm2'], lw: ['lw1','lw2'], cf: ['st1','st2'], rw: ['rw1','rw2'] };
const roles = ['GK','LB','LCB','RCB','RB','6','8','8','LW','ST','RW'];
const squad = () => Object.values(depth).flatMap((ids, i) => ids.map((id, rank) => item(id, roles[i], rank ? 9999 : 1)));
const myTeam = () => ({ formation: '4-3-3', slots: structuredClone(depth) });
function helpers(getMyTeam = () => null) {
  return createSessionPlannerPlayerBoardFormationHelpers({
    getMyTeam, getPlayerRoleProfile: profile.getPlayerRoleProfile,
    getItemPriorityScore: x => x.player.priority, getPriorityScore: x => x.player.priority,
    maxTeamCount: 4, autoModeOptions: ['balanced','best-xi','relations','rotation'].map(key => ({ key })),
  });
}

test('Best XI follows each ordered My Team position over generic ratings and uses next available', () => {
  const snapshot = myTeam();
  const before = JSON.stringify(snapshot);
  const h = helpers(() => snapshot);
  const result = h.assignAutoFormationTeams(squad().filter(x => x.player.id !== 'rb1'), 2, 'best-xi', {}, [4,3,3]);
  const starting = result.filter(x => x.teamIndex === 0 && !x.reserve).map(x => x.playerId);
  expect(starting.sort()).toEqual(Object.values(depth).map(ids => ids[0] === 'rb1' ? 'rb2' : ids[0]).sort());
  expect(new Set(result.map(x => x.playerId)).size).toBe(result.length);
  expect(JSON.stringify(snapshot)).toBe(before);
  snapshot.slots.cf.reverse();
  expect(h.assignAutoFormationTeams(squad(), 1, 'best-xi', {}, [4,3,3]).find(x => x.playerId === 'st2')).toBeTruthy();
});

test('Best XI preserves the shared My Team formation and custom position contract', () => {
  const snapshot = { ...myTeam(), formation: '4-2-3-1', positions: { '4-2-3-1': { rb: { x: 90, y: 60 } } } };
  expect(helpers(() => snapshot).getMyTeamFormation()).toEqual([4,2,3,1]);
  expect(createMyTeamSlots(snapshot).find(slot => slot.myTeamSlotId === 'rb')).toMatchObject({ x: 66, y: 60 });
  expect(helpers().getMyTeamFormation()).toBeNull();
});

test('all modes keep scarce goalkeepers out of outfield slots and report missing positions', () => {
  const players = squad().filter(x => !['gk2','rb1','rb2'].includes(x.player.id));
  for (const mode of ['balanced','best-xi','relations','rotation']) {
    const h = helpers(myTeam);
    const result = h.assignAutoFormationTeams(players, 2, mode, {}, [4,3,3]);
    expect(result.filter(x => x.playerId === 'gk1')).toHaveLength(1);
    expect(result.find(x => x.playerId === 'gk1').position.y).toBeGreaterThan(70);
    expect(result.unfilledSlots.filter(x => x.label === 'RB')).toHaveLength(2);
    expect(result.unfilledSlots.filter(x => x.label === 'GK')).toHaveLength(1);
    expect(result.filter(x => !x.reserve)).toHaveLength(19);
  }
});

test('matching preserves specialists and uses a secondary position when necessary', () => {
  const select = createPositionSelection({ getPlayerRoleProfile: profile.getPlayerRoleProfile });
  const lb = { roleKey: 'defender', positionKeys: ['lb'] }, cb = { roleKey: 'defender', positionKeys: ['cb'] };
  const versatile = item('versatile', 'CB', 100, ['LB']);
  const specialist = item('specialist', 'CB', 1);
  const matches = select.assign([versatile, specialist], [cb, lb]);
  expect(matches.find(x => x.slot === lb).item.player.id).toBe('versatile');
  expect(matches.find(x => x.slot === cb).item.player.id).toBe('specialist');
  expect(select.assign([item('striker','ST')], [lb])).toEqual([]);
  expect(select.assign([item('keeper','GK')], [cb])).toEqual([]);
  expect(select.assign([item('unknown','')], [{ roleKey: 'midfielder', positionKeys: ['8'] }])).toEqual([]);
});

test('Balanced reduces strength imbalance without changing positions', () => {
  const result = helpers().assignAutoFormationTeams(squad(), 2, 'balanced', {}, [4,3,3]);
  const players = new Map(squad().map(x => [x.player.id,x.player]));
  const totals = [0,0];
  for (const x of result.filter(x => !x.reserve)) totals[x.teamIndex] += players.get(x.playerId).priority;
  expect(Math.abs(totals[0] - totals[1])).toBeLessThanOrEqual(9998);
  expect(result.unfilledSlots).toEqual([]);
});

test('Best XI places third-choice players below their position on the second team', () => {
  const snapshot = myTeam();
  snapshot.slots.cf.push('st3', 'st4', 'st5');
  snapshot.slots.gk.push('gk3');
  const h = helpers(() => snapshot);
  const starters = h.assignAutoFormationTeams(squad(), 2, 'best-xi', {}, [4,3,3]);
  const result = h.assignAutoFormationTeams(
    [...squad(), item('st4', 'ST', 9999), item('gk3', 'GK'), item('st3', 'ST', 10), item('st5', 'ST', 100)], 2, 'best-xi', {}, [4,3,3],
  );
  const byId = new Map(result.map(assignment => [assignment.playerId, assignment]));
  expect(result.filter(assignment => !assignment.reserve)).toEqual([...starters]);
  expect(result.reserveCount).toBe(4);
  for (const [reserveId, starterId] of [['st3', 'st2'], ['gk3', 'gk2']]) {
    expect(byId.get(reserveId)).toMatchObject({ reserve: true, teamIndex: 1, position: { x: byId.get(starterId).position.x } });
    expect(byId.get(reserveId).position.y - byId.get(starterId).position.y).toBeCloseTo(7);
  }
  for (const [reserveId, previousId] of [['st4', 'st3'], ['st5', 'st4']]) {
    expect(byId.get(reserveId)).toMatchObject({ reserve: true, teamIndex: 1, position: { x: byId.get('st2').position.x } });
    expect(byId.get(reserveId).position.y - byId.get(previousId).position.y).toBeCloseTo(7);
  }
});

test('Best XI keeps both 4-3-3 goalkeeper starters level with room for two stacked reserves', () => {
  const snapshot = myTeam();
  snapshot.positions = { '4-3-3': { gk: { x: 50, y: 100 } } };
  snapshot.slots.gk.push('gk3', 'gk4');
  const h = helpers(() => snapshot);
  const result = h.assignAutoFormationTeams(
    [...squad(), item('gk3', 'GK', 1), item('gk4', 'GK', 9999)], 2, 'best-xi', {}, [4,3,3],
  );
  const byId = new Map(result.map(assignment => [assignment.playerId, assignment]));
  const starter = byId.get('gk2');
  expect(starter.teamIndex).toBe(1);
  expect(starter.reserve).toBeUndefined();
  expect(starter.position.y).toBe(byId.get('gk1').position.y);
  for (const [reserveId, previousId] of [['gk3', 'gk2'], ['gk4', 'gk3']]) {
    const reserve = byId.get(reserveId);
    expect(reserve).toMatchObject({ reserve: true, teamIndex: 1, position: { x: starter.position.x } });
    expect(reserve.position.y).toBeLessThanOrEqual(92);
    expect(reserve.position.y - byId.get(previousId).position.y).toBeCloseTo(7);
  }
});

test('Balanced places each spare below a player in the same position', () => {
  const players = [...squad(), item('extra-st', 'ST', -9999), item('extra-lb', 'LB', -9999)];
  const result = helpers().assignAutoFormationTeams(players, 2, 'balanced', {}, [4,3,3]);
  expect(result.reserveCount).toBe(2);
  for (const [reserveId, starterIds] of [['extra-st', ['st1', 'st2']], ['extra-lb', ['lb1', 'lb2']]]) {
    const reserve = result.find(assignment => assignment.playerId === reserveId);
    expect(reserve.reserve).toBe(true);
    const starter = result.find(assignment => assignment.teamIndex === reserve.teamIndex && starterIds.includes(assignment.playerId));
    expect(reserve.position.x).toBeCloseTo(starter.position.x);
    expect(reserve.position.y - starter.position.y).toBeCloseTo(7);
  }
});

test('Balanced fits multiple reserves in a crowded striker column in order', () => {
  const extras = ['st3', 'st4', 'st5'].map((id, index) => item(id, 'ST', -9999 - index));
  const result = helpers().assignAutoFormationTeams([...squad(), ...extras], 2, 'balanced', {}, [4,3,3]);
  const byTeam = [0, 1].map(teamIndex => result.filter(assignment =>
    assignment.teamIndex === teamIndex && ['st1', 'st2', 'st3', 'st4', 'st5'].includes(assignment.playerId)
  ));
  expect(byTeam.map(team => team.length).sort()).toEqual([2, 3]);
  for (const [starter, ...reserves] of byTeam) {
    expect(starter.reserve).toBeUndefined();
    for (const [index, reserve] of reserves.entries()) {
      expect(reserve).toMatchObject({ reserve: true, position: { x: starter.position.x } });
      expect(reserve.position.y - (reserves[index - 1] ?? starter).position.y).toBeCloseTo(7);
    }
  }
});

test('Auto Select uses the same 4-3-3 rows and widths for both teams', () => {
  const snapshot = myTeam();
  snapshot.positions = { '4-3-3': { rb: { x: 95, y: 90 }, cf: { x: 73, y: 24 } } };
  for (const mode of ['best-xi', 'balanced', 'relations', 'rotation']) {
    const assignments = helpers(() => snapshot).assignAutoFormationTeams(squad(), 2, mode, {}, [4,3,3]);
    const getRows = teamIndex => {
      const rows = Map.groupBy(assignments.filter(assignment => assignment.teamIndex === teamIndex), assignment => assignment.position.y);
      return [...rows].sort(([a], [b]) => a - b).map(([y, players]) => ({
        y, columns: players.map(({ position }) => position.x - teamIndex * 50).sort((a, b) => a - b),
      }));
    };
    const leftRows = getRows(0);
    expect(leftRows.map(row => row.columns.length)).toEqual([3, 3, 4, 1]);
    expect(getRows(1)).toEqual(leftRows);
    for (const { columns } of leftRows) {
      expect(columns[0] + columns.at(-1)).toBe(50);
      const gaps = columns.slice(1).map((x, index) => x - columns[index]);
      expect(new Set(gaps).size).toBeLessThanOrEqual(1);
      expect(gaps.every(gap => gap >= 10)).toBe(true);
    }
    if (mode === 'best-xi') {
      expect(assignments.find(assignment => assignment.playerId === 'rb1').teamIndex).toBe(0);
    }
  }
});

test('Best XI with one team keeps extra players below the matching starter', () => {
  const result = helpers(myTeam).assignAutoFormationTeams(squad(), 1, 'best-xi', {}, [4,3,3]);
  const starter = result.find(assignment => assignment.playerId === 'st1');
  const reserve = result.find(assignment => assignment.playerId === 'st2');
  expect(starter.reserve).toBeUndefined();
  expect(reserve).toMatchObject({ teamIndex: 0, reserve: true, position: { x: starter.position.x } });
  expect(reserve.position.y - starter.position.y).toBeCloseTo(7);
});

test('My Team snapshot reader fails closed on missing or malformed cache and never writes', () => {
  let writes = 0;
  const storage = { getItem: () => '{bad', setItem: () => writes++ };
  expect(readSessionPlannerMyTeamSnapshot(storage, 'key')).toBeNull();
  storage.getItem = () => JSON.stringify({ myTeam: myTeam() });
  expect(readSessionPlannerMyTeamSnapshot(storage, 'key').slots.rb).toEqual(['rb1','rb2']);
  expect(writes).toBe(0);
});


test('Rotation chooses lower-priority alternatives within each compatible position', () => {
  const result = helpers().assignAutoFormationTeams(squad(), 2, 'rotation', {}, [4,3,3]);
  const first = result.filter(x => x.teamIndex === 0 && !x.reserve).map(x => x.playerId);
  expect(first).toHaveLength(11);
  expect(first.every(id => id.endsWith('1'))).toBe(true);
});

test('Keep relations improves compatible partnerships without swapping positions', () => {
  const players = [item('cb1','CB'),item('cb2','CB'),item('st1','ST'),item('st2','ST')];
  players[0].player.relationships = { st2: 1000 };
  players[1].player.relationships = { st1: 1000 };
  const result = helpers().assignAutoFormationTeams(players, 2, 'relations', {}, [1,1]);
  const byId = new Map(result.map(x => [x.playerId, x]));
  expect(byId.get('cb1').teamIndex).toBe(byId.get('st2').teamIndex);
  expect(byId.get('cb2').teamIndex).toBe(byId.get('st1').teamIndex);
  expect(result.unfilledSlots).toEqual([]);
  expect(byId.get('cb1').position.y).toBeGreaterThan(byId.get('st2').position.y);
});

test('Best XI resolves a Medical board token to its squad ID before ranking candidates', () => {
  const snapshot = myTeam();
  const players = squad().map(({ player }) => ({
    player: { ...player, id: `medical-${player.id}`, profileId: player.id },
  }));
  const firstTeam = helpers(() => snapshot).assignAutoFormationTeams(players, 1, 'best-xi', {}, [4,3,3]);
  expect(firstTeam.filter(player => !player.reserve).map(player => player.playerId).sort()).toEqual(Object.values(depth).map(([id]) => `medical-${id}`).sort());
});

test('Balanced spreads a short squad across teams without moving anyone out of position', () => {
  const result = helpers().assignAutoFormationTeams([item('cb','CB'), item('st','ST')], 2, 'balanced', {}, [1,1]);
  expect(new Set(result.map(assignment => assignment.teamIndex))).toEqual(new Set([0, 1]));
  expect(result.find(assignment => assignment.playerId === 'cb').position.y).toBeGreaterThan(result.find(assignment => assignment.playerId === 'st').position.y);
  expect(result.unfilledSlots).toHaveLength(2);
});

test('common formations have compatible slots for wingbacks and central midfielders', () => {
  const h = helpers();
  expect(formationPositionKeys([3,4,3], 1, 0)).toContain('lwb');
  expect(formationPositionKeys([3,5,2], 1, 4)).toContain('rwb');
  expect(formationPositionKeys([4,2,3,1], 1, 1)).toContain('8');
  expect(formationPositionKeys([3,3,1], 1, 1)).toContain('8');
  const result = h.assignAutoFormationTeams([item('cb','CB')], 1, 'balanced', {}, [4,3,3]);
  expect(result.unfilledSlots).toContainEqual({ teamIndex: 0, label: 'GK' });
});

test('manual Place can arrange the players the coach expressly selected', () => {
  const h = helpers();
  const slots = h.createFormationSlots([1,1]);
  expect(h.assignFormationSlots([item('one','ST'), item('two','ST')], slots)).toHaveLength(2);
});
