import { createMedicalWorkingDrafts } from "./medical-working-drafts.mjs";
import { mountMedicalDraftVerification } from "./medical-draft-verification.mjs";
import { createMedicalDraftStore } from "./medical-draft-store.mjs";
import { mountMedicalDraftRetry } from "./medical-draft-retry.mjs";
import { medicalRecoveryFailureMessage } from "./medical-recovery-failure.mjs";
import { renderRecoveryOverview, renderRecoveryGroup, renderRecoveryPreview } from "./medical-recovery-view.mjs";

// Historical rescue copies remain review-only. New opted-in copies can be retried
// explicitly through the strict central revision protocol; retirement is separate.
export function createMedicalDraftRecovery({ win = globalThis, key = "football-medical-team-v1", projectDisplay = value => value,
  canEdit = () => false, store = createMedicalDraftStore({ getIndexedDB: () => win.indexedDB }) } = {}) {
  const working = createMedicalWorkingDrafts();
  let host = null, generation = 0, renderGeneration = 0, notice = null, reviewScope = "";
  const openedCopies = new Set();
  let retryBusy = false;
  const copyKey = row => `${row.memoryOnly ? "working" : "saved"}:${row.id}`;
  const confirmed = row => Number.isSafeInteger(row.confirmedRevision) && row.confirmedRevision > 0;
  const earlierStatus = row => Number.isSafeInteger(row.statusUpdatedIn) && row.statusUpdatedIn > 0;
  const access = () => {
    const bridge = win.footballScienceCentralState;
    return canEdit() && bridge?.canAutoSyncKey?.(key) === true ? bridge.getReadScope?.() || "" : "";
  };
  const current = scope => Boolean(scope && access() === scope);
  const persist = async row => store.retain(row);
  const report = message => win.footballScienceDataSafety?.reportSaveIssue?.(key, message);
  const node = (tag, text) => {
    const element = win.document.createElement(tag);
    if (text !== undefined) element.textContent = text;
    return element;
  };

  function addCopy(container, row, scope) {
    const timestamp = new Date(row.createdAt).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "medium" });
    const label = row.memoryOnly ? "Unsaved in this tab from" : confirmed(row) ? "Saved centrally ·"
      : earlierStatus(row) ? "Earlier sync status ·" : "Copy from";
    const item = node("details"), title = node("summary", `${label} ${timestamp}`);
    item.className = row.memoryOnly ? "medical-recovery-copy is-unsaved" : "medical-recovery-copy";
    item.append(title); container.append(item);
    const selectionKey = copyKey(row);
    item.open = openedCopies.has(selectionKey);
    const activeItem = () => current(scope) && container === host && container.contains(item);
    const select = open => open ? openedCopies.add(selectionKey) : openedCopies.delete(selectionKey);
    // Record the click before a background refresh can detach the details node.
    title.addEventListener("click", () => { if (activeItem()) select(!item.open); });
    let loaded = false;
    item.addEventListener("toggle", async () => {
      if (!current(scope)) { host?.replaceChildren(); return; }
      if (!activeItem()) return;
      select(item.open);
      if (!item.open || loaded) return;
      loaded = true;
      try { if (!row.memoryOnly) row = await store.read(scope, row.id); } catch { row = null; }
      if (!current(scope) || !container.contains(item)) return;
      if (!row) {
        item.append(node("p", "This recovery copy could not be read. Keep unsaved work open and retry.")); return;
      }
      let state;
      try { state = JSON.parse(row.value); } catch { /* Preserve unreadable copies for export/recovery. */ }
      if (!state || typeof state !== "object") {
        item.append(node("p", "This recovery copy could not be displayed. Contact an administrator; the stored copy is preserved.")); return;
      }
      const content = node("div"), actions = node("div");
      content.className = "medical-recovery-body";
      actions.className = "medical-recovery-actions";
      const display = projectDisplay(state);
      const preview = renderRecoveryPreview(node, display);
      if (display !== state) preview.append(node("p", "Archived players are hidden. The protected recovery copy is complete."));
      actions.append(node("h5", row.memoryOnly ? "Protect this draft" : "Review this copy"), node("p", row.memoryOnly
        ? "This draft exists only in this tab and will be lost if it closes. Download it now or retry saving a recovery copy."
        : "This copy may differ from central work. Check it before making changes in Medical."));
      const full = node("details"); full.append(node("summary", display === state ? "All retained content" : "Visible content"));
      full.addEventListener("toggle", () => {
        if (!current(scope)) { host?.replaceChildren(); return; }
        if (full.open && full.childElementCount === 1) {
          const pre = node("pre", JSON.stringify(display, null, 2));
          full.append(pre);
        }
      });
      const download = node("button", "Download this recovery copy"); download.type = "button";
      download.addEventListener("click", () => {
        if (!current(scope)) { host?.replaceChildren(); return; }
        const url = win.URL.createObjectURL(new win.Blob([JSON.stringify({ type: "medical-recovery-copy", ...row })], { type: "application/json" }));
        const link = node("a"); link.href = url; link.download = `medical-recovery-${row.id}.json`;
        link.click(); win.setTimeout(() => win.URL.revokeObjectURL(url), 1000);
      });
      preview.append(full);
      content.append(actions, preview);
      item.append(content);
      if (row.memoryOnly) {
        const retry = node("button", "Retry saving recovery copy"); retry.type = "button";
        retry.addEventListener("click", () => {
          if (current(scope)) void persistRow(row, ++generation);
        });
        actions.append(download, retry);
        return;
      }
      const comparison = node("div");
      comparison.className = "medical-recovery-compare";
      actions.append(comparison, download);
      mountMedicalDraftRetry({ win, container: actions, copy: row, store,
        isCurrent: activeItem, getGeneration: () => generation,
        acquire: () => { if (retryBusy) return false; retryBusy = true; return true; },
        release: () => { retryBusy = false; },
        onConfirmed: message => {
          if (!current(scope)) return;
          notice = { scope, message }; void refresh();
          // Use the normal scoped read rules; never force over a newer pending edit.
          Promise.resolve(win.footballScienceCentralState?.hydrate?.({ fresh: true, keys: [key] })).catch(() => {});
        } });
      mountMedicalDraftVerification({ win, container: comparison, preview, copy: row, store, projectDisplay,
        isCurrent: () => current(scope) && host === container && container.contains(item),
        getGeneration: () => generation,
        onRemoved: () => {
          working.forgetDurable(row.id);
          generation++;
          notice = { scope, message: "One verified local recovery copy was removed. Central work and other copies are unchanged." };
          void refresh();
        } });
    });
  }

  async function refresh() {
    const target = host, epoch = ++renderGeneration, scope = access();
    if (reviewScope !== scope) { openedCopies.clear(); reviewScope = scope; }
    if (!target) return;
    target.replaceChildren(); target.hidden = true;
    if (!scope) return;
    let rows = [], unavailable = false;
    try { rows = await store.list(scope); } catch { unavailable = true; }
    if (epoch !== renderGeneration || target !== host || !current(scope)) return;
    const volatile = working.list(scope);
    const available = new Set([...volatile, ...rows].map(copyKey));
    for (const id of openedCopies) if (!available.has(id)) openedCopies.delete(id);
    const message = notice?.scope === scope ? notice.message : "";
    if (target.dataset.medicalRecoveryMode === "summary" && !volatile.length && !message && !unavailable &&
        rows.every(row => confirmed(row) || earlierStatus(row))) return;
    if (!rows.length && !volatile.length && !message && !unavailable) {
      if (target.dataset.medicalRecoveryMode === "full") {
        target.hidden = false;
        renderRecoveryOverview(node, target);
      }
      return;
    }
    target.hidden = false;
    if (target.dataset.medicalRecoveryMode === "summary") {
      const status = node("p", volatile.length
        ? "Unsaved Medical work remains in this tab. Keep it open and review Recovery."
        : unavailable ? "Recovery storage could not be checked. Review Recovery."
          : "Medical recovery needs review. Central saving is not confirmed by recovery copies.");
      status.setAttribute("role", "status");
      status.id = "medical-recovery-summary-status";
      const open = node("button", volatile.length ? "Unsaved work" : unavailable ? "Check recovery" : "Review recovery");
      open.type = "button";
      open.setAttribute("aria-label", "Open Recovery");
      open.setAttribute("aria-describedby", status.id);
      open.dataset.medicalOpsTab = "recovery";
      target.append(status, open);
      return;
    }
    renderRecoveryOverview(node, target, { message, unavailable, unsaved: volatile.length, saved: rows.length });
    if (volatile.length) target.append(renderRecoveryGroup(node, "Unsaved in this tab", volatile.length, true));
    for (const row of volatile) addCopy(target, row, scope);
    if (rows.length) target.append(renderRecoveryGroup(node, "Saved on this device", rows.length));
    for (const row of rows) addCopy(target, row, scope);
  }

  function retain(value, previousValue = null, expectedScope = access(), retryProtocol, retryRevision, quota) {
    const scope = access(), attempt = ++generation;
    if (!scope || expectedScope !== scope) return Promise.resolve(false);
    const metadata = win.footballScienceCentralState?.getStatus?.()?.metadata?.[key];
    const baseRevision = retryProtocol ? retryRevision : win.footballScienceCentralState?.isKeyHydrated?.(key) === true
      && Number.isInteger(metadata?.revision) && metadata.revision >= 0 ? metadata.revision : null;
    const row = working.capture({ scope, value, previousValue, baseRevision, observedRevision: metadata?.revision ?? null, retryProtocol });
    return persistRow(row, attempt, quota);
  }

  function persistRow(row, attempt, quota) {
    const { scope, value, previousValue, baseRevision, retryProtocol } = row;
    let resolveReport, createdId, confirmedRevision, statusOnly;
    const recordReceipt = () => {
      if (createdId && confirmedRevision && store.noteReceipt) {
        void store.noteReceipt(createdId, row, confirmedRevision, () => current(scope), statusOnly).then(refresh).catch(() => {});
      }
    };
    const setNotice = message => {
      if (attempt !== generation || !current(scope)) return;
      notice = { scope, message }; resolveReport = report(message); void refresh();
    };
    if (quota) {
      quota.id = row.id;
      quota.noteReceipt = (revision, earlier = false) => {
        confirmedRevision = revision;
        statusOnly = earlier;
        recordReceipt();
      };
      quota.current = () => attempt === generation && current(scope);
      quota.confirm = () => {
        if (!quota.current()) return;
        generation++; // A late IndexedDB callback cannot reinstate the warning.
        working.acknowledge(row);
        notice = null;
        if (typeof resolveReport === "function") resolveReport();
        void refresh();
      };
    }
    setNotice("Medical saving is not confirmed. Creating a recovery copy; keep this page open.");
    return persist({ scope, value, previousValue, baseRevision, retryProtocol,
      ...(quota ? { onCreated: id => { createdId = id; recordReceipt(); } } : {}),
    }).then(result => {
      working.committed(row, result);
      setNotice("A Medical recovery copy is saved on this device. Review it here; central saving is not confirmed by this copy.");
      return true;
    }, error => {
      setNotice(`The new Medical changes could not be saved on this device. ${medicalRecoveryFailureMessage(error)} Keep this page open. Older recovery copies are preserved.`);
      return false;
    });
  }

  function beginWrite() {
    // Any newer clinical save, including a successful ordinary write, supersedes
    // the status callback of an older rescue attempt. Copies remain untouched.
    working.beginEdit(access());
    generation++;
    if (notice) { notice = null; void refresh(); }
  }

  function mount(element) { host = element; void refresh(); }
  for (const event of ["platform:user-change", "footballscience:central-state-ready"]) {
    win.addEventListener?.(event, () => {
      if (event === "platform:user-change") { openedCopies.clear(); reviewScope = ""; }
      host?.replaceChildren(); void refresh();
    });
  }
  win.addEventListener?.("focus", () => { void refresh(); });
  win.addEventListener?.("beforeunload", event => {
    const scope = access();
    if (scope && working.list(scope).length) {
      event.preventDefault();
      event.returnValue = "";
    }
  });
  function readWorkingDraft(raw, scope) {
    if (!current(scope) || win.footballScienceCentralState?.getCachedValueInfo?.(key)?.source === "central-readonly-baseline") return undefined;
    return working.projectUnchangedBaseline(scope, raw, win.footballScienceCentralState?.getStatus?.()?.metadata?.[key]?.revision ?? null);
  }
  function retainForRetry(value, previousValue, scope, context, quota) {
    const verified = context?.scope === scope && typeof context?.value === "string" &&
      Number.isSafeInteger(context?.revision) && context.revision > 0;
    return verified ? retain(value, context.value, scope, "medical-recovery-retry-v1", context.revision, quota)
      : retain(value, previousValue, scope, undefined, undefined, quota);
  }
  return { retain, retainForRetry,
    mount, refresh, beginWrite, readWorkingDraft };
}
