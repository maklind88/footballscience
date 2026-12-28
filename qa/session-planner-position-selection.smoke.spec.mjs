import { expect, test } from '@playwright/test';
const date = '2026-11-28';
const key = 'football-session-planner-v3';
const readBlock = page => page.evaluate(({key,date}) => JSON.parse(localStorage.getItem(key)).sessions[date].blocks[0], {key,date});

async function seedPositionSelection(page, { fullLineups = false } = {}) {
  await page.clock.setFixedTime(new Date('2026-11-28T17:00:00Z'));
  await page.addInitScript(({key,date,fullLineups}) => {
    if (localStorage.getItem(key)) return;
    const positions = {gk:'GK',lb:'LB',lcb:'CB',rcb:'CB',rb:'RB',dmf:'6',lcmf:'8',rcmf:'8',lw:'LW',cf:'ST',rw:'RW'};
    const ranks = slot => slot === 'cf' ? [0,1,2,3] : fullLineups && slot === 'gk' ? [0,1,2] : [0,1];
    const players = Object.entries(positions).flatMap(([slot,role],i) => ranks(slot).map(rank => ({
      id:`${slot}-${rank}`, name:`${slot.toUpperCase()} Player ${rank}`, primaryRole:role, position:role,
      rosterType:'squad', countsInSquad:true, status:'available', rosterOrder:i*2+rank+1,
    })));
    const slots = Object.fromEntries(Object.keys(positions).map(slot => [slot, ranks(slot).map(rank => `${slot}-${rank}`)]));
    const coachId = 'player-board-person-qa-coach';
    const block = {id:'positions',label:'Block 1',title:'Position selection',minutes:15,diagram:'empty',tacticalElements:[], ...(!fullLineups && {
      playerBoardPositions:{[coachId]:{x:12,y:32}},playerBoardColors:{[coachId]:'#22c55e'},
      playerBoardCustomPeople:[{ id:coachId, name:'Test coach', kind:'staff', role:'Coach' }]})};
    localStorage.setItem(key,JSON.stringify({selectedDate:date,sessions:{[date]:{id:'s',date,title:'Training',selectedBlockId:block.id,blocks:[block]}}}));
    localStorage.setItem('football-player-profiles-v1',JSON.stringify({schemaVersion:3,rosterVersion:'position-qa',players,removedPlayerIds:[]}));
    localStorage.setItem('football-medical-team-v1',JSON.stringify({rosterVersion:'position-qa',selectedDate:date,players,injuryPlans:[],records:players.map(player => {
      const unavailable = !fullLineups && player.id === 'rb-0';
      return {id:`medical-${player.id}`,playerId:player.id,date,status:unavailable?'unavailable':'available',participation:unavailable?0:100,createdAt:`${date}T08:00:00Z`};
    })}));
    localStorage.setItem('football-scouting-v1',JSON.stringify({myTeam:{formation:'4-3-3',slots}}));
  },{key,date,fullLineups});
  await page.goto('/?workspace=session-planner');
  await page.waitForFunction(() => window.__footballScienceAppReady && document.body.dataset.appReady === 'true');
}

test('Best XI reads My Team without visiting Scouting, skips out players, saves and supports Undo', async ({page}) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await seedPositionSelection(page);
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

async function checkFormationView(board, tokenSelector, positions) {
  await expect(board).toBeVisible();
  await expect(board.locator(tokenSelector)).toHaveCount(positions.length);
  const layout = await board.evaluate((element, tokenSelector) => {
    const pitch = element.getBoundingClientRect();
    const tokens = [...element.querySelectorAll(tokenSelector)].map(token => ({
      marker: token.title || token.textContent.trim(),
      point: [parseFloat(token.style.left), parseFloat(token.style.top)],
      rect: token.getBoundingClientRect().toJSON(),
    }));
    const clipped = tokens.filter(({ rect }) => rect.left < pitch.left - 1 || rect.right > pitch.right + 1 ||
      rect.top < pitch.top - 1 || rect.bottom > pitch.bottom + 1);
    const collisions = tokens.flatMap((first, index) => tokens.slice(index + 1).filter(second => {
      const a = first.rect, b = second.rect;
      return Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 &&
        Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1;
    }).map(second => [first.marker, second.marker]));
    return { positions: tokens.map(token => token.point).sort(), clipped: clipped.map(token => token.marker), collisions };
  }, tokenSelector);
  expect(layout.positions).toEqual(positions);
  expect(layout.clipped).toEqual([]);
  expect(layout.collisions).toEqual([]);
}

test('two 4-3-3 teams keep the same positions across full, compact and paper layouts', async ({page}) => {
  await page.setViewportSize({ width: 1418, height: 756 });
  await page.addInitScript(() => {
    window.print = () => {};
  });
  await seedPositionSelection(page, { fullLineups: true });
  await page.locator('[data-session-open-player-board]').click();
  await page.getByRole('combobox',{name:'Auto select mode'}).selectOption('best-xi');
  await page.getByRole('button',{name:'Auto Select',exact:true}).click();
  await expect.poll(async () => (await readBlock(page)).playerBoardColors['gk-0']).toBeTruthy();
  const saved = await readBlock(page);
  const positions = Object.values(saved.playerBoardPositions).map(({ x, y }) => [x, y]).sort();
  expect(positions).toHaveLength(25);

  const board = page.locator('[data-session-player-board]');
  await checkFormationView(board, '[data-session-player-board-token]', positions);
  await page.setViewportSize({ width: 390, height: 756 });
  await checkFormationView(board, '[data-session-player-board-token]', positions);
  await page.getByRole('button', { name: 'Close Player Board', exact: true }).click();
  await checkFormationView(page.locator('.session-player-board-preview'), '.session-player-board-preview-token', positions);

  await page.locator('[data-session-open-print]').click();
  await page.locator('[data-session-print-section="players"]').check();
  const paper = page.getByRole('combobox', { name: 'Paper', exact: true });
  const printDialog = page.getByRole('dialog', { name: 'Print session', exact: true });
  const printBoardSelector = '.session-print-page-front .session-print-player-board-mini';
  const printRoot = page.locator('body > [data-session-print-root]');
  for (const size of ['letter', 'a4']) {
    await paper.selectOption(size);
    await expect(printDialog.locator('.sheet-teams').first().locator('b')).toHaveText(['4-3-3', '4-3-3']);
    await checkFormationView(printDialog.locator(printBoardSelector).first(), '.session-print-player-token', positions);
    await printDialog.getByRole('button', { name: 'Print', exact: true }).click();
    await expect(printRoot).toBeAttached();
    await page.emulateMedia({ media: 'print' });
    await checkFormationView(printRoot.locator(printBoardSelector).first(), '.session-print-player-token', positions);
    await page.emulateMedia({ media: 'screen' });
    await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
  }
  expect((await readBlock(page)).playerBoardPositions).toEqual(saved.playerBoardPositions);
});
