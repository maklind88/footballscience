import { historyLabel } from "./indexeddb-storage-health.mjs";

// An extended read can span gigabytes. Keep it opt-in, off the UI thread
// and scoped to this dialog. A stalled worker must never imply success.
export function mountHistoryControl({ doc, content, status, current, report, schema, refresh, access }) {
  const { databases } = report.indexedDb;
  const index = databases.findIndex(db => db.stores.some(store => store.label === historyLabel));
  const expected = databases[index];
  if (!expected || expected.unknownStores || !Number.isSafeInteger(expected.totalRecords) || !expected.totalRecords) return () => {};
  const complete = expected.status === "complete";
  const limited = expected.status === "partial" && ["bytes", "records", "timeout"].includes(expected.stoppedBecause);
  const snapshots = expected.stores.find(store => store.label === historyLabel);
  const compare = complete && access && snapshots.totalRecords;
  if (!limited && !compare) return () => {};

  const button = doc.createElement("button"), meter = doc.createElement("progress");
  const note = doc.createElement("p");
  button.type = "button";
  const action = complete ? "Compare saved history" : "Check all history";
  button.textContent = action;
  meter.hidden = true;
  meter.max = expected.totalRecords;
  meter.setAttribute("aria-label", "Safety and Sessions rows inspected");
  const otherwiseComplete = !report.partial && databases.every((db, i) =>
    i === index || ["complete", "absent"].includes(db.status));
  if (!complete && otherwiseComplete) {
    const { scannedRecords, totalRecords } = snapshots;
    status.textContent = scannedRecords < totalRecords
      ? `The quick check covered ${scannedRecords.toLocaleString("en-GB")} of ${totalRecords.toLocaleString("en-GB")} history records.`
      : "The quick check could not cover all storage records.";
  }
  const initial = status.textContent;
  note.textContent = complete
    ? "Compare copies for this team and account on this device."
    : "A full check can take a few minutes. It keeps every copy.";
  content.append(button, note, meter);

  let worker, timer;
  function stop() {
    clearTimeout(timer);
    worker?.terminate();
    worker = null;
    meter.hidden = true;
    button.textContent = action;
  }
  function incomplete() {
    stop();
    if (current()) {
      status.textContent = "Storage check incomplete. The saved rows changed or could not be read.";
      note.textContent = "No copies were changed by this check. Reopen Storage health to try again.";
    }
  }
  function watch() {
    clearTimeout(timer);
    timer = setTimeout(incomplete, 30000);
  }
  button.addEventListener("click", () => {
    if (!current()) return;
    if (worker) {
      stop();
      status.textContent = initial;
      note.textContent = "Full check stopped. See Technical details for the quick results. No copies were changed.";
      return;
    }
    try {
      const active = new doc.defaultView.Worker(new URL("./storage-history-worker.mjs", import.meta.url), { type: "module" });
      worker = active;
      button.textContent = "Stop check";
      status.textContent = "Checking saved history on this device…";
      note.textContent = "Keep this window open.";
      meter.value = 0;
      meter.hidden = false;
      watch();
      active.onerror = active.onmessageerror = () => { if (worker === active) incomplete(); };
      active.onmessage = async ({ data }) => {
        if (worker !== active) return;
        if (!current()) { stop(); return; }
        if (data.progress) {
          watch();
          meter.value = data.progress.records;
          note.textContent = `Safety and Sessions · ${meter.value} of ${meter.max} rows inspected`;
          return;
        }
        const result = data.report;
        const history = result?.stores?.find(store => store.label === historyLabel);
        if (!history || result.status !== "complete" || result.records !== expected.totalRecords ||
            result.totalRecords !== expected.totalRecords || result.unknownStores ||
            !result.stores.every(store => store.status === "complete" && store.scannedRecords === store.totalRecords)) {
          incomplete(); return;
        }
        stop();
        databases[index] = result;
        report.indexedDb.status = databases.every(db => ["complete", "absent"].includes(db.status)) ? "complete" : "partial";
        button.remove();
        meter.remove();
        note.textContent = `${historyLabel} · ${history.scannedRecords} of ${history.totalRecords} rows inspected. ` +
          "Each row reflects the time it was read. If you made edits during the check, reopen Storage health for the latest status.";
        refresh();
        if (access && current()) {
          try {
            const { showHistoryComparison } = await import("./history-comparison-view.mjs");
            if (current()) showHistoryComparison(doc, note, data.comparison, history.totalRecords);
          } catch {
            if (current()) note.append(" Comparison unavailable. All copies were kept.");
          }
        }
      };
      active.postMessage({ expected, schema, access });
    } catch { incomplete(); }
  });
  return stop;
}
