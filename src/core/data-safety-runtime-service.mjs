import { createLocalSaveIssues } from "./local-save-issues.mjs";
import { projectSaveStatusScope } from "./save-status-scope.mjs";
import { hashString } from "./data-safety-hash.mjs";
import { sameSnapshotContents, storeDistinctSnapshot } from "./distinct-snapshot-store.mjs";
import { createAutomaticHistoryCheck, pruneAcknowledgedSnapshots } from "./snapshot-retention-store.mjs";
import { openStorageHealth } from "./storage-health-dialog.mjs";
import { diagnoseSaveWarning, renderSaveWarning, renderStorageAccess } from "./storage-access-ui.mjs";
import { supportDiagnoses } from "./staff-support.mjs";
import { recordIncident } from "./staff-incidents.mjs";
import { confirmPlatformAction } from "./platform-confirm-dialog.mjs";
import { createLocalDatabaseConnection } from "./local-database-connection.mjs";
import { canEditSessionPlanner } from "./platform-runtime-accessors.mjs";
import { findRetainedCompactSnapshot } from "./snapshot-history-compatibility.mjs";
import { withSnapshotHistoryLock } from "./snapshot-history-lock.mjs";
import { homeTasksStorageKey, projectHomeTasksValue } from "../modules/home/tasks.mjs";

export function createDataSafetyRuntimeService(deps = {}) {
  const {
    win = globalThis,
    documentRef = globalThis.document,
    navigatorRef = globalThis.navigator,
    storageConstructor = globalThis.Storage,
    blobConstructor = globalThis.Blob,
    urlApi = globalThis.URL,
    ui = {},
    storageKey = "football-data-safety-v1",
    exportSchema = "football-science-backup-v1",
    databaseName = "football-science-data-safety-v1",
    snapshotStoreName = "snapshots",
    latestStoreName = "latest",
    maxSnapshots = 30,
    protectedStorageKeys = [],
    journaledStorageKeys = ["football-session-planner-v3"],
    storageLabels = {},
    legacyStorageKeys = {},
    formatDataSafetyTime = (value) => String(value || ""),
    canWriteCentralBackedCache = () => true,
    createCentralBackedStorageError = () => new Error("Central sync is not ready."),
    getCentralStateBridge = () => null,
    getCentralStateWriteSuppressionKeys = () => new Set(),
    queueCentralStateWrite = () => {},
  } = deps;

  const snapshotStatusKey = `${storageKey}:snapshot-status`;
  const protectedStorageKeySet = new Set(protectedStorageKeys);
  const journaledStorageKeySet = new Set(journaledStorageKeys);
  const status = {
    lastError: "",
    lastSnapshotAt: "",
    lastSnapshotError: "",
    lastSnapshotRotation: null,
  };
  let issueSequence = 0;
  const saveIssues = createLocalSaveIssues({ readManifest, status,
    mutateManifest: mutator => { const manifest = readManifest(); mutator(manifest); return writeManifest(manifest); },
    getScope: () => getCentralStateBridge()?.getReadScope?.(), isProtectedKey: isProtectedStorageKey,
    createId: () => win.crypto?.randomUUID?.() || `${Date.now()}-${++issueSequence}-${Math.random().toString(16).slice(2)}`,
  });
  let nativeGetItem = null;
  let nativeSetItem = null;
  let nativeRemoveItem = null;
  let nativeClear = null;
  let nativeKey = null;
  let snapshotTimer = null;
  let snapshotStatus = null;
  let statusTimer = null;
  const { open: openDatabase } = createLocalDatabaseConnection({ getIndexedDB: () => win.indexedDB, databaseName,
    stores: [snapshotStoreName, latestStoreName].map((name) => ({ name, keyPath: "id" })) });
  let installed = false;
  let manifestReadFailed = false;
  let historyAccountEpoch = 0;
  win.addEventListener?.("platform:user-change", () => { historyAccountEpoch++; });

  const getHealthScope = () => win.platformAuthStore?.getStorageHealthScope?.() || "";
  const canManageBackups = deps.canManageBackups ?? (() => Boolean(getHealthScope()));
  function getSnapshotReviewScope() {
    return win.platformAuthStore?.getCurrentUser?.()?.role === "admin" ? getHealthScope() : "";
  }

  function getStorage() {
    try {
      return win.localStorage;
    } catch {
      return null;
    }
  }

  function isStorageQuotaError(error) {
    return (
      error?.name === "QuotaExceededError" ||
      error?.name === "NS_ERROR_DOM_QUOTA_REACHED" ||
      Number(error?.code) === 22 ||
      Number(error?.code) === 1014 ||
      /quota/i.test(String(error?.message || ""))
    );
  }

  function getCentralCachedValue(key) {
    const value = getCentralStateBridge()?.getCachedValue?.(String(key || ""));
    return typeof value === "string" ? value : null;
  }

  function getCentralCachedValueInfo(key) {
    const bridge = getCentralStateBridge();
    if (typeof bridge?.getCachedValueInfo === "function") {
      const info = bridge.getCachedValueInfo(String(key || ""));
      return info && typeof info === "object" ? info : {};
    }
    const value = bridge?.getCachedValue?.(String(key || ""));
    return typeof value === "string" ? { value, source: "legacy", durable: true } : {};
  }

  function setCentralCachedValue(key, value, options = {}) {
    return Boolean(getCentralStateBridge()?.setCachedValue?.(String(key || ""), String(value ?? ""), options));
  }

  function removeCentralCachedValue(key) {
    getCentralStateBridge()?.removeCachedValue?.(String(key || ""));
  }

  function getNow() { return new Date().toISOString(); }

  function isInternalStorageKey(key) {
    const normalizedKey = String(key || "");
    return normalizedKey === storageKey || normalizedKey === snapshotStatusKey || normalizedKey.startsWith("football-data-safety-");
  }

  function isProtectedStorageKey(key) {
    const normalizedKey = String(key || "");
    if (!normalizedKey || isInternalStorageKey(normalizedKey)) return false;
    return protectedStorageKeySet.has(normalizedKey);
  }

  function rawGetItem(key, options) {
    const storage = getStorage();
    if (!storage || !nativeGetItem) return null;
    if (!options?.nativeOnly && isProtectedStorageKey(key) && getCentralCachedValueInfo(key).source !== "central-readonly-baseline") {
      const cachedValue = getCentralCachedValue(key);
      if (cachedValue !== null) return cachedValue;
    }
    return nativeGetItem.call(storage, key);
  }

  function hasUnauthorizedMedicalRecovery(key) {
    return key === "football-medical-team-v1" && readManifest().entries[key]?.pendingCentralSync &&
      getCentralStateBridge()?.canAutoSyncKey?.(key) !== true;
  }

  function isPendingDeletionReload(key) {
    if (!win.__footballScienceCentralReloading || !isProtectedStorageKey(key)) return false;
    const entry = readManifest().entries?.[key];
    return Boolean(entry?.pendingCentralSync && entry.deletedAt);
  }

  function assertFullRead(key) {
    const bridge = getCentralStateBridge();
    if (bridge?.isReadDeferred?.(key) && !bridge.isCachingServerRead?.(key)) {
      throw new Error("Open Medical and wait for the latest team data before saving.");
    }
  }

  function canRefreshObjectCache(key, currentValue) {
    // A view-only write must not change the raw generation a later retry will send.
    try {
      const entries = JSON.parse(rawGetItem(storageKey))?.entries;
      if (!entries || typeof entries !== "object" || Array.isArray(entries)) return false;
      const entry = entries[key];
      if (entry === undefined) {
        // Installation can recreate an empty manifest after a failed read.
        if (manifestReadFailed && currentValue !== null) return false;
      } else if (!entry || typeof entry !== "object" || Array.isArray(entry) ||
          entry.pendingCentralSync || entry.localWritePrepared) return false;
      if (currentValue === null) return true;
      const current = JSON.parse(currentValue);
      return Boolean(current && typeof current === "object" && !Array.isArray(current));
    } catch {
      return false;
    }
  }

  function rawSetItem(key, value, options = {}) {
    const storage = getStorage();
    if (!storage || !nativeSetItem) return;
    const normalizedKey = String(key || "");
    const normalizedValue = String(value ?? "");
    if (isPendingDeletionReload(normalizedKey)) return;
    if (options.normalizeView) {
      const bridge = getCentralStateBridge();
      const entry = readManifest().entries[normalizedKey];
      if (entry?.pendingCentralSync || entry?.localWritePrepared ||
          (bridge?.isCentralKey?.(normalizedKey) && bridge.getStatus?.()?.localDev !== true)) return;
    }
    assertFullRead(normalizedKey);
    const readView = getCentralCachedValueInfo(normalizedKey);
    if (readView.source !== "central-readonly-baseline" && hasUnauthorizedMedicalRecovery(normalizedKey)) {
      throw new Error("Medical recovery is pending an authorized central read. The local copy was retained.");
    }
    if (readView.source === "central-readonly-baseline" && !options.explicitReadViewWrite) {
      // Coach-only UI normalization stays in memory, away from the pending recovery copy.
      if (!setCentralCachedValue(normalizedKey, normalizedValue, readView)) {
        throw new Error("Central read view unavailable. The local recovery copy was retained.");
      }
      return;
    }
    const recovery = readView.source === "central-readonly-baseline" ? archiveReadViewRecovery(normalizedKey, readView) : null;
    const previousNativeValue = isProtectedStorageKey(normalizedKey)
      ? nativeGetItem?.call(storage, normalizedKey)
      : null;
    if (options.preservePendingObject && !canRefreshObjectCache(normalizedKey, previousNativeValue)) return;
    try {
      nativeSetItem.call(storage, normalizedKey, normalizedValue);
      if (isProtectedStorageKey(normalizedKey)) setCentralCachedValue(normalizedKey, normalizedValue);
    } catch (error) {
      if (recovery) discardUnchangedRecoveryArchive(recovery);
      if (isProtectedStorageKey(normalizedKey) && isStorageQuotaError(error)) {
        // Only a verified server acknowledgement may replace the read cache
        // without local durability. Preserve the previous native recovery copy.
        if (options.serverAcknowledged && setCentralCachedValue(normalizedKey, normalizedValue, {
          source: "central-acknowledgement", durable: false, serverBacked: true,
        })) return;
        const cachedInfo = getCentralCachedValueInfo(normalizedKey);
        if (previousNativeValue === null) {
          if (!(cachedInfo.serverBacked && cachedInfo.durable === false)) {
            removeCentralCachedValue(normalizedKey);
          }
          try {
            nativeRemoveItem?.call(storage, normalizedKey);
          } catch {}
        }
      }
      throw error;
    }
  }

  function cacheAcknowledgedValue(key, value) {
    if (!getStorage() || !nativeSetItem) throw new Error("Browser cache is unavailable.");
    rawSetItem(key, value, { serverAcknowledged: true });
  }

  function rawRemoveItem(key) {
    assertFullRead(String(key || ""));
    const storage = getStorage();
    if (!storage || !nativeRemoveItem) return;
    nativeRemoveItem.call(storage, key);
    if (isProtectedStorageKey(key)) removeCentralCachedValue(key);
  }

  function rawKey(index) {
    const storage = getStorage();
    if (!storage || !nativeKey) return null;
    return nativeKey.call(storage, index);
  }

  function collectRecoveryCopies() {
    const storage = getStorage(), copies = {};
    for (let index = 0; storage && index < storage.length; index += 1) {
      const key = rawKey(index);
      if (key?.startsWith(`${storageKey}:recovery:`)) copies[key] = nativeGetItem.call(storage, key);
    }
    return copies;
  }

  function archiveReadViewRecovery(key, view) {
    if (key !== "football-medical-team-v1" || !view.canEdit || !view.readScope || getCentralStateBridge()?.canAutoSyncKey?.(key) !== true) {
      throw new Error("This central view is read-only. The local recovery copy was retained.");
    }
    const storage = getStorage();
    const value = nativeGetItem.call(storage, key);
    const manifest = JSON.parse(nativeGetItem.call(storage, storageKey) || "{}");
    if (!manifest.entries || typeof manifest.entries !== "object") throw new Error("Local recovery metadata could not be verified.");
    const entry = manifest.entries[key] || {};
    const recoveryKey = `${storageKey}:recovery:${win.crypto.randomUUID()}`;
    // Never adopt this historical copy as a new actor's edit or automatic retry.
    const recovery = JSON.stringify({ key, value, entry, createdAt: getNow(), ownership: "unverified-recovery" });
    const markerKey = `${storageKey}:medical-recovery`;
    const previousMarker = nativeGetItem.call(storage, markerKey);
    const marker = JSON.stringify({ readScope: view.readScope, incompleteReplacement: true,
      generation: JSON.stringify([entry.hash || "", entry.writes || 0, entry.updatedAt || "", entry.deletedAt || ""]) });
    const archive = { key, value, entry, recoveryKey, recovery, markerKey, previousMarker, marker };
    try {
      nativeSetItem.call(storage, recoveryKey, recovery);
      if (nativeGetItem.call(storage, recoveryKey) !== recovery) throw new Error("Local recovery copy could not be verified.");
      nativeSetItem.call(storage, markerKey, marker);
      if (nativeGetItem.call(storage, markerKey) !== marker) throw new Error("Medical draft ownership could not be preserved.");
      if (nativeGetItem.call(storage, key) !== value ||
          JSON.stringify(readManifest().entries[key] || {}) !== JSON.stringify(entry)) {
        throw new Error("Local recovery changed. Retry your new edit after refreshing.");
      }
      return archive;
    } catch (error) {
      discardUnchangedRecoveryArchive(archive);
      throw error;
    }
  }

  function discardUnchangedRecoveryArchive(archive) {
    const storage = getStorage();
    // Remove only this unused archive, never a replacement or a newer local generation.
    if (nativeGetItem.call(storage, archive.key) !== archive.value ||
        JSON.stringify(readManifest().entries[archive.key] || {}) !== JSON.stringify(archive.entry)) return;
    try {
      if (nativeGetItem.call(storage, archive.markerKey) === archive.marker) {
        if (archive.previousMarker === null) nativeRemoveItem.call(storage, archive.markerKey);
        else nativeSetItem.call(storage, archive.markerKey, archive.previousMarker);
      }
      if (nativeGetItem.call(storage, archive.recoveryKey) === archive.recovery) nativeRemoveItem.call(storage, archive.recoveryKey);
    } catch { /* Retain the archive if its cleanup cannot be verified safely. */ }
  }

  function createManifest() {
    return {
      version: 1,
      createdAt: getNow(),
      updatedAt: "",
      lastSavedAt: "",
      lastSnapshotAt: "",
      lastExportAt: "",
      lastImportedAt: "",
      lastCentralSyncedAt: "",
      lastKey: "",
      lastError: "",
      lastSnapshotError: "",
      lastCentralError: "",
      persistentStorage: null,
      entries: {},
    };
  }

  function readManifest() {
    try {
      const raw = rawGetItem(storageKey);
      if (raw === null) return createManifest();
      const parsed = JSON.parse(raw);
      if (!parsed?.entries || typeof parsed.entries !== "object" || Array.isArray(parsed.entries)) manifestReadFailed = true;
      return {
        ...createManifest(),
        ...parsed,
        entries: parsed?.entries && typeof parsed.entries === "object" ? parsed.entries : {},
      };
    } catch {
      manifestReadFailed = true;
      return createManifest();
    }
  }

  function storageFailureKind(error) {
    return ["QuotaExceededError", "NS_ERROR_DOM_QUOTA_REACHED"].includes(error?.name) ||
      [22, 1014].includes(error?.code) ? "quota" : error?.name === "SecurityError" ? "storage" : "";
  }

  function writeManifest(manifest, onStorageFailure) {
    const normalizedManifest = {
      ...createManifest(),
      ...manifest,
      updatedAt: getNow(),
    };
    try {
      if (!getStorage() || !nativeSetItem) throw new Error("Data safety manifest storage is unavailable.");
      rawSetItem(storageKey, JSON.stringify(normalizedManifest));
      return true;
    } catch (error) {
      status.lastError = error?.message || "Data safety manifest could not be saved.";
      onStorageFailure?.(storageFailureKind(error) || "storage");
      return false;
    }
  }

  function mutateManifest(mutator, options) {
    if (options?.compareBeforeWrite) {
      const storage = getStorage();
      if (!nativeGetItem || !storage) return null;
      const raw = nativeGetItem.call(storage, storageKey);
      const draft = raw && JSON.parse(raw);
      if (!draft?.entries || !mutator(draft) || nativeGetItem.call(storage, storageKey) !== raw) return null;
      return writeManifest(draft, options.onStorageFailure) ? draft : null;
    }
    const manifest = readManifest();
    mutator(manifest);
    writeManifest(manifest);
    return manifest;
  }

  function getStorageLabel(key) {
    return storageLabels[key] || key.replace(/^football-/, "").replaceAll("-", " ");
  }

  function recordWrite(key, value, options = {}) {
    const normalizedKey = String(key || "");
    if (!isProtectedStorageKey(normalizedKey)) return;
    const textValue = String(value ?? "");
    const now = getNow();
    const previousIssue = saveIssues.capture(normalizedKey);
    let retainedBaseRevision;
    const writtenManifest = mutateManifest((manifest) => {
      const previousEntry = manifest.entries[normalizedKey] || {};
      if (previousEntry.pendingCentralSync && previousEntry.principalScope &&
          previousEntry.principalScope === getCentralStateBridge()?.getReadScope?.() &&
          !options.replacement && !win.__footballScienceCentralHydrating) {
        const revision = Number(previousEntry.pendingBaseRevision ?? previousEntry.serverRevision);
        retainedBaseRevision = Number.isInteger(revision) && revision >= 0 ? revision : 0;
      }
      if (!options.deferQueue) manifest.lastSavedAt = now;
      manifest.lastKey = normalizedKey;
      manifest.entries[normalizedKey] = {
        label: getStorageLabel(normalizedKey),
        updatedAt: now,
        size: textValue.length,
        hash: hashString(textValue),
        writes: Number(previousEntry.writes || 0) + 1,
        deletedAt: options.removed ? now : "",
        ...(!win.__footballScienceCentralHydrating && getCentralStateBridge()?.getReadScope?.()
          ? { principalScope: getCentralStateBridge().getReadScope() } : {}),
        ...(options.requirePersisted ? { pendingCentralSync: true,
          ...(options.deferQueue ? { localWritePrepared: true } : {}),
          pendingBaseRevision: retainedBaseRevision ?? Number(getCentralStateBridge()?.getStatus?.()?.metadata?.[normalizedKey]?.revision || 0),
          serverRevision: Number(previousEntry.serverRevision || 0),
        } : {}),
      };
    });
    if (options.requirePersisted && JSON.stringify(readManifest().entries[normalizedKey]) !==
        JSON.stringify(writtenManifest.entries[normalizedKey])) {
      // Do not overwrite a newer raw value to roll back. Both copies remain available for recovery.
      throw new Error(options.replacement
        ? "Medical edit was not queued: recovery metadata could not be saved. Both versions were retained."
        : "Edit was not queued: recovery metadata could not be saved.");
    }
    const queueOptions = { ...options, ...(retainedBaseRevision === undefined ? {} : { baseRevision: retainedBaseRevision }) };
    if (options.deferQueue) return { entry: writtenManifest.entries[normalizedKey], queueOptions };
    queueSnapshot(options.removed ? "after-remove" : "autosave");
    if (!getCentralStateWriteSuppressionKeys().has(normalizedKey)) {
      if (queueCentralStateWrite(normalizedKey, textValue, queueOptions) === false) {
        throw new Error("Edit remains local: pending sync metadata could not be saved.");
      }
    }
    saveIssues.resolve(previousIssue);
    queueStatusRefresh();
  }

  function writeProtectedValue(key, value, options, mutateRaw) {
    const previousIssue = saveIssues.capture(key);
    const storage = getStorage();
    const previousRaw = nativeGetItem.call(storage, key);
    const manifest = JSON.parse(nativeGetItem.call(storage, storageKey) || '{"entries":{}}');
    if (!manifest.entries || typeof manifest.entries !== "object" || Array.isArray(manifest.entries)) {
      throw new Error("Local save metadata could not be verified.");
    }
    const bridge = getCentralStateBridge();
    if (typeof bridge?.getReadScope === "function" && !bridge.getReadScope()) throw createCentralBackedStorageError();
    const previousEntry = manifest.entries[key];
    // Persist ownership and retry intent before any ordinary user cache mutation.
    const prepared = recordWrite(key, value, { ...options, requirePersisted: true, deferQueue: true });
    let result;
    try {
      result = mutateRaw();
    } catch (error) {
      if (nativeGetItem.call(storage, key) === previousRaw) mutateManifest((manifest) => {
        if (JSON.stringify(manifest.entries[key]) !== JSON.stringify(prepared.entry)) return;
        if (previousEntry) manifest.entries[key] = previousEntry;
        else delete manifest.entries[key];
      });
      throw error;
    }
    queueSnapshot(options.removed ? "after-remove" : "autosave");
    const { deferQueue, requirePersisted, ...queueOptions } = prepared.queueOptions;
    if (!getCentralStateWriteSuppressionKeys().has(key) && queueCentralStateWrite(key, value, queueOptions) === false) {
      throw new Error("Edit remains local: pending sync metadata could not be saved.");
    }
    saveIssues.resolve(previousIssue);
    queueStatusRefresh();
    return result;
  }

  function handleWriteError(key, error) {
    const message = error?.message || "Save failed.";
    const report = saveIssues.report(String(key || ""), message, storageFailureKind(error));
    recordIncident(win, report.scope, report.key, storageFailureKind(error) || "unverified");
    queueStatusRefresh();
    return report;
  }

  function projectBackupValue(key, value) {
    if (key !== homeTasksStorageKey || value === null) return value;
    return projectHomeTasksValue(value, win.platformAuthStore?.getCurrentUser?.()?.id);
  }

  function projectBackupStorage(storage) {
    if (Object.hasOwn(storage, homeTasksStorageKey)) {
      storage[homeTasksStorageKey] = projectBackupValue(homeTasksStorageKey, storage[homeTasksStorageKey]);
    }
    return storage;
  }

  function hasOlderReadCopy(key, value, cache) {
    return value !== null && cache.source === "central-hydration" && cache.serverBacked &&
      !cache.durable && value !== cache.value;
  }

  function collectStorageData() {
    const storage = getStorage();
    const data = {};
    if (!storage) return data;
    const keys = new Set(protectedStorageKeys);
    for (let index = 0; index < storage.length; index += 1) {
      const key = rawKey(index);
      if (isProtectedStorageKey(key)) keys.add(key);
    }
    keys.forEach((key) => {
      const value = isProtectedStorageKey(key)
        ? (nativeGetItem ? nativeGetItem.call(storage, key) : null)
        : rawGetItem(key);
      const cachedInfo = isProtectedStorageKey(key) ? getCentralCachedValueInfo(key) : {};
      // Native data retained after a quota failure belongs in recovery,
      // never in the set of current records that can be replayed.
      if (hasOlderReadCopy(key, value, cachedInfo)) return;
      if (value === null && cachedInfo?.value !== undefined && cachedInfo.durable !== true) {
        return;
      }
      if (value !== null) {
        data[key] = value;
      }
    });
    return data;
  }

  function createBackupEnvelope(reason = "manual") {
    const exported = reason === "manual" || reason === "manual-export";
    const storage = collectStorageData();
    const manifest = readManifest();
    if (exported) {
      const bridge = getCentralStateBridge();
      const scope = bridge?.getReadScope?.();
      for (const key of protectedStorageKeys) {
        if (!scope || Object.hasOwn(storage, key)) continue;
        const read = getCentralCachedValueInfo(key);
        const entry = manifest.entries[key];
        if (read.source === "central-read-budget" && read.serverBacked && read.readScope === scope &&
            typeof read.value === "string" && !entry?.pendingCentralSync && !entry?.localWritePrepared &&
            !entry?.deletedAt && (!entry?.principalScope || entry.principalScope === scope) &&
            bridge.canAutoSyncKey?.(key) === true && bridge.getStatus?.()?.metadata?.[key]?.revision > 0) {
          storage[key] = read.value;
        }
      }
      projectBackupStorage(storage);
    }
    const recoverySeparations = [...protectedStorageKeySet].filter((key) =>
      getCentralCachedValueInfo(key).source === "central-readonly-baseline" ||
      hasOlderReadCopy(key, nativeGetItem?.call(getStorage(), key) ?? null, getCentralCachedValueInfo(key)) ||
      (key === "football-medical-team-v1" && manifest.entries[key]?.pendingCentralSync));
    const recoveryState = Object.fromEntries(recoverySeparations.map((key) => {
      const value = nativeGetItem?.call(getStorage(), key) ?? null;
      return [key, {
        value: exported ? projectBackupValue(key, value) : value,
        entry: manifest.entries[key] || null,
        marker: key === "football-medical-team-v1" ? nativeGetItem?.call(getStorage(), `${storageKey}:medical-recovery`) ?? null : null,
      }];
    }));
    const entries = Object.entries(storage).map(([key, value]) => ({
      key,
      label: getStorageLabel(key),
      size: value.length,
      hash: hashString(value),
    }));
    return {
      schema: exportSchema,
      app: "Football Science",
      createdAt: getNow(),
      reason,
      source: win.location?.href,
      summary: {
        keyCount: entries.length,
        totalBytes: entries.reduce((total, entry) => total + entry.size, 0),
        entries,
      },
      storage,
      recoveryCopies: collectRecoveryCopies(),
      saveContext: {
        scope: getCentralStateBridge()?.getReadScope?.() || "",
        entries: Object.fromEntries(Object.entries(manifest.entries || {}).filter(([key]) => isProtectedStorageKey(key)).map(([key, entry]) => [key,
          entry && typeof entry === "object" && !Array.isArray(entry)
            ? Object.fromEntries(["principalScope", "pendingCentralSync", "pendingBaseRevision", "serverRevision", "writes", "hash", "updatedAt", "deletedAt", "localWritePrepared"]
              .filter(field => Object.hasOwn(entry, field)).map(field => [field, entry[field]]))
            : null,
        ])),
      },
      recoverySeparations,
      recoveryState,
    };
  }

  function waitForTransaction(transaction) {
    return new Promise((resolve, reject) => {
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error);
    });
  }

  const checkHistory = createAutomaticHistoryCheck({ snapshotStore: snapshotStoreName, latestStore: latestStoreName,
    maxSnapshots, schema: exportSchema, hashString });

  async function pruneSnapshots(database) {
    try {
      const result = await pruneAcknowledgedSnapshots(database, { snapshotStore: snapshotStoreName, latestStore: latestStoreName,
        maxSnapshots, schema: exportSchema, hashString });
      status.lastSnapshotRotation = result.limited ? 'limited' : 'complete';
      return result;
    } catch (error) { status.lastSnapshotRotation = 'failed'; throw error; }
  }

  // History diagnostics do not belong to the manifest that owns pending saves.
  function readSnapshotStatus() {
    const scope = getCentralStateBridge()?.getReadScope?.() || "";
    if (snapshotStatus?.scope === scope) return snapshotStatus;
    try {
      const saved = JSON.parse(rawGetItem(snapshotStatusKey) || "null");
      if (saved && saved.scope !== scope) return {};
      if (typeof saved?.lastSnapshotAt === "string" && typeof saved?.lastSnapshotError === "string") return saved;
    } catch { /* Unavailable diagnostics do not change save state. */ }
    return null;
  }

  function recordSnapshotStatus(scope, lastSnapshotAt, lastSnapshotError) {
    snapshotStatus = { scope, lastSnapshotAt, lastSnapshotError };
    Object.assign(status, { lastSnapshotAt, lastSnapshotError });
    try { rawSetItem(snapshotStatusKey, JSON.stringify(snapshotStatus)); }
    catch { /* Keep the status in this tab when storage is full. */ }
  }

  async function saveSnapshot(reason = "autosave") {
    return persistSnapshot(createBackupEnvelope(reason));
  }

  async function persistSnapshot(envelope, { restoreCheckpoint = false } = {}) {
    const epoch = historyAccountEpoch;
    const snapshot = { ...envelope, id: `${Date.now()}-${Math.random().toString(16).slice(2)}` };
    const current = () => epoch === historyAccountEpoch &&
      snapshot.saveContext.scope === (getCentralStateBridge()?.getReadScope?.() || "");
    try {
      // Only the optional extra history path changes. Compact errors must not
      // silently fall back after a possible commit or create duplicate history.
      const legacySave = async () => {
        if (!current()) throw new Error("History account changed.");
        const database = await openDatabase();
        const stored = await storeDistinctSnapshot(database, snapshotStoreName, latestStoreName, snapshot, { restoreCheckpoint });
        if (stored.written && current()) {
          const result = await checkHistory(database, snapshot, epoch, current);
          if (current()) status.lastSnapshotRotation = result;
        }
        return stored;
      };
      const retained = () => restoreCheckpoint ? null
        : findRetainedCompactSnapshot({ indexedDB: win.indexedDB, snapshot, current,
          allowedKeys: new Set(Object.keys(snapshot.storage).filter(isProtectedStorageKey)) });
      const stored = await withSnapshotHistoryLock(async () => (await retained()) || legacySave(),
        { locks: navigatorRef?.locks });
      if (!stored || (stored.status && stored.status !== "stored")) throw new Error("Snapshot archive did not confirm storage.");
      if (!current()) return false; // Never stamp a different account's manifest.
      // A cache copy is not acknowledgement of a failed user save. An in-memory
      // draft may be absent from it, including one created while this write awaited.
      recordSnapshotStatus(snapshot.saveContext.scope, stored.createdAt, "");
      queueStatusRefresh();
      return true;
    } catch (error) {
      if (!current()) return false;
      const message = error?.message || "Backup snapshot could not be saved.";
      recordSnapshotStatus(snapshot.saveContext.scope, readSnapshotStatus()?.lastSnapshotAt || "", message);
      queueStatusRefresh();
      return false;
    }
  }

  function queueSnapshot(reason = "autosave") {
    if (snapshotTimer) win.clearTimeout(snapshotTimer);
    snapshotTimer = win.setTimeout(() => {
      snapshotTimer = null;
      saveSnapshot(reason);
    }, 900);
  }

  function flushQueuedSnapshot(reason = "pagehide") {
    if (!snapshotTimer) return false;
    win.clearTimeout(snapshotTimer);
    snapshotTimer = null;
    saveSnapshot(reason);
    return true;
  }

  const initialIssues = new Set();
  let checkedMedicalIssue = "", checkingMedicalIssue = "";
  function medicalCacheNotice(manifest) {
    const bridge = getCentralStateBridge();
    const availability = bridge?.getMedicalReadAvailability?.();
    const issue = saveIssues.legacyMedicalQuota(manifest, Boolean(availability));
    if (!issue || !initialIssues.has(issue.id) || (!availability && !bridge?.isMedicalCacheFull?.())) return "";
    if (checkedMedicalIssue === issue.id) return availability || "full";
    if (!checkingMedicalIssue) {
      checkingMedicalIssue = issue.id;
      // No opening a clinical database, reading any records or acknowledging
      // a draft. With recovery storage present or unknown keep the warning.
      void (async () => {
        try {
          const databases = await win.indexedDB.databases();
          if (!databases.some(db => db.name === "football-science-medical-drafts-v1") &&
              saveIssues.legacyMedicalQuota(readManifest(), Boolean(availability))?.id === issue.id) {
            checkedMedicalIssue = issue.id;
            queueStatusRefresh();
          }
        } catch { /* Keep the original warning. */ }
        finally { checkingMedicalIssue = ""; }
      })();
    }
    return false;
  }

  // Only expose revision numbers to the account and team that own this draft.
  function scoutingConflict(manifest, centralStatus) {
    const key = "football-scouting-v1";
    const entry = manifest.entries?.[key];
    if (!entry?.pendingCentralSync || !entry.principalScope ||
        entry.principalScope !== getCentralStateBridge()?.getReadScope?.()) return null;
    const base = entry.pendingBaseRevision ?? entry.serverRevision;
    const latest = centralStatus?.metadata?.[key]?.revision;
    return Number.isSafeInteger(base) && base >= 0 && Number.isSafeInteger(latest) && latest > base
      ? { base, latest } : null;
  }

  function refreshStatus() {
    const allowed = Boolean(getHealthScope());
    renderStorageAccess(ui, allowed);
    if (!ui.dataSafetyStatus) return;
    const manifest = readManifest();
    const bridge = getCentralStateBridge();
    const owner = bridge?.getReadScope?.();
    const centralStatus = bridge?.getStatus?.() ?? {};
    const scoped = projectSaveStatusScope(manifest, centralStatus, owner);
    const error = saveIssues.error(manifest);
    if (error) void saveIssues.reconcileSessionCache(manifest, getCentralStateBridge(), queueStatusRefresh);
    const library = ["football-session-exercise-library-v1", "football-session-exercise-library-folders-v1"]
      .map(key => bridge?.getLibrarySaveState?.(key)).filter(Boolean);
    const libraryStorageUnknown = library.some(state => state.storageUnavailable);
    const libraryReadError = library.some(state => state.readError);
    const libraryReadDenied = library.some(state => state.readDenied);
    const libraryPending = library.some(state => state.pending);
    const libraryReview = library.some(state => state.pending && (state.conflict || state.conflicts?.length));
    const period = manifest.entries?.["football-periodization-v2"];
    // After a restart the previous 409 is no longer in memory. Only attribute a
    // newer revision to this user's own pending Period edit.
    const periodRevision = centralStatus.metadata?.["football-periodization-v2"]?.revision;
    const periodReview = owner && period?.principalScope === owner && period.pendingCentralSync &&
      ((centralStatus.periodReview?.scope === owner && centralStatus.periodReview.baseRevision === period.pendingBaseRevision) ||
       (centralStatus.lastFetchedScope === owner && String(manifest.lastCentralError).startsWith("Stale periodization data ") &&
        Number.isSafeInteger(period.pendingBaseRevision) && period.pendingBaseRevision >= 0 &&
        Number.isSafeInteger(periodRevision) && periodRevision > period.pendingBaseRevision));
    // The write queue persists this sentinel while waiting for hydration. It
    // is neither a failed request nor a receipt. Never classify API errors by text.
    const waiting = manifest.lastCentralError === "Central sync is loading.";
    const transferReview = bridge?.getTransferRoomReview?.();
    const syncError = centralStatus.lastError || transferReview ||
      centralStatus.lastWriteError || (!waiting && manifest.lastCentralError) || centralStatus.libraryStorageError ||
      (scoutingConflict(manifest, centralStatus) ? "Scouting has a newer team version. Open Storage health to review the sync status." : "");
    const centralError = syncError || (periodReview ? "Period has a newer team version. Review your local changes." : "") ||
      (libraryReview ? "Exercise Library has local changes to review. Open Storage health to review library saved versions." : "") ||
      (libraryReadError ? "The central library could not be verified. Existing copies were retained." : libraryReadDenied ? "Library access was denied. Retained edits have not been discarded." : libraryStorageUnknown ? "Library recovery storage cannot be checked. A confirmed central save is still valid." : "");
    const historyStatus = readSnapshotStatus();
    const snapshotWarning = (historyStatus ?? manifest).lastSnapshotError;
    const hasPendingCentralSync = libraryPending || scoped.pending;
    const isOffline = navigatorRef?.onLine === false;
    const cacheNotice = error && !centralError && !isOffline && !hasPendingCentralSync && medicalCacheNotice(manifest);
    const active = owner && win.platformAuthStore?.getCurrentUser?.()?.status === "active";
    const warn = !allowed && active;
    const review = active && libraryReview && bridge?.canReviewLibraryConflict?.() ? async event => {
      if (owner !== bridge.getReadScope() || !bridge.canReviewLibraryConflict()) return;
      const button = event.currentTarget;
      const opened = await bridge.reviewLibraryConflict();
      if (opened === false && owner === bridge.getReadScope() && button.isConnected) {
        button.textContent = "Library review unavailable. Try again";
      }
    } : null;
    if (ui.profileLibraryReview) {
      ui.profileLibraryReview.hidden = !review;
      ui.profileLibraryReview.onclick = review;
    }
    const localIssues = error && !cacheNotice ? saveIssues.summaries(manifest) : [];
    const diagnosis = diagnoseSaveWarning({
      localIssues, owner, centralStatus, libraryReadDenied, libraryStorageUnknown,
      review: periodReview || libraryReview, offline: isOffline, syncError,
    });
    // Reviews are a view of the journal. Only the library client can identify
    // an actual conflicting operation across refreshes, restarts and tabs.
    if (active && (libraryReadDenied || libraryStorageUnknown || libraryReadError))
      recordIncident(win, owner, "exercise-library",
        libraryReadDenied ? "denied" : libraryStorageUnknown ? "storage" : "unverified");
    if (active && periodReview) recordIncident(win, owner, "periodization", "conflict");
    renderSaveWarning(ui.platformSaveWarning, {
      diagnosis,
      toggle: ui.platformSaveWarningToggle,
      owner,
      save: Boolean(warn && error && !cacheNotice),
      saveKeys: warn ? localIssues.map(issue => issue.key) : [],
      sync: Boolean(warn && (syncError || libraryReadError || libraryReadDenied)),
      libraryReview: warn && libraryReview,
      review,
      periodReview: warn && periodReview,
      waiting: warn && waiting && scoped.ownedPending && !isOffline && !centralError && !error,
      offline: warn && isOffline && (libraryPending || scoped.ownedPending),
    });
    if (!allowed && ui.dataSafetyHealthButton) {
      ui.dataSafetyStatus.textContent = "";
      ui.dataSafetyStatus.removeAttribute("title");
      ui.dataSafetyStatus.classList.remove("is-error", "is-backed-up");
      return;
    }
    ui.dataSafetyStatus.classList.toggle("is-error", Boolean((error && !cacheNotice) || centralError));
    ui.dataSafetyStatus.classList.toggle(
      "is-backed-up",
      Boolean((scoped.savedAt || scoped.fetchedAt) && !isOffline && !hasPendingCentralSync && !error && !centralError)
    );
    if (centralError) {
      ui.dataSafetyStatus.textContent = "Sync needs attention";
      // Preserve the scoped, locally formatted review and the known revision
      // message. A generic diagnosis must not erase actionable conflict details.
      const knownConflict = diagnosis === "conflict" &&
        (centralError === transferReview || centralError === "Central app-state revision changed before save.");
      ui.dataSafetyStatus.title = diagnosis && diagnosis !== "offline" && !knownConflict ? supportDiagnoses[diagnosis] : centralError;
      return;
    }
    if (cacheNotice) {
      if (cacheNotice !== "full") {
        ui.dataSafetyStatus.textContent = cacheNotice === "local" ? "Medical · Check earlier save" : "Medical · Online only";
        ui.dataSafetyStatus.title = (cacheNotice === "local" ? "The current server copy is available locally." :
          "The current server copy stays in memory to leave room for edits.") +
          " An earlier local save could not be verified. Check any edits and see Storage health.";
        return;
      }
      ui.dataSafetyStatus.textContent = "Medical · Online only";
      ui.dataSafetyStatus.title = "Medical loaded from the server. The local copy could not be saved. Check Storage health for details.";
      return;
    }
    if (error) {
      const first = saveIssues.summaries(manifest)[0];
      if (first?.quota) {
        const label = getStorageLabel(first.key);
        ui.dataSafetyStatus.textContent = first.confirmedWriteAttempt ? `${label} · Save failed` : `${label} · Storage full`;
        ui.dataSafetyStatus.title = `The browser could not store a local copy of ${label}. If you edited it, keep that tab open and check your changes. Open Storage health for details.`;
        return;
      }
      ui.dataSafetyStatus.textContent = "Autosave needs attention";
      ui.dataSafetyStatus.title = error;
      return;
    }
    const centralSavedTime = formatDataSafetyTime(scoped.savedAt);
    const fetchedTime = formatDataSafetyTime(scoped.fetchedAt);
    const snapshotTime = owner && formatDataSafetyTime(historyStatus?.lastSnapshotAt);
    if (centralStatus.localDev) {
      ui.dataSafetyStatus.textContent = "Local dev cache";
      ui.dataSafetyStatus.title = "Localhost cache only.";
      return;
    }
    const lastChecked = fetchedTime ? `Last checked for updates ${fetchedTime}.` : "";
    if (isOffline) {
      ui.dataSafetyStatus.textContent = hasPendingCentralSync ? "Offline · Sync pending" : "Offline";
      const detail = hasPendingCentralSync ? "Waiting for server confirmation." : "Updates are unavailable while offline.";
      ui.dataSafetyStatus.title = [detail, lastChecked].filter(Boolean).join(" ");
      return;
    }
    if (hasPendingCentralSync) {
      const pendingTime = formatDataSafetyTime(scoped.pendingAt);
      ui.dataSafetyStatus.textContent = pendingTime ? `Sync pending ${pendingTime}` : "Sync pending";
      ui.dataSafetyStatus.title = "Waiting for central confirmation. Keep this page open if local saving has failed.";
      return;
    }
    if (centralSavedTime || fetchedTime) {
      ui.dataSafetyStatus.textContent = centralSavedTime ? `Saved ${centralSavedTime}` : `Last checked ${fetchedTime}`;
      ui.dataSafetyStatus.title = [
        centralSavedTime ? `Changes saved to server ${centralSavedTime}.` : "No pending changes.",
        lastChecked,
      ].filter(Boolean).join(" ");
      return;
    }
    if (snapshotTime) {
      ui.dataSafetyStatus.textContent = `Local snapshot ${snapshotTime}`;
      ui.dataSafetyStatus.title = "Browser cache snapshot exists.";
      return;
    }
    ui.dataSafetyStatus.textContent = "Sync ready";
    ui.dataSafetyStatus.title = snapshotWarning
      ? `Supabase sync is ready. Browser cache snapshot issue: ${snapshotWarning}`
      : "Sync starts after login.";
  }

  function queueStatusRefresh() {
    if (statusTimer) win.clearTimeout(statusTimer);
    statusTimer = win.setTimeout(() => {
      statusTimer = null;
      refreshStatus();
    }, 120);
  }

  function requestPersistentStorage() {
    if (!navigatorRef?.storage?.persist) return;
    navigatorRef.storage.persist().then((granted) => {
      mutateManifest((manifest) => {
        manifest.persistentStorage = Boolean(granted);
      });
      queueStatusRefresh();
    }).catch(() => {
      mutateManifest((manifest) => {
        manifest.persistentStorage = false;
      });
    });
  }

  async function exportBackup() {
    if (!canManageBackups()) return;
    try {
      const scope = getCentralStateBridge()?.getReadScope?.();
      const libraryRecovery = await getCentralStateBridge()?.exportLibraryRecovery?.();
      if (!canManageBackups()) return;
      if (scope !== getCentralStateBridge()?.getReadScope?.()) throw new Error("Account changed during export.");
      const backup = createBackupEnvelope("manual-export");
      if (libraryRecovery) backup.libraryRecovery = libraryRecovery;
      const backupText = JSON.stringify(backup, null, 2);
      const blob = new blobConstructor([backupText], { type: "application/json" });
      const url = urlApi.createObjectURL(blob);
      const datePart = new Date().toISOString().slice(0, 19).replaceAll(":", "-");
      const link = documentRef.createElement("a");
      link.href = url;
      link.download = `football-science-backup-${datePart}.json`;
      documentRef.body.appendChild(link);
      link.click();
      link.remove();
      win.setTimeout(() => urlApi.revokeObjectURL(url), 1000);
      mutateManifest((manifest) => {
        manifest.lastExportAt = backup.createdAt;
      });
      saveSnapshot("manual-export");
      refreshStatus();
    } catch (error) {
      const message = error?.message || "The backup could not be exported.";
      status.lastError = message;
      refreshStatus();
      win.alert?.(message);
    }
  }

  function getStorageFromBackup(backup) {
    if (!backup || typeof backup !== "object") return null;
    if (backup.schema === exportSchema && backup.storage && typeof backup.storage === "object") return backup.storage;
    if (backup.keys && typeof backup.keys === "object") return backup.keys;
    return null;
  }

  async function importBackupFile(file) {
    if (!file || !canManageBackups()) return;
    const scope = getCentralStateBridge()?.getReadScope?.() || "";
    const epoch = historyAccountEpoch;
    let backup;
    try {
      backup = JSON.parse(await file.text());
    } catch {
      win.alert?.("That file is not a valid Football Science backup.");
      return;
    }
    if (!canManageBackups() || epoch !== historyAccountEpoch) {
      win.alert?.("Backup not restored. Account, team or access changed.");
      return;
    }
    const storage = getStorageFromBackup(backup);
    if (backup?.libraryRecovery?.baselines?.length || backup?.libraryRecovery?.pending?.length || backup?.libraryRecovery?.recovery?.length || Object.keys(backup?.recoveryCopies || {}).length || backup?.recoverySeparations?.length || Object.keys(backup?.recoveryState || {}).length) {
      win.alert?.("Backup not restored. Archived recovery copies require explicit review and cannot be imported automatically. Use Storage health to review library backup files.");
      return;
    }
    const entries = Object.entries(storage || {}).filter(([key, value]) => isProtectedStorageKey(key) && typeof value === "string");
    if (!entries.length) {
      win.alert?.("That backup did not contain any restorable Football Science data.");
      return;
    }
    const rejectRestore = (message) => {
      win.alert?.(`Backup not restored. ${message}`);
      return false;
    };
    const sourceScopes = [backup.saveContext?.scope,
      ...entries.map(([key]) => backup.saveContext?.entries?.[key]?.principalScope)];
    if (sourceScopes.some((source) => source != null && source !== "" && source !== scope)) {
      rejectRestore("This file contains work from another account or team.");
      return;
    }
    const isCurrent = (bridge = getCentralStateBridge()) => epoch === historyAccountEpoch &&
      canManageBackups() &&
      (bridge?.getReadScope?.() || "") === scope && (Boolean(scope) || typeof bridge?.getReadScope !== "function");
    const canRestore = () => {
      const bridge = getCentralStateBridge();
      if (!isCurrent(bridge)) {
        return rejectRestore("Account or team changed or is unavailable. Start again in the intended account and team.");
      }
      if (entries.some(([key]) => getCentralCachedValueInfo(key).source === "central-readonly-baseline" || hasUnauthorizedMedicalRecovery(key))) {
        return rejectRestore("A local recovery copy needs review before replacing this central view.");
      }
      if (!canWriteCentralBackedCache() || (typeof bridge?.canAutoSyncKey === "function" &&
          entries.some(([key]) => bridge.canAutoSyncKey(key) !== true))) {
        return rejectRestore("Editing permission is not available for every item in this file.");
      }
      if (saveIssues.hasCurrent()) {
        return rejectRestore("Local work needs attention before this page can reload. Keep this page open and protect the work first.");
      }
      return true;
    };
    if (!canRestore()) return;
    const createdAt = backup.createdAt ? new Date(backup.createdAt).toLocaleString() : "unknown time";
    const confirmed = await confirmPlatformAction({
      eyebrow: "Data Safety",
      title: "Restore backup?",
      message: `Restore Football Science data from ${createdAt}?\n\nCurrent local data will be snapshotted first, then the page will reload.`,
      confirmLabel: "Restore",
      tone: "warning",
      win,
    });
    if (!confirmed || !canRestore()) return;
    try {
      const before = createBackupEnvelope("before-restore");
      if (!await persistSnapshot(before, { restoreCheckpoint: true })) {
        rejectRestore("The current local work could not be protected in a saved copy. Keep this page open and preserve your data.");
        return;
      }
      if (!canRestore()) return;
      if (!sameSnapshotContents(before, createBackupEnvelope("before-restore"))) {
        rejectRestore("Current work changed while the protective copy was being saved. Review it before trying again.");
        return;
      }
      entries.forEach(([key, value]) => {
        rawSetItem(key, value);
        recordWrite(key, value);
      });
      mutateManifest((manifest) => {
        manifest.lastImportedAt = getNow();
        manifest.lastError = "";
      });
      const restored = createBackupEnvelope("after-restore");
      const canReload = () => {
        if (!isCurrent() || saveIssues.hasCurrent()) return false;
        try { return sameSnapshotContents(restored, createBackupEnvelope("after-restore")); }
        catch { return false; }
      };
      const keepPageOpen = () => win.alert?.(
        "Backup restored. This page was kept open because the current work, account, or local recovery copy could not be verified. Review your work before reloading."
      );
      if (!await persistSnapshot(restored) || !canReload()) {
        keepPageOpen();
        return;
      }
      win.alert?.("Backup restored. The page will reload now.");
      win.setTimeout(() => {
        if (canReload()) win.location.reload();
        else keepPageOpen();
      }, 250);
    } catch (error) {
      const message = error?.message || "The backup could not be restored.";
      status.lastError = message;
      refreshStatus();
      win.alert?.(message);
    }
  }

  function migrateLegacyStorageKeys() {
    Object.entries(legacyStorageKeys).forEach(([currentKey, legacyKeys]) => {
      if (rawGetItem(currentKey) !== null) return;
      const legacyKey = legacyKeys.find((key) => rawGetItem(key) !== null);
      if (!legacyKey) return;
      const legacyValue = rawGetItem(legacyKey);
      try {
        rawSetItem(currentKey, legacyValue);
        recordWrite(currentKey, legacyValue);
        mutateManifest((manifest) => {
          manifest.entries[currentKey] = {
            ...(manifest.entries[currentKey] || {}),
            migratedFrom: legacyKey,
            migratedAt: getNow(),
          };
        });
      } catch (error) {
        handleWriteError(currentKey, error);
      }
    });
  }

  function install() {
    if (installed || typeof win === "undefined" || !storageConstructor) return;
    const storage = getStorage();
    if (!storage) return;
    nativeGetItem = storageConstructor.prototype.getItem;
    nativeSetItem = storageConstructor.prototype.setItem;
    nativeRemoveItem = storageConstructor.prototype.removeItem;
    nativeClear = storageConstructor.prototype.clear;
    nativeKey = storageConstructor.prototype.key;
    const existing = readManifest().localSaveIssues;
    if (Array.isArray(existing)) for (const issue of existing) if (issue?.id) initialIssues.add(issue.id);
    storageConstructor.prototype.getItem = function patchedDataSafetyGetItem(key) {
      const normalizedKey = String(key || "");
      if (this === storage && isProtectedStorageKey(normalizedKey)) {
        const cachedValue = getCentralCachedValue(normalizedKey);
        if (cachedValue !== null) return cachedValue;
      }
      return nativeGetItem.call(this, key);
    };
    storageConstructor.prototype.setItem = function patchedDataSafetySetItem(key, value) {
      const normalizedKey = String(key || "");
      if (this === storage) assertFullRead(normalizedKey);
      const normalizedValue = String(value ?? "");
      if (this !== storage || !isProtectedStorageKey(normalizedKey)) return nativeSetItem.call(this, key, value);
      // View normalization is not a new user edit and must not resurrect a pending deletion.
      if (isPendingDeletionReload(normalizedKey)) return;
      const readView = getCentralCachedValueInfo(normalizedKey);
      const separated = readView.source === "central-readonly-baseline";
      if (separated && !readView.canEdit) {
        throw new Error("This central view is read-only. The local recovery copy was retained.");
      }
      if (!canWriteCentralBackedCache()) {
        const error = createCentralBackedStorageError();
        handleWriteError(normalizedKey, error);
        throw error;
      }
      const previousValue = rawGetItem(normalizedKey);
      const previousPending = normalizedKey === "football-session-planner-v3" && Boolean(readManifest().entries?.[normalizedKey]?.pendingCentralSync);
      try {
        if (!separated && !win.__footballScienceCentralHydrating && previousValue !== normalizedValue) {
          return writeProtectedValue(normalizedKey, normalizedValue,
            journaledStorageKeySet.has(normalizedKey) || normalizedKey.startsWith("football-dashboard-")
              ? { previousValue, previousPending } : {},
            () => rawSetItem(normalizedKey, normalizedValue));
        }
        const result = rawSetItem(normalizedKey, normalizedValue, { explicitReadViewWrite: separated });
        // Applying a verified read is not a new edit or a receipt. Keep any
        // pending generation intact until its own successful write is confirmed.
        if (!win.__footballScienceCentralHydrating && (separated || previousValue !== normalizedValue)) recordWrite(normalizedKey, normalizedValue,
          separated ? { requirePersisted: true, replacement: true } : journaledStorageKeySet.has(normalizedKey) ? { previousValue, previousPending } : {});
        return result;
      } catch (error) {
        // The hydration caller handles a full cache by retaining its verified
        // server copy in memory. This exception is not a failed user edit.
        if (!(getCentralStateBridge()?.isCachingServerRead?.(normalizedKey) && isStorageQuotaError(error))) {
          handleWriteError(normalizedKey, error);
        }
        throw error;
      }
    };
    storageConstructor.prototype.removeItem = function patchedDataSafetyRemoveItem(key) {
      const normalizedKey = String(key || "");
      if (this === storage) assertFullRead(normalizedKey);
      if (this !== storage || !isProtectedStorageKey(normalizedKey)) return nativeRemoveItem.call(this, key);
      if (getCentralCachedValueInfo(normalizedKey).source === "central-readonly-baseline") {
        throw new Error("This central view is read-only. The local recovery copy was retained.");
      }
      if (!canWriteCentralBackedCache()) {
        const error = createCentralBackedStorageError();
        handleWriteError(normalizedKey, error);
        throw error;
      }
      const previousValue = rawGetItem(normalizedKey);
      if (previousValue !== null) saveSnapshot("before-remove");
      if (previousValue !== null && !win.__footballScienceCentralHydrating) {
        try {
          return writeProtectedValue(normalizedKey, "", { removed: true }, () => rawRemoveItem(normalizedKey));
        } catch (error) {
          handleWriteError(normalizedKey, error);
          throw error;
        }
      }
      const result = rawRemoveItem(normalizedKey);
      if (previousValue !== null) recordWrite(normalizedKey, "", { removed: true });
      return result;
    };
    storageConstructor.prototype.clear = function patchedDataSafetyClear() {
      if (this === storage && (readManifest().entries["football-medical-team-v1"]?.pendingCentralSync ||
          getCentralCachedValueInfo("football-medical-team-v1").source === "central-readonly-baseline")) {
        throw new Error("This central view is read-only. The local recovery copy was retained.");
      }
      if (this === storage && Object.keys(collectRecoveryCopies()).length) {
        throw new Error("Local recovery copies must be reviewed before clearing storage.");
      }
      const removedKeys = this === storage ? Object.keys(collectStorageData()) : [];
      if (removedKeys.some((key) => getCentralCachedValueInfo(key).source === "central-readonly-baseline")) {
        throw new Error("This central view is read-only. The local recovery copy was retained.");
      }
      if (this === storage && (removedKeys.length || Object.values(readManifest().entries).some((entry) => entry.pendingCentralSync))) {
        throw new Error("Protected data must be removed explicitly. Bulk storage clear cannot preserve pending sync safely.");
      }
      if (this === storage && removedKeys.length && !canWriteCentralBackedCache()) {
        const error = createCentralBackedStorageError();
        handleWriteError(removedKeys[0], error);
        throw error;
      }
      if (this === storage && Object.keys(collectStorageData()).length) saveSnapshot("before-clear");
      const result = nativeClear.call(this);
      if (this === storage) {
        removedKeys.forEach((key) => removeCentralCachedValue(key));
        mutateManifest((manifest) => {
          manifest.lastSavedAt = getNow();
          manifest.lastKey = "localStorage.clear";
          manifest.entries = {};
        });
        removedKeys.forEach((key) => queueCentralStateWrite(key, "", { removed: true }));
        queueStatusRefresh();
      }
      return result;
    };
    installed = true;
    win.addEventListener?.("footballscience:library-save-status", queueStatusRefresh);
    migrateLegacyStorageKeys();
    mutateManifest((manifest) => {
      manifest.lastSeenAt = getNow();
    });
    const reviewStorage = () => getHealthScope() && openStorageHealth({
      reviewStorage,
      hasSaveWarning: () => ui.dataSafetyStatus?.classList.contains("is-error"),
      getScoutingConflict: () => scoutingConflict(readManifest(), getCentralStateBridge()?.getStatus?.()),
      readScoutingForReview: () => getCentralStateBridge()?.readScoutingForReview?.(),
      applyReviewedScouting: async ({ scope, current, copy, id }) => {
        const { useArchivedTeamVersion } = await import("./scouting-review-resolution.mjs");
        const key = "football-scouting-v1";
        const result = await useArchivedTeamVersion({
          win, scope, current, copy, id, storageKey, hashString, bridge: getCentralStateBridge(),
          ready: () => getSnapshotReviewScope() === scope && deps.canReviewScoutingCache?.() === true &&
            !saveIssues.summaries().some(issue => issue.key === key),
          read: name => nativeGetItem.call(getStorage(), name),
          put: (name, value) => {
            if (name !== key && name !== storageKey) throw new Error("Unexpected cache key");
            nativeSetItem.call(getStorage(), name, value);
          },
        });
        if (result === "applied") {
          deps.onScoutingCacheChange?.();
          refreshStatus();
        }
        return result;
      },
      databaseName, snapshotStoreName,
      snapshotPolicy: { schema: exportSchema, hashString },
      getSnapshotRotation: () => status.lastSnapshotRotation,
      getTransferRoomReview: () => getCentralStateBridge()?.getTransferRoomReview?.(),
      getLibraryStorageMaintenance: () => getCentralStateBridge()?.getLibraryStorageMaintenance?.(),
      getBudgetedModules: () => protectedStorageKeys.filter(key => {
        const cache = getCentralCachedValueInfo(key);
        return cache.source === "central-read-budget" && cache.serverBacked && !cache.durable;
      }).map(getStorageLabel),
      getOnlineOnlyModules: () => protectedStorageKeys.filter(key => {
        const cache = getCentralCachedValueInfo(key);
        return (cache.source === "central-hydration" || (key === "football-medical-team-v1" &&
          cache.source === "central-acknowledgement")) && cache.serverBacked && !cache.durable;
      }).map(getStorageLabel),
      getLocalSaveReports: () => saveIssues.summaries().map(({ key, quota, confirmedWriteAttempt }) =>
        ({ label: getStorageLabel(key), quota, confirmedWriteAttempt })),
      getSessionWorkingCopy: () => getCentralStateBridge()?.getSessionWorkingCopy?.() || null,
      canReviewSessionWorkingCopy: () => Boolean(getSnapshotReviewScope()) && canEditSessionPlanner() === true,
      documentRef, navigatorRef, indexedDB: win.indexedDB, storage: {
        get length() { return getStorage()?.length || 0; },
        key: rawKey,
        getItem: (key) => nativeGetItem.call(getStorage(), key),
      },
      reviewLibrary: () => getCentralStateBridge()?.reviewLibraryRecovery?.(),
      protectedStorageKeys, getSnapshotActor: () => win.platformAuthStore?.getCurrentUser?.()?.id,
      getSnapshotScope: getSnapshotReviewScope,
      reviewSnapshots: async (closeHealth) => {
        const openingScope = getSnapshotReviewScope();
        let changed = false;
        const invalidateOpening = () => { changed = true; };
        win.addEventListener?.("platform:user-change", invalidateOpening);
        try {
          const { openSnapshotHistory } = await import("./snapshot-history-dialog.mjs");
          if (!openingScope || changed || getSnapshotReviewScope() !== openingScope) throw new Error("Snapshot review access changed.");
          if (!closeHealth()) return;
          return openSnapshotHistory({ win, documentRef, databaseName, storeName: snapshotStoreName,
            getScope: getSnapshotReviewScope, protectedStorageKeys, storageLabels,
            canPrepareRecoveryDraft: () => Boolean(getSnapshotReviewScope()) && canEditSessionPlanner() === true });
        } finally { win.removeEventListener?.("platform:user-change", invalidateOpening); }
      },
      storageLabels, storageKey,
    });
    win.addEventListener?.("platform:user-change", refreshStatus);
    win.addEventListener?.("online", queueStatusRefresh);
    win.addEventListener?.("offline", queueStatusRefresh);
    ui.dataSafetyHealthButton?.addEventListener("click", reviewStorage);
    requestPersistentStorage();
    queueSnapshot("startup");
    // Forecasting only measures browser totals. Neither startup nor any save
    // waits for this module, and it cannot start archiving.
    if (ui.dataSafetyHealthButton && win.document && databaseName === "football-science-data-safety-v1") {
      win.setTimeout(() => {
        import("./storage-forecast-monitor.mjs").then(({ monitorStorage }) => {
          monitorStorage({ win, review: reviewStorage, getScope: getHealthScope });
        }).catch(() => {});
      }, 12000);
    }
    // Background maintenance never participates in a save, auth or boot promise.
    if (databaseName === "football-science-data-safety-v1" && win.document && win.navigator?.locks?.request) {
      win.setTimeout(() => {
        import("./browser-auto-archive-schedule.mjs").then(({ scheduleAutoArchive }) => {
          scheduleAutoArchive({ win, getScope: getSnapshotReviewScope, epoch: () => historyAccountEpoch,
            quiet: () => !snapshotTimer && !win.__footballScienceCentralHydrating && !win.__footballScienceCentralReloading });
        }).catch(() => {});
      }, 60000);
    }
    refreshStatus();
    win.footballScienceDataSafety = {
      refreshStatus: queueStatusRefresh,
      verifyReadHistory: async (scope, candidates) => {
        const current = () => scope && getCentralStateBridge()?.getReadScope?.() === scope;
        if (!current()) return [];
        const { backedReadKeys } = await import("./verified-read-maintenance.mjs");
        const database = await openDatabase();
        const keys = await backedReadKeys({ database, scope, candidates,
          latestStore: latestStoreName, snapshotStore: snapshotStoreName });
        return current() ? keys : [];
      },
      reportSaveIssue: (key, message) => {
        if (!isProtectedStorageKey(key)) return;
        const report = handleWriteError(key, new Error(message));
        refreshStatus();
        // The Medical draft owner can retire only this report after verifying
        // the exact receipt. A later failure, even in another tab, survives.
        if (key === "football-medical-team-v1") return () => {
          const cache = getCentralCachedValueInfo(key);
          if (cache.source !== "central-acknowledgement" || !cache.serverBacked || cache.readScope !== report.scope) return;
          saveIssues.resolve(report);
          queueStatusRefresh();
        };
      },
      collect: () => projectBackupStorage(collectStorageData()),
      createBackup: createBackupEnvelope,
      exportBackup,
      importBackupFile,
      saveSnapshot,
    };
  }

  return {
    status,
    getCentralCachedValue,
    setCentralCachedValue,
    removeCentralCachedValue,
    getNow,
    isInternalStorageKey,
    isProtectedStorageKey,
    rawGetItem,
    rawSetItem,
    cacheAcknowledgedValue,
    rawRemoveItem,
    rawKey,
    createManifest,
    readManifest,
    writeManifest,
    mutateManifest,
    hashString,
    getStorageLabel,
    recordWrite,
    handleWriteError,
    collectStorageData,
    createBackupEnvelope,
    waitForTransaction,
    openDatabase,
    pruneSnapshots,
    saveSnapshot,
    queueSnapshot,
    flushQueuedSnapshot,
    refreshStatus,
    queueStatusRefresh,
    requestPersistentStorage,
    exportBackup,
    getStorageFromBackup,
    importBackupFile,
    migrateLegacyStorageKeys,
    install,
  };
}
