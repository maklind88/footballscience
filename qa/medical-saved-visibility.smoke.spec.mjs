import { expect, test } from '@playwright/test';
import { installSetPiecesCentralFixture } from './helpers/set-pieces-central-fixture.mjs';

const pageErrors = new WeakMap();
test.beforeEach(async ({ page }) => {
  const errors = [];
  pageErrors.set(page, errors);
  page.on('pageerror', error => errors.push(String(error.stack || error.message)));
});
test.afterEach(async ({ page }, info) => {
  if (info.status === info.expectedStatus || page.isClosed()) return;
  const diagnostic = await page.evaluate(async () => {
    const key = 'football-medical-team-v1';
    const cached = JSON.parse(localStorage.getItem(key) || '{}');
    const { getLatestMedicalRecord } = await import('/src/modules/medical/medical-runtime-accessors.mjs');
    return {
      inputDate: document.querySelector('[data-medical-date-picker]')?.value,
      renderedDate: document.querySelector('.medical-roster-panel h2')?.textContent,
      buttonClass: document.querySelector('[data-medical-quick-recommend="qa-visible-player"][data-medical-quick-participation="50"]')?.className,
      cachedDate: cached.selectedDate,
      cachedTargetRecords: cached.records?.filter(record => record.id === 'qa-visible-record').length,
      currentDateRecord: getLatestMedicalRecord('qa-visible-player')?.date || null,
      targetDateRecord: getLatestMedicalRecord('qa-visible-player', '2026-10-05')?.date || null,
    };
  }).catch(error => ({ diagnosticError: error.message }));
  // This fixture contains synthetic records only; keep evidence small and value-free.
  console.log('Medical visibility failure:', JSON.stringify({ ...diagnostic, pageErrors: pageErrors.get(page) }));
});

const day = '2026-10-05';
const medicalKey = 'football-medical-team-v1', profileKey = 'football-player-profiles-v1';
for (const workspace of ['medical-team', 'session-planner']) {
for (const cacheFailure of [false, true]) {
for (const deferredRead of (workspace === 'medical-team' ? [false, true] : [false])) {
  test(`Centrally saved Medical recommendation survives cold ${workspace} startup and reload (cacheFailure=${cacheFailure}, deferredRead=${deferredRead})`, async ({ page }) => {
    await page.clock.setFixedTime(new Date((cacheFailure ? '2026-10-07' : day) + 'T16:00:00Z'));
    await installSetPiecesCentralFixture(page);
    if (cacheFailure) await page.addInitScript(key => {
      const setItem = Storage.prototype.setItem;
      window.__qaMedicalCacheFailures = 0;
      Storage.prototype.setItem = function(name, value) {
        // Fail the verified cache write, not a clinical edit or the initial empty read.
        if (this === window.localStorage && name === key && window.footballScienceCentralState?.isCachingServerRead?.(key) &&
            JSON.parse(String(value)).records?.some(record => record.id === 'qa-visible-record' && record.participation === 50)) {
          window.__qaMedicalCacheFailures++;
          throw new DOMException('Synthetic Medical cache quota', 'QuotaExceededError');
        }
        return setItem.call(this, name, value);
      };
    }, medicalKey);
    const player = { id: 'qa-visible-player', name: 'Synthetic Visibility Player', position: 'Midfielder',
      rosterType: 'squad', countsInSquad: true, status: 'available' };
    const medical = { rosterVersion: 'qa-visibility', selectedDate: day, selectedPlayerId: player.id,
      players: [player], records: [{ id: 'qa-visible-record', playerId: player.id, date: day,
        participation: 50, actualParticipation: 'not-logged', createdAt: day + 'T08:00:00Z' }], injuryPlans: [] };
    const entries = {
      [medicalKey]: JSON.stringify({ ...medical, records: deferredRead ? [] : medical.records }),
      [profileKey]: JSON.stringify({ rosterVersion: 'qa-visibility', players: [player], removedPlayerIds: [] }),
      'football-schedule-v1': JSON.stringify({ events: [{ id: 'qa-training', date: day, type: 'training', title: 'QA training' }] }),
      'football-session-planner-v3': JSON.stringify({ selectedDate: day, sessions: {
        [day]: { date: day, title: 'QA training', blocks: [] },
      } }),
    };
    let revision = 10;
    await page.route('**/api/app-state**', route => {
      if (route.request().method() !== 'GET') return route.fulfill({ status: 503, json: { ok: false } });
      const keys = new URL(route.request().url()).searchParams.get('keys')?.split(',') || Object.keys(entries);
      return route.fulfill({ json: { ok: true,
        entries: Object.fromEntries(keys.filter(key => key in entries).map(key => [key, entries[key]])),
        metadata: Object.fromEntries(keys.filter(key => key in entries).map(key => [key, { revision }])),
        absentKeys: keys.filter(key => !(key in entries)),
      } });
    });
    const ready = async () => {
      await page.waitForFunction(() => window.__footballScienceAppReady && document.querySelector('#loginScreen')?.hidden);
      await page.evaluate(() => document.querySelector('#dashboardModalRoot button[data-dashboard-modal-close]')?.click());
    };
    const medicalVisible = async (skipNavigation = false) => {
      if (!skipNavigation) await page.getByRole('button', { name: 'Medical', exact: true }).click();
      const dateInput = page.getByLabel('Selected medical date', { exact: true });
      await dateInput.fill(day);
      await dateInput.dispatchEvent('change');
      await dateInput.blur();
      await expect(dateInput).toHaveValue(day);
      // A late verified read must preserve the in-memory date when the cache could not save it.
      await page.evaluate(key => window.dispatchEvent(new CustomEvent('footballscience:central-state-partial', {
        detail: { readKeys: [key] },
      })), medicalKey);
      await expect(dateInput).toHaveValue(day);
      await expect(page.getByRole('button', { name: 'Synthetic Visibility Player 50% training recommendation', exact: true }))
        .toHaveClass(/is-active/);
    };
    const sessionVisible = async () => {
      await page.getByRole('button', { name: 'Sessions', exact: true }).click();
      await page.locator(`[data-session-date="${day}"]`).click();
      await expect(page.getByRole('region', { name: 'Medical availability for selected session', exact: true }))
        .toContainText('1 limited');
    };
    const verifyCache = async () => {
      await expect.poll(() => page.evaluate(key => {
        const bridge = window.footballScienceCentralState;
        const { serverBacked, durable } = bridge.getCachedValueInfo(key);
        return { serverBacked, durable, quota: bridge.isMedicalCacheFull(), failedWrite: window.__qaMedicalCacheFailures > 0 };
      }, medicalKey)).toEqual({ serverBacked: true, durable: !cacheFailure, quota: cacheFailure, failedWrite: cacheFailure });
    };
    await page.goto('/?workspace=' + workspace);
    await ready();
    if (deferredRead) {
      await page.getByRole('button', { name: 'Medical', exact: true }).click();
      await page.getByLabel('Selected medical date', { exact: true }).focus();
      entries[medicalKey] = JSON.stringify(medical);
      revision = 11;
      await page.evaluate(async keys => window.footballScienceCentralState.hydrate({ fresh: true, keys }), [medicalKey, profileKey]);
      // The verified cache is newer than the focused view. Navigation must not replace it.
      expect(await page.evaluate(key => JSON.parse(localStorage.getItem(key)).records.length, medicalKey)).toBe(1);
    }
    await medicalVisible(deferredRead);
    await sessionVisible();
    await verifyCache();
    await page.reload();
    await ready();
    await page.getByRole('button', { name: 'Medical', exact: true }).click();
    await expect(page.getByLabel('Selected medical date', { exact: true })).toHaveValue(day);
    await sessionVisible();
    await medicalVisible();
    await verifyCache();
    // Display initialization must not erase the centrally supplied record from the cache.
    expect(await page.evaluate(key => JSON.parse(localStorage.getItem(key)).records.some(record => record.id === 'qa-visible-record'), medicalKey)).toBe(true);
  });
}
}
}
