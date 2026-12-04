import { test, expect } from '@playwright/test';
async function open(page, pitchView = 'attacking-half', viewport = { width: 1418, height: 754 }) {
  await page.setViewportSize(viewport);
  await page.route('**/pitch-first-harness', route => route.fulfill({ contentType: 'text/html', body: '<html><head><link rel="stylesheet" href="/styles.css"><link rel="stylesheet" href="/presentation-mode.css"><link rel="stylesheet" href="/src/modules/set-pieces-room/set-pieces-room.css"><link rel="stylesheet" href="/src/modules/set-pieces-room/set-pieces-board.css"><link rel="stylesheet" href="/src/modules/presentation-mode/presentation-mode-set-pieces.css"></head><body></body></html>' }));
  await page.goto('/pitch-first-harness');
  await page.evaluate(async pitchView => {
    const { createPresentationModeController, createPresentationModeRenderer } = await import('/src/modules/presentation-mode/index.mjs');
    const { createSetPiecePlay, duplicateSetPiecePhase, normalizeSetPiecesState } = await import('/src/modules/set-pieces-room/state.mjs');
    const play = createSetPiecePlay({ title: 'Near-post corner', restart: 'corner', pitchView, playerMarkerMode: 'initials' });
    const variant = play.variants[0]; variant.title = 'Screen the keeper';
    variant.phases[0].elements.push({ id: 'runner', kind: 'home-player', x: pitchView === 'defensive-half' ? 14 : 82, y: 16, profileId: 'p1', label: 'AM' });
    const next = duplicateSetPiecePhase(variant.phases[0], 1); next.title = 'Attack delivery'; next.durationMs = 1400; next.elements[0].y = 34; variant.phases.push(next);
    play.variants.push({ ...structuredClone(variant), id: 'variant-other', title: 'Far-post option' });
    window.source = normalizeSetPiecesState({ activePlayId: play.id, plays: [play] });
    window.initialSource = JSON.stringify(window.source);
    window.controller = createPresentationModeController({ documentRef: document, win: window, renderer: createPresentationModeRenderer(), getTodayValue: () => '2026-12-03',
      getSetPiecesState: () => window.source, getPlayerProfilesState: () => ({ players: [{id:'p1',name:'Alex Morgan'}] }),
      readJson: (key,fallback) => JSON.parse(localStorage.getItem(key) || 'null') || fallback,
      writeJson: (key,value) => localStorage.setItem(key,JSON.stringify(value)), isEditableTarget: e => Boolean(e.closest('input,textarea,select,[contenteditable=true]')) });
    window.controller.bindInteractions();
    window.controller.addSetPieceVariantToTeamMeeting({ dateValue:'2026-12-03', playId:play.id, variantId:variant.id });
  }, pitchView);
}
for (const pitchView of ['attacking-half','defensive-half','full']) {
  test(`${pitchView}: pitch dominates the slide without stretching or cropping in edit and present modes`, async ({page}) => {
    await open(page,pitchView);
    for (const presenting of [false,true]) {
      if (presenting) await page.locator('[data-presentation-start]').click();
      const metrics = await page.locator('[data-set-piece-pitch]').evaluate(svg => {
        const slide = svg.closest('.presentation-slide').getBoundingClientRect(), board = svg.parentElement.getBoundingClientRect(), box=svg.viewBox.baseVal, matrix=svg.getScreenCTM();
        const scaleX=Math.hypot(matrix.a,matrix.b), scaleY=Math.hypot(matrix.c,matrix.d);
        return { height:board.height/slide.height, pitchArea:box.width*box.height*scaleX*scaleY/(slide.width*slide.height), scaleX, scaleY,
          inside:[...svg.querySelectorAll('[data-element-id]')].every(el=>{const r=el.getBoundingClientRect();return r.left>=board.left-1&&r.right<=board.right+1&&r.top>=board.top-1&&r.bottom<=board.bottom+1;}) };
      });
      expect(metrics.height).toBeGreaterThan(.75);
      expect(metrics.pitchArea).toBeGreaterThan(.55);
      expect(metrics.scaleX).toBeCloseTo(metrics.scaleY,5);
      expect(metrics.inside).toBe(true);
      if (presenting) {
        const nav=await page.locator('.presentation-footer-nav').boundingBox();
        const playback=await page.locator('.presentation-set-piece-playback').boundingBox();
        expect(nav.y+nav.height).toBeLessThan(playback.y);
      }
      if (pitchView==='attacking-half') await page.screenshot({path:`/private/tmp/pitch-first-${presenting?'present':'edit'}.png`});
    }
  });
}
test('phase selection, animation, scrubber, speed, loop and source switching retain their behavior', async ({page}) => {
  await open(page);
  const phases=page.locator('[data-presentation-set-piece-phase]'), runner=page.locator('[data-element-id="runner"]');
  const start=await runner.getAttribute('transform');
  await phases.nth(1).click(); await expect(phases.nth(1)).toHaveAttribute('aria-current','step'); await expect(runner).not.toHaveAttribute('transform',start);
  await page.getByRole('button',{name:'Back to first phase',exact:true}).click(); await expect(runner).toHaveAttribute('transform',start);
  await page.getByRole('button',{name:'Play',exact:true}).click();
  await expect(page.getByRole('button',{name:'Pause',exact:true})).toBeVisible();
  await expect(runner).not.toHaveAttribute('transform',start);
  await page.getByRole('button',{name:'Pause',exact:true}).click();
  await page.getByRole('button',{name:'Stop set piece playback',exact:true}).click();
  await page.locator('[data-presentation-set-piece-scrubber]').fill('1');
  await expect(phases.nth(1)).toHaveAttribute('aria-current','step');
  await page.locator('[data-presentation-set-piece-speed]').selectOption('2');
  await page.getByRole('button',{name:'Loop set piece playback',exact:true}).click();
  await expect(page.getByRole('button',{name:'Loop set piece playback',exact:true})).toHaveAttribute('aria-pressed','true');
  await page.locator('[data-presentation-set-piece-variant]').selectOption('variant-other');
  await expect(page.locator('.presentation-set-piece-heading p')).toContainText('Far-post option');
  expect(await page.evaluate(()=>JSON.stringify(window.source))).toBe(await page.evaluate(()=>window.initialSource));
  await page.locator('[data-presentation-start]').click();
  await expect(page.locator('[data-presentation-set-piece-variant]')).toHaveCount(0);
  await expect(page.getByRole('button',{name:'Play',exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Play',exact:true}).click();
  await expect(page.getByRole('button',{name:'Pause',exact:true})).toBeVisible();
});
