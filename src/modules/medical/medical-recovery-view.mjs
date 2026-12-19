// Only render metadata until the scoped copy has been opened and read.
export function renderRecoveryOverview(node, target, { message = "", unavailable = false, unsaved = 0, saved = 0 } = {}) {
  const header = node("header");
  header.className = "medical-report-section-heading";
  const title = node("div");
  title.append(node("h3", "Recovery"));
  if (unsaved || saved) title.append(node("p", "Local copies do not confirm central saving."));
  header.append(title);
  target.append(header);
  if (message || unavailable) {
    const status = node("p", message);
    status.className = "medical-recovery-notice";
    status.setAttribute("role", "status");
    if (unavailable) {
      status.append(node("span", "Recovery storage could not be checked. Keep this page open; any working drafts shown below are not saved on this device."));
    }
    target.append(status);
  }
  if (!unsaved && !saved && !unavailable && !message) {
    const empty = node("p", "No recovery copies on this device.");
    empty.className = "medical-recovery-empty";
    target.append(empty);
  }
}

export function renderRecoveryGroup(node, label, count, urgent = false) {
  const heading = node("h4", label);
  heading.className = "medical-recovery-group";
  heading.append(node("span", String(count)));
  if (urgent) {
    heading.classList.add("is-urgent");
    heading.append(node("small", "Keep this tab open. These drafts will be lost if it closes."));
  }
  return heading;
}

export function renderRecoveryPreview(node, state) {
  const players = new Map((Array.isArray(state.players) ? state.players : []).filter(Boolean).map(player => [player.id, player.name]));
  const records = (Array.isArray(state.records) ? state.records : []).filter(Boolean);
  const preview = node("div");
  preview.className = "medical-recovery-preview";
  preview.append(node("h5", "Recommendations"));
  if (!records.length) {
    preview.append(node("p", "No recommendations in this copy."));
    return preview;
  }
  const table = node("table"), heading = node("tr");
  const labels = ["Date", "Player", "Participation", "Comment"];
  for (const label of labels) heading.append(node("th", label));
  const head = node("thead"), body = node("tbody");
  head.append(heading);
  table.append(head, body);
  for (const record of records.slice(0, 200)) {
    const tr = node("tr");
    const values = [record.date, players.get(record.playerId) || record.playerId,
      record.participation === undefined ? "" : `${record.participation}%`, record.comment || record.coachComment || ""];
    values.forEach((value, index) => {
      const cell = node("td", String(value ?? ""));
      cell.dataset.label = labels[index];
      tr.append(cell);
    });
    body.append(tr);
  }
  const scroll = node("div");
  scroll.className = "medical-recovery-scroll";
  scroll.tabIndex = 0;
  scroll.setAttribute("role", "region");
  scroll.setAttribute("aria-label", "Recommendations in this copy");
  scroll.append(table);
  preview.append(scroll);
  if (records.length > 200) preview.append(node("p", `Showing 200 of ${records.length}. All retained content and the download include the complete copy.`));
  return preview;
}
