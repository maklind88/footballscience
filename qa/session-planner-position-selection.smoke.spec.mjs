import { expect, test } from '@playwright/test';
const date = '2026-11-28';
const key = 'football-session-planner-v3';
const readBlock = page => page.evaluate(({key,date}) => JSON.parse(localStorage.getItem(key)).sessions[date].blocks[0], {key,date});

test('Best XI reads My Team without visiting Scouting, skips out players, saves and supports Undo', async ({page}) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.clock.setFixedTime(new Date('2026-11-28T17:00:00Z'));
  await page.addInitScript(({key,date}) => {
    if (localStorage.getItem(key)) return;
    const positions = {gk:'GK',lb:'LB',lcb:'CB',rcb:'CB',rb:'RB',dmf:'6',lcmf:'8',rcmf:'8',lw:'LW',cf:'ST',rw:'RW'};
    const players = Object.entries(positions).flatMap(([slot,role],i) => (slot === 'cf' ? [0,1,2,3] : [0,1]).map(rank => ({
      id:`${slot}-${rank}`, name:`${slot.toUpperCase()} Player ${rank}`, primaryRole:role, position:role,
      rosterType:'squad', countsInSquad:true, status:'available', rosterOrder:i*2+rank+1,
    })));
    const slots = Object.fromEntries(Object.keys(positions).map(slot => [slot,[`${slot}-0`,`${slot}-1`]]));
    slots.cf.push('cf-2', 'cf-3');
    const coachId = 'player-board-person-qa-coach';
    const block = {id:'positions',label:'Block 1',title:'Position selection',minutes:15,diagram:'empty',tacticalElements:[],
      playerBoardPositions:{[coachId]:{x:12,y:32}},playerBoardColors:{[coachId]:'#22c55e'},
      playerBoardCustomPeople:[{ id:coachId, name:'Test coach', kind:'staff', role:'Coach' }]};
    localStorage.setItem(key,JSON.stringify({selectedDate:date,sessions:{[date]:{id:'s',date,title:'Training',selectedBlockId:block.id,blocks:[block]}}}));
    localStorage.setItem('football-player-profiles-v1',JSON.stringify({schemaVersion:3,rosterVersion:'position-qa',players,removedPlayerIds:[]}));
    localStorage.setItem('football-medical-team-v1',JSON.stringify({rosterVersion:'position-qa',selectedDate:date,players,injuryPlans:[],records:players.map(player => ({id:`medical-${player.id}`,playerId:player.id,date,status:player.id==='rb-0'?'unavailable':'available',participation:player.id==='rb-0'?0:100,createdAt:`${date}T08:00:00Z`}))}));
    localStorage.setItem('football-scouting-v1',JSON.stringify({myTeam:{formation:'4-3-3',slots}}));
  },{key,date});
  await page.goto('/?workspace=session-planner');
  await page.waitForFunction(() => window.__footballScienceAppReady && document.body.dataset.appReady === 'true');
  await page.locator('[data-session-open-player-board]').click();
  const sourceBefore = await page.evaluate(() => localStorage.getItem('football-scouting-v1'));
  const before = await readBlock(page);
  await page.getByRole('combobox',{name:'Auto select mode'}).selectOption('best-xi');
  await page.getByRole('button',{name:'Auto Select',exact:true}).click();
  await expect.poll(async () => (await readBlock(page)).playerBoardColors['gk-0']).toBeTruthy();
  const after = await readBlock(page);
  const firstColor = after.playerBoardColors['gk-0'];
  const coachId = 'player-board-person-qa-coach';
  expect(after.playerBoardColors[coachId]).toBe(before.playerBoardColors[coachId]);
  expect(after.playerBoardPositions[coachId]).toEqual(before.playerBoardPositions[coachId]);
  expect(firstColor).toBeTruthy();
  expect(after.playerBoardColors['rb-1']).toBe(firstColor);
  expect(after.playerBoardColors['rb-0']).toBeUndefined();
  const starters = Object.entries(after.playerBoardColors).filter(([,color]) => color===firstColor).map(([id])=>id);
  expect(starters).toHaveLength(11);
  expect(starters.filter(id=>id.endsWith('-1'))).toEqual(['rb-1']);
  expect(after.playerBoardColors['cf-2']).toBe(after.playerBoardColors['cf-1']);
  expect(after.playerBoardPositions['cf-2'].x).toBe(after.playerBoardPositions['cf-1'].x);
  expect(after.playerBoardPositions['cf-2'].y - after.playerBoardPositions['cf-1'].y).toBeCloseTo(7);
  const striker = await page.locator('[data-session-player-board-token="cf-1"]').boundingBox();
  const reserve = await page.locator('[data-session-player-board-token="cf-2"]').boundingBox();
  expect(reserve.x).toBeCloseTo(striker.x, 0);
  expect(reserve.y).toBeGreaterThan(striker.y + striker.height);
  const nextReserve = await page.locator('[data-session-player-board-token="cf-3"]').boundingBox();
  expect(nextReserve.x).toBeCloseTo(striker.x, 0);
  expect(nextReserve.y).toBeGreaterThan(reserve.y + reserve.height);
  expect(await page.evaluate(() => localStorage.getItem('football-scouting-v1'))).toBe(sourceBefore);
  await page.locator('[data-session-undo-board="player"]').click();
  await expect.poll(async () => (await readBlock(page)).playerBoardColors).toEqual(before.playerBoardColors);
  await expect.poll(async () => (await readBlock(page)).playerBoardPositions).toEqual(before.playerBoardPositions);
  expect(await page.evaluate(() => localStorage.getItem('football-scouting-v1'))).toBe(sourceBefore);
  await page.evaluate(() => localStorage.setItem('football-scouting-v1', '{}'));
  await page.getByRole('button',{name:'Auto Select',exact:true}).click();
  await expect(page.getByText('Set your position order in Scouting → My Team before using Best XI.', {exact:true})).toBeVisible();
  expect((await readBlock(page)).playerBoardColors).toEqual(before.playerBoardColors);

  await page.getByRole('combobox',{name:'Auto select mode'}).selectOption('balanced');
  await page.getByRole('textbox', {name:'Set formation, for example 3-3-1'}).fill('4-3-3');
  await page.getByRole('button',{name:'Auto Select',exact:true}).click();
  await expect.poll(async () => {
    const block = await readBlock(page);
    const strikers = ['cf-0', 'cf-1', 'cf-2', 'cf-3'];
    return strikers.some(starterId => strikers.some(reserveId => {
      const starter = block.playerBoardPositions[starterId];
      const reserve = block.playerBoardPositions[reserveId];
      if (!starter || !reserve || block.playerBoardColors[starterId] !== block.playerBoardColors[reserveId]) return false;
      const gap = reserve.y - starter.y;
      return starter.x === reserve.x && gap >= 5.49 && gap <= 7.01;
    }));
  }).toBe(true);
  expect(errors).toEqual([]);
});
