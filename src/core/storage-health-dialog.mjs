import { createStorageView } from "./storage-health-view.mjs";
import { collectStorageHealth } from "./storage-health-report.mjs";
import { mountHistoryControl } from "./storage-history-control.mjs";
import { mountStorageUpgradeGuide } from "./storage-upgrade-guide.mjs";

export async function openStorageHealth(options) {
  const { documentRef: doc } = options;
  if (!doc?.body || doc.querySelector("dialog[data-storage-health]")) return;
  const win = doc.defaultView;
  const getScope = () => win?.platformAuthStore?.getStorageHealthScope?.() || "";
  const scope = getScope();
  if (!scope) return;
  const actorId = scope && options.getSnapshotScope?.() === scope && options.getSnapshotActor?.();
  const access = actorId && options.protectedStorageKeys?.length
    ? { scope, actorId, allowedKeys: [...options.protectedStorageKeys] } : null;
  const returnFocus = doc.activeElement;
  const dialog = doc.createElement("dialog");
  dialog.dataset.storageHealth = "";
  dialog.setAttribute("aria-label", "Storage health");
  const view = createStorageView(doc, dialog);
  const { status, close, forecast, upgrade } = view;
  let invalidated = false;
  let disposeUpgradeGuide = () => {};
  let disposeAutoArchive = () => {};
  let stopHistory = () => {};
  const invalidate = () => {
    if (invalidated) return;
    invalidated = true;
    disposeAutoArchive();
    stopHistory();
    disposeUpgradeGuide();
    view.message("Account or team changed. Reopen this check.");
    if (getScope() !== scope) dialog.close();
  };
  const isCurrent = () => !invalidated && getScope() === scope &&
    (!access || (options.getSnapshotScope() === scope && options.getSnapshotActor() === actorId));
  function onUserChange(event) {
    // Token renewal and a fresh staff list can re-announce the same admin.
    // Require the live store object AND recheck the full actor/team/role scope.
    const user = event.detail?.user;
    if (dialog.open && dialog.hasAttribute("data-archive-review") && access &&
        user?.id === actorId && user.role === "admin" && user.status === "active" &&
        user === win.platformAuthStore?.getCurrentUser?.() && isCurrent()) return;
    invalidate();
  }
  win?.addEventListener('platform:user-change', onUserChange);
  const scopeTimer = win?.setInterval(() => { if (!isCurrent()) invalidate(); }, 250);
  doc.body.append(dialog);
  dialog.addEventListener("close", () => {
    disposeAutoArchive();
    stopHistory();
    disposeUpgradeGuide();
    win?.removeEventListener('platform:user-change', onUserChange); win?.clearInterval(scopeTimer);
    dialog.remove(); if (returnFocus?.isConnected) returnFocus.focus();
  }, { once: true });
  dialog.showModal();
  const report = await collectStorageHealth({ ...options, scope });
  if (!dialog.isConnected || !dialog.open) return;
  if (!isCurrent()) { invalidate(); return; }
  view.show();
  import("./storage-forecast-monitor.mjs").then(({ inspectForecast }) =>
    inspectForecast({ host: forecast, report, indexedDB: options.indexedDB,
      current: () => dialog.open && isCurrent(), review: scope && options.reviewStorage })
  ).catch(() => { if (dialog.open && isCurrent()) forecast.textContent = "Storage forecast unavailable."; });
  const paragraph = host => text => {
    const p = doc.createElement("p");
    p.textContent = text;
    host.append(p);
  };
  const warn = paragraph(view.alerts);
  const local = paragraph(view.local);
  const library = paragraph(view.library);
  const history = paragraph(view.databases);
  const size = value => value === null ? "Unavailable" : `${(value / 1024 / 1024).toFixed(2)} MiB`;
  if (scope && options.getSnapshotScope?.() === scope) {
    const current = () => dialog.open && isCurrent() && options.getSnapshotScope() === scope;
    const inspect = doc.createElement("button"), progress = doc.createElement("p");
    inspect.type = "button";
    inspect.textContent = "Inspect images and offline history";
    progress.setAttribute("aria-live", "polite");
    const tabs = doc.createElement("button"), notice = doc.createElement("p");
    tabs.type = "button";
    tabs.textContent = "Check open tabs";
    notice.setAttribute("aria-live", "polite");
    tabs.addEventListener("click", async () => {
      if (!current()) return;
      tabs.disabled = true;
      notice.textContent = "Checking open tabs…";
      try {
        const { explainWindowCheck } = await import("./browser-archive-controls.mjs");
        if (!current()) return;
        const hint = await explainWindowCheck(win);
        if (current()) notice.textContent = hint;
      } catch {
        if (current()) notice.textContent = "Could not check open tabs. Reopen Storage health and try again.";
      } finally { tabs.disabled = false; }
    });
    view.tool(tabs, "tabs", notice);
    view.tool(inspect, "images", progress);
    if (access && win?.navigator?.locks?.request && win.crypto?.subtle && win.CompressionStream && win.DecompressionStream) {
      const host = view.archive;
      import("./browser-auto-archive-ui.mjs").then(({ mountAutoArchive }) => {
        if (current()) disposeAutoArchive = mountAutoArchive({ win, scope, current, host });
      }).catch(() => { if (current()) host.textContent = "Automatic archiving unavailable."; });
    }
    inspect.addEventListener("click", async () => {
      if (!current()) return;
      dialog.setAttribute("data-archive-review", "");
      inspect.disabled = true;
      try {
        const { inspectArchive } = await import("./browser-archive-report.mjs");
        if (current()) await inspectArchive({ ...options, scope, current, progress });
      } catch {
        if (current()) progress.textContent = "Inspection incomplete. Reopen and try again. No copies were changed.";
      } finally { inspect.disabled = false; }
    });
  }
  if (report.pendingModules.length) warn(`Waiting for confirmation · ${report.pendingModules.join(", ")}`);
  const review = options.getTransferRoomReview?.();
  if (review) warn(review);
  const budgeted = options.getBudgetedModules?.() || [];
  const online = options.getOnlineOnlyModules?.() || [];
  if (budgeted.length || online.length) {
    const details = doc.createElement("details"), summary = doc.createElement("summary");
    summary.textContent = "Online access needed to reload " + [...budgeted, ...online].join(", ");
    details.append(summary);
    view.connection.append(details);
    const explain = paragraph(details);
    for (const label of budgeted) {
      explain(`${label} loaded from the server. This copy stays in memory to leave room for edits. Online access is needed to reload it.`);
    }
    for (const label of online) {
      explain(`${label} loaded from the server. The browser cache is full, so this copy is available online only.`);
    }
  }
  const localReports = options.getLocalSaveReports?.() || [];
  for (const { label, quota, confirmedWriteAttempt } of localReports) {
    if (!quota) warn(`${label} · Local save not confirmed.`);
    else if (confirmedWriteAttempt) warn(`${label} · A local save failed because browser storage was full.`);
    else warn(`${label} · An earlier copy did not fit in browser storage. The previous version did not distinguish a cache refresh from an edit.`);
  }
  if (localReports.length) {
    warn("If you edited one of these modules, keep that tab open and check your changes there. Loading a server copy does not confirm those edits.");
  }
  local(`Local browser storage: approximately ${size(report.approximateUtf16Bytes)} across ${report.entries} entries.`);
  const list = doc.createElement("ul");
  for (const row of report.modules) { const item = doc.createElement("li"); item.textContent = `${row.label}: ${size(row.approximateUtf16Bytes)}`; list.append(item); }
  view.local.append(list);
  const mirror = report.libraryMirror;
  if (["different", "invalid"].includes(mirror.status)) {
    warn("Exercise Library copies need review. Keep both copies and see Technical details.");
  }
  const mirrorText = { matching: "The local Exercise Library and its backup contain matching exercise payloads.",
    different: "The local Exercise Library and its backup contain different exercise payloads. Preserve both.",
    missing: "No complete legacy Exercise Library pair in localStorage. The active library uses separate storage.", invalid: "Exercise Library backup integrity could not be verified.",
    changed: "Exercise Library changed during this check. Reopen the check.", unavailable: "Exercise Library comparison unavailable." };
  const maintenance = options.getLibraryStorageMaintenance?.();
  if (maintenance?.status === "moved" && mirror.status === "missing") {
    library(`Moved ${size(maintenance.bytes)} of earlier Exercise Library copies to IndexedDB. Both originals are included in the library recovery export.`);
  } else {
    library(mirrorText[mirror.status]);
    if (maintenance?.status === "busy") {
      library("To move the earlier library copies, finish any edits and reopen Football Science in a single window with one tab.");
    } else if (maintenance?.status === "owner") {
      library("The server could not confirm all earlier exercises for this account. Both local copies were retained.");
    } else if (maintenance && maintenance.status !== "moved") {
      library("The earlier library copies were retained because a safe move could not be verified.");
    }
  }
  if (Number.isInteger(mirror.exerciseCount)) library(`Library: ${mirror.exerciseCount} exercises. Backup: ${mirror.backupExerciseCount} exercises.`);
  if (mirror.status !== "missing") library("These are legacy localStorage copies. Matching copies alone do not prove that the server has saved the library.");
  local(`Pending module markers for this account/team: ${report.pendingForCurrentScope ?? "Unavailable"}. This is not a count of individual edits or proof they are saved locally.`);
  const scouting = options.getScoutingConflict?.();
  if (!scouting && !review && !localReports.length && options.hasSaveWarning?.()) {
    warn("Saving or sync needs attention. Keep edited tabs open and check your changes before reloading.");
  }
  if (scouting) {
    warn(`Scouting needs review. A pending change is based on version ${scouting.base}. The team has reached version ${scouting.latest}. Keep this browser data until the changes have been compared.`);
    if (scope && options.getSnapshotScope?.() === scope && options.readScoutingForReview) {
      const button = doc.createElement("button"), review = doc.createElement("div");
      button.type = "button";
      button.textContent = "Compare Scouting versions";
      review.setAttribute("role", "status");
      view.alerts.append(button, review);
      const current = () => dialog.open && isCurrent() && options.getSnapshotScope() === scope;
      dialog.addEventListener("scouting-review-applied", event => {
        if (!current() || event.detail !== scouting.latest || options.getScoutingConflict?.()) return;
        stopHistory();
        disposeUpgradeGuide();
        view.message("Using Scouting version " + scouting.latest + " on this device. The draft was archived locally. No team data was changed.");
        close.focus();
      });
      button.addEventListener("click", async () => {
        if (!current() || button.disabled) return;
        button.disabled = true;
        review.textContent = "Checking both copies…";
        try {
          const { compareScoutingCopies } = await import("./scouting-review.mjs");
          if (current()) await compareScoutingCopies({ options, scope, scouting, current, review });
        } catch {
          if (current()) review.textContent = "Could not verify these copies. Keep this browser data and reopen Storage health.";
        } finally { button.disabled = false; }
      });
    }
  }
  if (scope && options.getSnapshotScope?.() === scope && options.readScoutingForReview) {
    const current = () => dialog.open && isCurrent() && options.getSnapshotScope() === scope;
    const copies = view.copies;
    const showSaved = async () => {
      const { showScoutingArchives } = await import("./scouting-review.mjs");
      if (current()) await showScoutingArchives({ options, scope, current, host: copies });
    };
    dialog.addEventListener("scouting-copy-saved", () => showSaved().catch(() => {}));
    showSaved().catch(() => {});
  }
  history(`Recovery copies in local browser storage: ${report.recoveryCopies}. The IndexedDB summary below counts stored rows, not individual recovery dates or confirmed conflicts.`);
  history("IndexedDB: approximate JSON sizes in the known Safety/Sessions, Library, Medical recovery, additional saved-copy and separate recovery-draft databases, across accounts on this browser. Binary payload bytes are counted separately without decoding. This is not physical disk usage or proof of central saving. Other databases and media are outside this check.");
  const rotation = options.getSnapshotRotation?.();
  if (rotation === "limited" || rotation === "failed") {
    warn("History rotation paused. All copies were kept. See Technical details.");
  }
  history(rotation === 'limited' ? 'The last history rotation on this page paused at the safety limit. No copies were removed by that attempt. Further saves skip this check until storage is reopened. History can still grow.'
    : rotation === 'preserved' ? 'The last history rotation on this page kept all copies. Automatic checks are read-only. Optional archiving runs separately. Both pending and confirmed versions stay in this browser.'
    : rotation === 'failed' ? 'The last history rotation on this page could not finish. All copies were kept.'
    : rotation === 'complete' ? 'The last history rotation on this page completed. Protected history can still grow.'
    : 'History rotation result is unavailable on this page. This inspection does not run rotation.');
  const inventory = doc.createElement("div");
  view.databases.append(inventory);
  function refresh() {
    const partial = report.partial || report.indexedDb.status !== "complete";
    view.history.dataset.partial = String(partial);
    status.textContent = partial ? "Storage check incomplete. Some information could not be read." : "Available storage information read. No data was changed.";
    inventory.replaceChildren();
    const add = text => { const p = doc.createElement("p"); p.textContent = text; inventory.append(p); };
    const inspectionLimits = { bytes: "size limit", records: "row limit", timeout: "time limit", "unknown-stores": "unsupported storage collections" };
    for (const database of report.indexedDb.databases) {
      add(`${database.label}: ${database.status === "absent" ? "Not present" : database.status === "unavailable" ? "Unavailable" : `${database.records} rows inspected of ${database.totalRecords ?? "an unknown number of"} stored rows, approximately ${size(database.approximateJsonUtf16Bytes)} inspected${database.status === "partial" ? " (incomplete scan)" : ""}`}.`);
      if (database.status === "partial") {
        const reason = inspectionLimits[database.stoppedBecause] || "unavailable storage";
        add(`Inspection stopped at ${reason} in part of this database. Sizes and categories below describe inspected rows only.`);
        if (database.unknownStores) add(`${database.unknownStores} unsupported collections were not inspected. Their contents and sizes are unknown.`);
        for (const store of database.stores) {
          const status = store.status === "complete" ? "All rows in this store inspected."
            : `Incomplete: ${inspectionLimits[store.stoppedBecause] || "unavailable storage"}.`;
          add(`${store.label}: ${store.totalRecords ?? "Unknown"} stored rows; ${store.scannedRecords} inspected. ${status}`);
        }
      }
      for (const group of database.groups) add(`${group.label}: ${group.records} rows, approximately ${size(group.approximateJsonUtf16Bytes)}.`);
      if (database.binaryBytes) add(`Binary payloads in inspected rows: ${size(database.binaryBytes)}. Excludes database/index overhead.`);
      for (const reason of database.protection) add(`${reason.label}: ${reason.records} snapshots, approximately ${size(reason.approximateJsonUtf16Bytes)}.`);
    }
    add('Each inspected snapshot has one primary retention explanation; several protections may apply. Acknowledged automatic history is not a deletion list. Unread snapshots remain unclassified, and later central saving does not prove an older pending version is archived centrally.');
    if (report.indexedDb.status !== "complete") add("IndexedDB inventory is incomplete. Unread data must not be treated as empty or safe to delete. Store totals do not identify pending edits, owners or conflicts.");
  }
  refresh();
  stopHistory = mountHistoryControl({ doc, content: view.history, status, report, refresh, access, schema: options.snapshotPolicy?.schema,
    current: () => dialog.open && inventory.isConnected && isCurrent() });
  history("Archived and recovery rows remain protected. These counts do not authorize cleanup or select a version to restore.");
  local(`Browser origin estimate: ${size(report.originUsageBytes)} used / ${size(report.originQuotaBytes)} quota. This is not the localStorage limit or its remaining space.`);
  local(`Persistent storage: ${report.persistent === null ? "Unavailable" : report.persistent ? "Granted" : "Not granted"}. This does not increase the localStorage limit.`);
  if (options.reviewSnapshots && options.getSnapshotScope?.()) {
    const review = doc.createElement("button"); review.type = "button"; review.textContent = "Review saved browser copies";
    review.addEventListener("click", async () => {
      if (!isCurrent()) { invalidate(); return; }
      review.disabled = true;
      try { await options.reviewSnapshots(() => {
        if (!dialog.isConnected || !isCurrent()) return false;
        dialog.close(); return true;
      }); }
      catch {
        if (dialog.isConnected) {
          if (!isCurrent()) { invalidate(); return; }
          warn("Saved-copy review could not open. Reconnect or reopen this check and try again. Your data is unchanged.");
          view.alerts.scrollIntoView({ block: "nearest" });
          review.disabled = false;
        }
      }
    }); view.tool(review, "copies");
  }
  if (options.reviewLibrary) {
    const review = doc.createElement("button"); review.type = "button"; review.textContent = "Review library saved versions";
    review.addEventListener("click", () => {
      if (!isCurrent()) return;
      dialog.close();
      options.reviewLibrary();
    });
    view.tool(review, "library");
  }
  local("If saving fails, keep the page open. Do not clear browser data while edits or local reviews are pending. Open Sessions local review to compare retained versions.");
  disposeUpgradeGuide = mountStorageUpgradeGuide({ doc, host: upgrade, getScope, isCurrent, report,
    getWorkingCopy: options.getSessionWorkingCopy, canReviewWorkingCopy: options.canReviewSessionWorkingCopy });
}
