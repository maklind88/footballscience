import { migrateHistory } from "./browser-archive-migration.mjs";
import { createWindowProbe } from "./storage-maintenance-window.mjs";

// A failed exclusivity check can also mean the worker did not answer.
// Ask again for a local explanation only. Never retry a write from this probe.
export async function explainWindowCheck(win) {
  let hint = "";
  try {
    const probe = await createWindowProbe(win, (windows, embedded, label, background, labels) => {
      if (!windows) return;
      hint = "Other Football Science windows or tabs: " + (windows - embedded) + ". Embedded pages: " + embedded + ".";
      if (windows === 1 && label) hint += " Look for " + label + (background ? " in the background." : " in another window.");
      if (Array.isArray(labels) && labels.length) hint += " Look for " + labels.join(", ") + ".";
    }, { archiveHints: true });
    if (await probe()) return "Only this tab is open now. The archive checks again before every change.";
  } catch { /* Unknown client count must not imply another window exists. */ }
  return hint ? hint + " Save any edits before closing other pages." :
    "The browser could not confirm the window count. Reopen Storage health after the app finishes updating.";
}

function previewRecovery({ win, current, scope, progress, before }) {
  return new Promise((resolve, reject) => {
    const worker = new win.Worker(new URL("./browser-archive-preview-worker.mjs", import.meta.url), { type: "module" });
    let last = Date.now();
    const stop = result => {
      clearInterval(timer);
      worker.terminate();
      if (result) resolve(result);
      else reject(new Error("Local verification interrupted"));
    };
    const timer = setInterval(() => {
      if (!current() || Date.now() - last > 60000) stop();
    }, 250);
    worker.onerror = worker.onmessageerror = () => stop();
    worker.onmessage = ({ data }) => {
      if (!current()) { stop(); return; }
      last = Date.now();
      if (data.progress) progress(data.progress);
      else stop(data.result);
    };
    worker.postMessage({ scope, before });
  });
}

function describe(result, mode) {
  const preview = mode === "preview", expand = mode === "expand";
  const headings = {
    ownership: "The latest reference could not be confirmed for this account. No changes made.",
    busy: "History paused. One Football Science tab is required.",
    maintenance: "Other storage maintenance is running. Test recovery again when it finishes.",
    space: "Could not confirm enough space to expand all versions. No versions were changed.",
    restored: "Readback failed. The original version was restored and verified. Conversion stopped.",
    complete: preview ? "Recovery test finished." : expand ? "Original format restored." : "History check finished.",
  };
  const lines = [headings[result.status] || "Verification stopped. Keep browser data and reopen this check."];
  if (result.later !== undefined) lines.push(result.total + " selected · " + result.later +
    " outside the date range." + (preview && result.status === "complete"
      ? " Original size " + (result.originalBytes / 1048576).toFixed(2) + " MiB." : ""));
  if (preview) lines.push(result.rehearsed + " versions reconstructed exactly in memory · " +
    result.verified + " stored archives verified. No copies changed.");
  else if (result.scanned !== undefined) lines.push(result.migrated + (expand ? " expanded · " : " converted · ") +
    result.verified + " verified including earlier conversions.");
  if (preview && result.originals) {
    lines.push("Original format only on this device · " + result.exactOriginals + " of " + result.originals +
      " other backups reconstructed exactly. Access and ownership stay unchanged.");
    if (result.exactOriginals !== result.originals) lines.push("Some originals could not be verified. Keep browser data.");
  }
  if (!preview && result.scanned === undefined) return lines.join("\n");
  if (preview && result.recoveryDigest) {
    lines.push("Retained originals · " + (result.originalFormatBytes / 1048576).toFixed(2) + " MiB.");
    lines.push("Recovery SHA-256 · " + result.recoveryDigest);
    if (result.plan?.allowShared) lines.push("For this tested range you can leave other tabs open. " +
      "Reload older tabs before reviewing archived copies. A changed save reference stops conversion.");
  }
  if (!preview && !expand) lines.push(result.images + " embedded image occurrences · " + result.newImages + " new image blocks.");
  if (!expand) lines.push("Unchanged · " + result.pinned + " referenced, " + result.skipped +
    " outside scope or protected, " + result.unsupported + " unsupported.");
  if (!preview) lines.push("Run the inspection again for updated sizes.");
  return lines.join("\n");
}

export function mountMigration({ progress, current, scope, documentRef: doc }, report) {
  if (!report.standard && !report.archived) return;
  const host = doc.createElement("div"), detail = doc.createElement("p"), info = doc.createElement("p");
  host.dataset.archiveAction = "";
  progress.after(host);
  const inspect = progress.previousElementSibling;
  const buttons = [inspect];
  info.textContent = "Test recovery without changing any copies. Compact history shares identical module data and images " +
    "for this account and team on this device. Each version is checked before and after conversion. " +
    "Use one tab unless the tested range offers a separate option. Keep the current app to read compact copies. " +
    "Expanding pauses automatic archiving, needs extra space and keeps shared data. Neither action changes your current work.";
  detail.setAttribute("aria-live", "polite");
  detail.style.whiteSpace = "pre-line";
  detail.style.overflowWrap = "anywhere";
  const filter = doc.createElement("details"), title = doc.createElement("summary");
  title.textContent = "Limit archive by date";
  const label = doc.createElement("label"), date = doc.createElement("input");
  date.type = "datetime-local";
  label.append("Before (UTC) ", date);
  const note = doc.createElement("p");
  note.textContent = "Newer copies and the last save before this time stay in their original format. " +
    "Test recovery first. Only copies that match the test can be compacted. Clear the date to include all history.";
  filter.append(title, label, note);
  host.append(info, filter, detail);
  let plan = null;
  buttons.push(date);
  function action(label, mode) {
    const button = doc.createElement("button");
    button.type = "button";
    button.textContent = label;
    button.addEventListener("click", () => run(mode));
    buttons.push(button);
    host.append(button);
    return button;
  }
  action("Test exact recovery", "preview");
  const compact = action("Compact and verify local history", "compact");
  const shared = action("Compact tested copies with other tabs open", "shared");
  shared.hidden = true;
  const expand = action("Restore original storage format", "expand");
  expand.hidden = !report.ownArchives;
  const rangeActive = () => !!date.value || date.validity.badInput;
  function updateActions() {
    compact.disabled = rangeActive() && !plan;
    shared.hidden = !rangeActive() || !plan?.allowShared;
    expand.disabled = rangeActive();
    title.textContent = date.value ? "Before " + date.value.replace("T", " ") + " UTC" : "Limit archive by date";
  }
  date.addEventListener("input", () => {
    plan = null;
    detail.textContent = rangeActive() ? "Test exact recovery for this date range first." : "";
    updateActions();
  });
  async function run(mode) {
    if (!current() || inspect.disabled) return;
    const before = rangeActive() ? date.valueAsNumber : null;
    if (before !== null && (!Number.isSafeInteger(before) || before <= 0 || before > Date.now())) {
      detail.textContent = "Choose a past date and time in UTC.";
      return;
    }
    if (mode === "preview") plan = null;
    for (const button of buttons) button.disabled = true;
    detail.textContent = "Checking access to local history…";
    const options = { win: doc.defaultView, current, scope, before,
      progress: state => {
        if (!current()) return;
        detail.textContent = (state.sizing ? "Checking space " : "Checking history ") +
          state.scanned + " of " + state.total + ". Close to stop.";
      } };
    try {
      const result = mode === "preview" ? await previewRecovery(options)
        : await migrateHistory({ ...options, expand: mode === "expand", shared: mode === "shared", plan });
      if (!current()) return;
      if (mode === "preview") plan = result.plan || null;
      else if (result.status !== "busy") plan = null;
      const hint = result.status === "busy" ? await explainWindowCheck(doc.defaultView) : "";
      if (!current()) return;
      if ((mode === "compact" || mode === "shared") && result.verified) expand.hidden = false;
      if (mode === "expand" && result.status === "complete") expand.hidden = true;
      const usage = await doc.defaultView.navigator.storage?.estimate?.().catch(() => null);
      if (current()) detail.textContent = describe(result, mode) + (hint ? "\n" + hint : "") + (Number.isFinite(usage?.usage)
        ? "\nCurrent browser estimate · " + (usage.usage / 1048576).toFixed(2) + " MiB" : "");
    } catch {
      if (current()) detail.textContent = "History unavailable. Keep browser data and reopen this check.";
    } finally {
      for (const button of buttons) button.disabled = false;
      updateActions();
    }
  }
}
