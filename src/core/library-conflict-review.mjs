import { applyLibraryChange, isDeletedLibraryExercise, libraryRecords, sameLibraryEditAttempt } from "../modules/exercise-library/library-save-protocol.mjs";

// Only independent, conflicting edits are eligible. Never retire a normal
// offline write, a backup import, or one part of a dependent chain of edits.
function eligibleRows(rows, key, central, conflicts) {
  const counts = new Map(), groups = new Map();
  const pending = rows.filter(row => row.key === key);
  for (const row of pending) for (const { id } of row.change.records) {
    counts.set(id, (counts.get(id) || 0) + 1);
  }
  for (const row of pending) {
    if (row.imported || row.status === "review" || !conflicts.includes(row.change.id) || !row.change.records.length) continue;
    // All operations touching the first record must be in this group, and
    // every member must still be the same conflicting edit at confirmation.
    const signature = row.change.records[0].id;
    if (!groups.has(signature)) groups.set(signature, []);
    groups.get(signature).push(row);
  }
  return [...groups.values()].filter(copies => {
    const [row] = copies;
    if (row.change.records.some(record => counts.get(record.id) !== copies.length)) return false;
    return copies.every(copy => {
      if (!sameLibraryEditAttempt(row.change, copy.change)) return false;
      const result = applyLibraryChange(central.value, copy.change);
      return !result.ok && result.conflicts.length === copy.change.records.length;
    });
  });
}

function label(record) {
  if (!record) return "Not in the team library";
  if (isDeletedLibraryExercise(record)) return "Deleted exercise";
  return record.title || record.name || "Untitled";
}

export async function openLibraryConflictReview({ win, scope, current, keys, client, read }) {
  const doc = win.document;
  if (!current() || doc.querySelector("dialog[data-library-conflicts], dialog[data-library-save-review]")) return;
  const element = (tag, text = "") => {
    const node = doc.createElement(tag);
    node.textContent = text;
    if (tag === "button") node.type = "button";
    return node;
  };
  const dialog = element("dialog"), title = element("h2", "Exercise Library");
  dialog.dataset.libraryConflicts = "";
  dialog.setAttribute("aria-label", title.textContent);
  const status = element("p", "Checking the team version…"), list = element("div"), close = element("button", "Close");
  status.setAttribute("role", "status");
  close.onclick = () => dialog.close();
  dialog.append(title, status, list, close);
  doc.body.append(dialog);
  dialog.showModal();
  const active = () => dialog.open && current();
  const invalidate = () => { if (!current()) { list.replaceChildren(); dialog.close(); } };
  win.addEventListener("platform:user-change", invalidate);
  dialog.addEventListener("close", () => {
    win.removeEventListener("platform:user-change", invalidate);
    dialog.remove();
  }, { once: true });

  async function compare(key) {
    const central = await read(key);
    if (!active() || !central) return null;
    const view = await client.project(key, scope);
    if (!active() || !view || view.storageUnavailable || central.revision < view.revision) return null;
    const rows = await client.store.list(scope);
    if (!active()) return null;
    return { central, rows: eligibleRows(rows, key, central, view.conflicts) };
  }

  const unavailable = "Could not verify the team version. Keep this tab open and try again.";
  let busy = false;
  async function archive(copies, shown) {
    const [row] = copies;
    if (busy || !active()) return;
    busy = true;
    status.textContent = "Checking both versions…";
    try {
      const check = await compare(row.key);
      if (!active()) return;
      if (!check || check.central.value !== shown.value || check.central.revision !== shown.revision ||
          !check.rows.some(group => JSON.stringify(group) === JSON.stringify(copies))) {
        list.replaceChildren();
        status.textContent = "The versions changed or could not be verified. Reopen the review.";
        return;
      }
      // A 409 can arrive before this tab has loaded the revision which rejected it.
      const view = await client.observe(row.key, shown.value, shown.revision, scope);
      if (!active()) return;
      if (!view || view.revision !== shown.revision || !view.conflicts.includes(row.change.id)) throw new Error();
      const result = await client.resolvePending(row, "central", shown.value, { copies, active });
      if (!active()) return;
      if (!result.saved) throw new Error();
      list.replaceChildren();
      status.textContent = "Team version kept. The local edit was archived on this device." +
        (result.pending ? " Other changes are still pending." : "");
      close.focus();
    } catch {
      if (active()) status.textContent = "Could not confirm the local archive. Keep this tab open and check again.";
    } finally { busy = false; }
  }

  function show(copies, central, records) {
    const [row] = copies;
    const section = element("section"), count = row.change.records.length;
    const kind = row.key.includes("folders") ? "folder" : "exercise";
    section.append(element("strong", count + " " + kind + (count === 1 ? "" : "s") + " · " + new Date(row.createdAt).toLocaleString()));
    if (copies.length > 1) {
      const exact = copies.every(copy => JSON.stringify(copy.change.records) === JSON.stringify(row.change.records));
      section.append(element("p", copies.length + (exact ? " identical local copies." : " attempts with the same edit.") +
        " All will be archived together."));
    }
    for (const { id, after } of row.change.records) {
      section.append(element("p", "On this device · " + label(after)), element("p", "Team · " + label(records.get(id))));
    }
    const keep = element("button", "Keep team version");
    keep.onclick = () => {
      if (!active() || busy) return;
      const prompt = element("div"), confirm = element("button", "Archive local edit"), cancel = element("button", "Cancel");
      prompt.append(element("p", "Move this edit to the local archive? It will no longer sync. The team version stays unchanged."), cancel, confirm);
      keep.replaceWith(prompt);
      cancel.onclick = () => { if (!busy) { prompt.replaceWith(keep); keep.focus(); } };
      confirm.onclick = () => archive(copies, central);
      cancel.focus();
    };
    section.append(keep);
    list.append(section);
  }

  try {
    let additional = false;
    for (const key of keys) {
      const comparison = await compare(key);
      if (!active()) return;
      if (!comparison) { additional = true; continue; }
      const { central, rows } = comparison;
      const records = new Map(libraryRecords(central.value).map(record => [record.id, record]));
      for (const copies of rows) show(copies, central, records);
    }
    status.textContent = list.childElementCount ? "Your local edits differ from the team version. Close to decide later." :
      additional ? unavailable : "No single conflict can be resolved here. Ask your team admin to review the retained changes.";
  } catch { if (active()) { list.replaceChildren(); status.textContent = unavailable; } }
}
