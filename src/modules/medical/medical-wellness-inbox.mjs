import { reportDate } from "./medical-wellness-body-report-model.mjs";

const reasons = {
  new: "New sensation",
  increasing: "Increasing intensity",
  persistent: "Persistent discomfort",
  recurrent: "Recurring discomfort",
  "functional-limitation": "Functional limitation",
  "linked-injury": "Linked to an injury",
};

function node(doc, tag, text) {
  const el = doc.createElement(tag);
  if (text) el.textContent = text;
  return el;
}

const dayFormat = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const dayLabel = date => dayFormat.format(new Date(date + "T00:00:00Z"));

function reportButton(doc, entry, compact = false) {
  const button = node(doc, "button");
  button.type = "button";
  button.dataset.medicalReportDate = entry.date;
  button.dataset.medicalReportPlayer = entry.playerId;
  button.className = compact ? "medical-report-link" : "medical-inbox-entry";
  if (compact) {
    button.textContent = entry.due ? "Follow-up" : "New report";
    button.setAttribute("aria-label", button.textContent + " for " + entry.playerName + ", " + dayLabel(entry.date));
  } else {
    const identity = node(doc, "strong", entry.playerName);
    const day = node(doc, "time", dayLabel(entry.date));
    day.dateTime = entry.date;
    const detail = entry.due ? "Follow-up · " + dayLabel(entry.due) :
      entry.state === "acknowledged" ? "Acknowledged" : entry.tags.join(" · ") || "New report";
    button.append(identity, day, node(doc, "span", detail), node(doc, "b", entry.due ? "Follow up" : "Review"));
  }
  return button;
}

function groupRows(entries, today) {
  const groups = new Map(["Due now", "New reports", "Acknowledged", "Upcoming"].map(key => [key, []]));
  for (const item of entries) {
    if (item.due) groups.get(item.due <= today ? "Due now" : "Upcoming").push(item);
    else groups.get(item.state === "acknowledged" ? "Acknowledged" : "New reports").push(item);
  }
  for (const rows of groups.values()) {
    rows.sort((a,b) => a.due ? a.due.localeCompare(b.due) : b.date.localeCompare(a.date));
  }
  return groups;
}

export function createMedicalWellnessInbox({ document: doc, load, workspace, compact }) {
  const element = node(doc, "section");
  element.className = "medical-wellness-inbox";
  const status = node(doc, "p");
  status.setAttribute("role", "status");
  const list = node(doc, "div");
  const header = node(doc, "header");
  const refresh = node(doc, "button", "Refresh");
  refresh.type = "button";
  header.append(node(doc, "h3", "Player reports · Last 30 days"), refresh);
  element.append(header, status, list);
  let controller;
  let teamId;
  function clearIndicators() {
    workspace?.querySelectorAll(".medical-report-link, .medical-inbox-count").forEach(item => item.remove());
  }
  function close() {
    controller?.abort();
    controller = undefined;
    teamId = undefined;
    clearIndicators();
    list.replaceChildren();
    status.textContent = "";
  }

  function render(entries, today) {
    clearIndicators();
    const groups = groupRows(entries, today);
    const attention = [...groups.get("Due now"), ...groups.get("New reports")];
    const tab = workspace?.querySelector('.medical-ops-tabs-top [data-medical-ops-tab="signals"]');
    if (tab && attention.length) {
      const count = node(doc, "span", String(attention.length));
      count.className = "medical-inbox-count";
      count.setAttribute("aria-label", attention.length + " reports need attention");
      tab.append(count);
    }
    if (compact) {
      const byPlayer = new Map();
      for (const entry of attention) if (!byPlayer.has(entry.playerId)) byPlayer.set(entry.playerId, entry);
      workspace.querySelectorAll("[data-medical-roster-row]").forEach(row => {
        const entry = byPlayer.get(row.dataset.medicalRosterRow);
        if (entry) row.querySelector(".medical-roster-player-meta")?.append(reportButton(doc, entry, true));
      });
      return;
    }
    list.replaceChildren();
    for (const [title, items] of groups) {
      if (!items.length) continue;
      const label = node(doc, "h4", title + " · " + items.length);
      if (title === "Due now") label.className = "is-due";
      list.append(label, ...items.map(entry => reportButton(doc, entry)));
    }
    status.textContent = entries.length ? "" : "No open player reports.";
  }

  async function read() {
    controller?.abort();
    const request = controller = new AbortController();
    refresh.disabled = true;
    status.textContent = "Checking player reports…";
    try {
      const queue = [];
      const alerts = new Map();
      let today, offset = 0;
      do {
        const page = await load(teamId, offset, request.signal);
        if (request.signal.aborted || controller !== request) return;
        if (!page?.ok || !Array.isArray(page.entries) || page.entries.length > 84) throw Error();
        if (!offset) {
          if (!reportDate(page.today) || !Array.isArray(page.queue)) throw Error();
          today = page.today;
          queue.push(...page.queue);
        }
        for (const entry of page.entries) {
          if (Array.isArray(entry?.reasons)) alerts.set(entry.playerId + ":" + entry.date,
            [...new Set(entry.reasons.filter(key => Object.hasOwn(reasons,key)).map(key => reasons[key]))]);
        }
        if (page.nextOffset == null || compact) break;
        if (!Number.isInteger(page.nextOffset) || page.nextOffset <= offset || page.nextOffset > 500) throw Error();
        offset = page.nextOffset;
      } while (true);
      const rows = queue.map(row => {
        if (!reportDate(row?.date) || !row.playerName?.trim() || !row.playerId?.trim()
          || !["new", "acknowledged", "follow-up"].includes(row.state)
          || (row.state === "follow-up" && !reportDate(row.due))) throw Error();
        return { ...row, tags: alerts.get(row.playerId + ":" + row.date) || [] };
      });
      render(rows, today);
    } catch {
      if (controller !== request || request.signal.aborted) return;
      clearIndicators();
      list.replaceChildren();
      status.textContent = "Could not load player reports.";
    } finally {
      if (controller === request) refresh.disabled = false;
    }
  }
  refresh.addEventListener("click", read);
  return { element, open(id) { teamId = id; return read(); }, close };
}
