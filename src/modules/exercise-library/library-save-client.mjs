import { applyLibraryChange, createLibraryChange, isDeletedLibraryExercise, libraryRecords, librarySaveKeys, sameLibraryEditAttempt } from "./library-save-protocol.mjs";
import { createLibrarySaveStore } from "./library-save-store.mjs";

export function createLibrarySaveClient({ getScope, canWrite, send, store = createLibrarySaveStore(),
  makeId = () => crypto.randomUUID(), onState = () => {}, onConflict = () => {} }) {
  let scope = "", serial = Promise.resolve(), lastCreatedAt = 0;
  const baselines = new Map(), deniedReads = new Set();
  // A different module's refresh can trigger replay before we have read the
  // library revision that rejected this operation. Never rebase the edit.
  const awaitingRead = new Map(), reviewKeys = new Set();
  const current = expected => Boolean(expected) && expected === getScope();
  const failed = (reason, extra = {}) => ({ saved: false, reason, ...extra });
  function signal(row, expected, resolved = false) {
    if (!current(expected) || row.scope !== expected || row.imported || row.status === "review" || !row.id) return;
    try { void Promise.resolve(onConflict(expected, row.change.id, resolved)).catch(() => {}); } catch {}
  }
  function activate(expected) {
    if (scope !== expected) { baselines.clear(); deniedReads.clear(); awaitingRead.clear(); reviewKeys.clear(); scope = expected; }
  }
  function publish(key, result, expected) {
    if (!current(expected)) return;
    if (result.conflicts?.length) reviewKeys.add(key);
    else if (!result.storageUnavailable) reviewKeys.delete(key);
    onState(key, result);
  }

  async function repeatedConflict(key, change, expected) {
    // A second click in an editor is a new save call, not replay(). Only
    // reuse the most recent overlapping edit, including its exact predecessor.
    const ids = new Set(change.records.map(record => record.id));
    const rows = await store.list(expected).catch(() => []);
    const last = rows.reverse().find(row => row.key === key && row.change.records.some(record => ids.has(record.id)));
    if (!current(expected) || last?.scope !== expected || last.imported || last.status === "review" ||
        !sameLibraryEditAttempt(last.change, change)) return null;
    const view = await project(key, expected);
    if (!view?.conflicts.includes(last.change.id)) return null;
    return failed("This edit is already retained for review.", {
      ...view, locallySaved: true, centrallySaved: false, conflict: true,
    });
  }

  async function project(key, expected = getScope()) {
    if (!current(expected)) return null;
    activate(expected);
    const baseline = baselines.get(key);
    if (!baseline) return null;
    const rows = await store.list(expected).catch(() => null);
    if (!current(expected)) return null;
    if (!rows) return { value: baseline.value, revision: baseline.revision, pending: null, storageUnavailable: true, conflicts: [] };
    // A read can reveal retained work. It cannot prove that a write was
    // rejected. Keep every affected operation visible for local review.
    let value = baseline.value; const conflicts = [];
    for (const row of rows.filter(row => row.key === key)) {
      if (row.status === "review") {
        conflicts.push(row.change.id);
        continue;
      }
      const applied = applyLibraryChange(value, row.change);
      if (applied.ok) value = applied.value;
      if (!applied.ok || awaitingRead.has(row.id)) conflicts.push(row.change.id);
    }
    return { value, revision: baseline.revision, pending: rows.some(row => row.key === key), conflicts };
  }

  async function observe(key, value, revision, expected = getScope()) {
    if (!current(expected) || !librarySaveKeys.includes(key) || !Number.isSafeInteger(revision) || revision < 0) return null;
    libraryRecords(value); activate(expected); deniedReads.delete(key);
    const previous = baselines.get(key);
    if (!previous || revision >= previous.revision) baselines.set(key, { value, revision });
    for (const [id, wait] of awaitingRead) {
      if (wait.key === key && revision >= wait.revision) awaitingRead.delete(id);
    }
    let cached = false;
    try { cached = (await store.cache(expected, key, value, revision)).cached; } catch {}
    if (!current(expected)) return null;
    const view = await project(key, expected);
    publish(key, { ...view, cached, serverBacked: true }, expected);
    return view;
  }

  async function loadOffline(key, expected = getScope()) {
    if (!current(expected)) return null;
    activate(expected);
    if (deniedReads.has(key)) return null;
    if (store.mayReadOffline && !await store.mayReadOffline(expected, key).catch(() => false)) return null;
    const row = await store.baseline(expected, key).catch(() => null);
    if (!current(expected) || deniedReads.has(key) || !row) return null;
    libraryRecords(row.value);
    // An offline baseline is an explicitly stale view, never a fresh server read.
    if (!baselines.has(key)) baselines.set(key, { value: row.value, revision: row.revision });
    const view = await project(key, expected);
    publish(key, { ...view, cached: true, offline: true }, expected);
    return view;
  }

  async function transmit(row, expected) {
    if (!current(expected) || deniedReads.has(row.key) || !canWrite(row.key)) return failed("Account, team or edit permission changed. Local work was retained.");
    const sendAt = (revision, canRetry = false) => Promise.resolve().then(() =>
      send(row.key, row.change, revision, expected, Boolean(row.id), canRetry)).catch(() => ({ ok: false }));
    let result = await sendAt(baselines.get(row.key)?.revision ?? row.baseRevision, true);
    if (!current(expected)) return failed("Account or team changed. Local work was retained.", { staleContext: true });
    // A CAS race can retry this same immutable record change, never a replacement document.
    if (!result?.ok && result?.status === 409 && !result.conflicts?.length &&
        Number.isSafeInteger(result.currentRevision) && result.currentRevision >= 0) {
      if (deniedReads.has(row.key) || !canWrite(row.key)) return failed("Library access changed. Local work was retained.", { denied: true });
      result = await sendAt(result.currentRevision);
      if (!current(expected)) return failed("Account or team changed. Local work was retained.", { staleContext: true });
    }
    if (deniedReads.has(row.key)) return failed("Library read access was denied. Local work was retained.", { denied: true });
    const rejected = result?.status === 409 && Array.isArray(result.conflicts) && result.conflicts.length > 0;
    if (row.id && !result?.ok && rejected) {
      awaitingRead.set(row.id, { key: row.key, revision: Number.isSafeInteger(result.currentRevision) ? result.currentRevision : row.baseRevision });
      const attempted = new Set(row.change.records.map(record => record.id));
      if (result.conflicts.every(id => attempted.has(id))) signal(row, expected);
    }
    if (!result?.ok) return failed(result?.reason || "Central saving is unavailable.", {
      conflict: rejected, revisionRace: result?.status === 409 && !rejected,
      denied: result?.status === 401 || result?.status === 403,
      blocked: result?.status >= 400 && result.status < 500 && ![408, 429].includes(result.status) && !rejected,
    });
    const revision = result.metadata?.revision;
    if (result.libraryChange?.id !== row.change.id || typeof result.value !== "string" || !Number.isSafeInteger(revision) || revision < 1) {
      return failed("The server did not confirm this library change. Local work was retained.");
    }
    const confirmed = applyLibraryChange(result.value, row.change);
    if (!confirmed.ok || !confirmed.unchanged) return failed("The server returned a different library version. Local work was retained.", { conflict: true });
    const previous = baselines.get(row.key);
    if (!previous || revision >= previous.revision) baselines.set(row.key, { value: result.value, revision });
    let cached = false, cleanupPending = false;
    try { cached = (await store.cache(expected, row.key, result.value, revision, row.id ? row : null)).cached; }
    catch { cleanupPending = Boolean(row.id); }
    if (!current(expected)) return failed("Account or team changed. Local work was retained.", { staleContext: true });
    return { saved: true, centrallySaved: true, cached, cleanupPending, value: result.value };
  }

  function save(key, beforeValue, afterValue, { reviewed = null } = {}) {
    const expected = getScope();
    let change;
    try { change = createLibraryChange(key, beforeValue, afterValue, makeId(), { fieldMerge: !reviewed && key === librarySaveKeys[0] }); }
    catch (error) { return Promise.resolve(failed(error.message)); }
    const work = serial.then(async () => {
      if (!current(expected) || !canWrite(key)) return failed("Library editing is unavailable for this account.");
      activate(expected);
      if (!baselines.has(key)) return failed("Open the central library before editing. Existing local copies were retained.");
      if (!change.records.length) {
        const view = await project(key, expected);
        return view ? { saved: true, centrallySaved: !view.pending, ...view } : failed("Account or team changed.");
      }
      if (reviewed) {
        // The reviewed original already holds the user's work. A second
        // queued replacement could replay after the user chooses "keep team".
        const rows = await store.list(expected).catch(() => null);
        if (!current(expected) || !canWrite(key) || baselines.get(key)?.value !== beforeValue ||
            !rows?.some(pending => pending.id === reviewed.id && pending.key === key &&
              JSON.stringify(pending.change) === JSON.stringify(reviewed.change))) {
          return failed("The review changed. Reopen it before choosing a version.");
        }
      } else if (reviewKeys.has(key)) {
        const existing = await repeatedConflict(key, change, expected);
        if (!current(expected) || !canWrite(key) || !baselines.has(key)) return failed("Account, team or edit permission changed.");
        if (existing) { publish(key, existing, expected); return existing; }
      }
      let row = { scope: expected, key, change, baseRevision: baselines.get(key).revision, createdAt: (lastCreatedAt = Math.max(Date.now(), lastCreatedAt + 1)) };
      let durable = false;
      if (!reviewed) {
        try { row = await store.putPending(row); durable = true; } catch {}
      }
      if (!current(expected)) return failed("Account or team changed. Local work was retained.", { staleContext: true });
      const result = await transmit(row, expected);
      if (result.staleContext) return result;
      if (reviewed && !result.centrallySaved) return failed("The reviewed edit was not confirmed. The original is retained.");
      const view = await project(key, expected);
      if (!current(expected)) return failed("Account or team changed.", { staleContext: true });
      if (result.saved) {
        const saved = { ...result, value: view?.value ?? result.value, pending: view?.pending ?? result.cleanupPending,
          conflicts: view?.conflicts, storageUnavailable: Boolean(view?.storageUnavailable) };
        publish(key, saved, expected); return saved;
      }
      const retained = { ...result, ...(!durable ? { reason: "Neither local nor central saving was confirmed. Keep the editor open and retry." } : {}), saved: durable && !result.conflict && !result.denied && !result.blocked,
        locallySaved: durable, centrallySaved: false, pending: durable, conflicts: view?.conflicts, value: view?.value ?? beforeValue };
      // Failed local + failed central storage leaves the editor open with its draft.
      publish(key, retained, expected); return retained;
    }).catch(() => failed("Library saving failed. Keep this page open and export your work."));
    serial = work.then(() => {}); return work;
  }

  function replay() {
    const expected = getScope();
    const work = serial.then(async () => {
      if (!current(expected)) return;
      activate(expected);
      const rows = await store.list(expected);
      const blockedRecords = new Set();
      for (const row of rows) {
        if (!current(expected)) return;
        const baseline = baselines.get(row.key);
        const ids = row.change.records.map(record => row.key + "\0" + record.id);
        // Use the same predecessor check as the server. A content match still
        // goes through transmit for its exact receipt. A blocked batch holds
        // all of its dependent records but never an independent exercise.
        if (row.status === "review" || awaitingRead.has(row.id) || ids.some(id => blockedRecords.has(id))) {
          for (const id of ids) blockedRecords.add(id);
          continue;
        }
        if (!baseline) return;
        if (!applyLibraryChange(baseline.value, row.change).ok) {
          for (const id of ids) blockedRecords.add(id);
          continue;
        }
        const result = await transmit(row, expected);
        const view = current(expected) ? await project(row.key, expected) : null;
        if (result.centrallySaved && result.cached && !result.cleanupPending && view && !view.storageUnavailable &&
            !view.conflicts.includes(row.change.id)) signal(row, expected, true);
        publish(row.key, { ...result, ...view }, expected);
        if (result.conflict || result.revisionRace) { for (const id of ids) blockedRecords.add(id); }
        else if (!result.saved) return;
      }
    }).catch(() => {});
    serial = work; return work;
  }

  async function resolvePending(row, choice, expectedCentralValue, review = null) {
    const expected = getScope();
    if (!current(expected) || row.scope !== expected || !canWrite(row.key) || !baselines.has(row.key)) return failed("Account or edit permission changed.");
    if (expectedCentralValue !== undefined && baselines.get(row.key).value !== expectedCentralValue) return failed("The central library changed. Reopen this review before choosing a version.");
    if (!["central", "local"].includes(choice)) return failed("Choose a version to keep.");
    if (choice === "local") {
      const before = baselines.get(row.key).value;
      if (row.change.records.some(record => isDeletedLibraryExercise(record.after)) &&
          !applyLibraryChange(before, row.change).ok) {
        return failed("The exercise changed after deletion was requested. Keep the central version and review the archive.");
      }
      const records = new Map(libraryRecords(before).map(record => [record.id, record]));
      for (const record of row.change.records) records.set(record.id, record.after);
      const result = await save(row.key, before, JSON.stringify([...records.values()]), { reviewed: row });
      if (!result.saved) return result;
      if (!current(expected) || !canWrite(row.key)) return failed("Account or edit permission changed.");
      if (!result.centrallySaved || result.storageUnavailable || result.cleanupPending ||
          result.cached === false) return failed("The reviewed edit is not fully confirmed. The original is retained.");
    }
    if (review && choice === "central") {
      await store.archivePending(row, { copies: review.copies, active: () => current(expected) && review.active() &&
        canWrite(row.key) && baselines.get(row.key)?.value === expectedCentralValue });
      for (const copy of review.copies) awaitingRead.delete(copy.id);
    } else await store.archivePending(row);
    if (!current(expected)) return failed("Account changed. The reviewed version was archived.");
    const view = await project(row.key, expected);
    if (view && !view.storageUnavailable) {
      const archived = review && choice === "central" ? review.copies : [row];
      for (const copy of archived) if (!view.conflicts.includes(copy.change.id)) signal(copy, expected, true);
    }
    publish(row.key, { ...view, serverBacked: true }, expected);
    return { saved: true, ...view };
  }

  async function denyRead(key, expected = getScope()) {
    if (!current(expected) || !librarySaveKeys.includes(key)) return;
    activate(expected); deniedReads.add(key); baselines.delete(key);
    // Only an explicit server read denial reaches here. Original work is never
    // deleted or filtered out of its owner's recovery export.
    await store.denyRead(expected, key).catch(() => {});
    const retained = await store.list(expected).catch(() => null);
    publish(key, { value: "[]", readDenied: true, pending: retained ? retained.some(row => row.key === key) : null, storageUnavailable: !retained, reason: "Library access was denied. Retained work remains available in your recovery export." }, expected);
  }

  return { observe, loadOffline, project, save, replay, store, resolvePending, denyRead,
    centralValue: key => current(scope) ? baselines.get(key)?.value : undefined,
    isReady: key => current(scope) && baselines.has(key),
    async exportRecovery() {
      const expected = getScope();
      if (!expected) throw new Error("Sign in to export your library recovery copies.");
      const exported = await store.exportScope(expected);
      if (!current(expected)) throw new Error("Account changed during export.");
      return exported;
    },
  };
}
