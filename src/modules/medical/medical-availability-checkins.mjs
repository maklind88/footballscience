import { regionNames } from "../wellness/body-map-regions.mjs";
import { bodyLabel } from "./medical-wellness-body-report-model.mjs";

const symptomLabel = item => regionNames[item.region] + " · " + item.intensity + "/10";

export function createAvailabilityCheckins(workspace, readDay) {
  const doc = workspace.ownerDocument;
  const overview = workspace.querySelector(".medical-position-overview");
  const date = overview?.dataset.rosterDate;
  // Reserve space before the request so the recommendation buttons stay put.
  overview?.classList.add("has-checkins");
  const cells = [];
  let expanded, signature;

  function node(tag, text = "") {
    const el = doc.createElement(tag);
    el.textContent = text;
    return el;
  }

  function collapse() {
    if (!expanded) return;
    expanded.controller.abort();
    expanded.trigger.setAttribute("aria-expanded", "false");
    expanded.trigger.removeAttribute("aria-controls");
    expanded.panel.remove();
    expanded = null;
  }

  function clear() {
    collapse();
    for (const cell of cells) cell.remove();
    cells.length = 0;
    signature = undefined;
  }

  function symptomRow(item) {
    const row = node("div");
    const fields = ["type", "status", "development"].filter(key => item[key]);
    row.append(node("strong", symptomLabel(item)), node("span",
      fields.map(key => bodyLabel(item[key], key)).join(" · ")));
    if (item.note) {
      const note = node("p");
      note.append(node("span", "Player note · "), item.note);
      row.append(note);
    }
    return row;
  }

  async function toggle(row, trigger, playerId) {
    const wasOpen = expanded?.trigger === trigger;
    collapse();
    if (wasOpen) return;
    const controller = new AbortController();
    const panel = node("section");
    panel.id = "medical-availability-detail";
    panel.className = "medical-availability-detail";
    const label = new Date(date + "T00:00:00Z").toLocaleDateString("en-GB",
      { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
    const status = node("p", "Loading report…");
    status.setAttribute("role", "status");
    panel.append(node("h3", "Medical check-in · " + label), status);
    row.after(panel);
    trigger.setAttribute("aria-expanded", "true");
    trigger.setAttribute("aria-controls", panel.id);
    expanded = { trigger, panel, controller };
    try {
      const report = await readDay(playerId, date, controller);
      if (!report || controller.signal.aborted) return;
      status.replaceWith(...report.sensations.sort((a,b) => b.intensity - a.intensity).map(symptomRow));
    } catch {
      if (controller.signal.aborted) return;
      status.textContent = "Could not load this report. ";
      const retry = node("button", "Try again");
      retry.type = "button";
      retry.addEventListener("click", () => {
        collapse();
        trigger.focus({ preventScroll: true });
        void toggle(row, trigger, playerId);
      });
      status.append(retry);
    }
  }

  function summary(row, member, day) {
    if (!member || member.since > date) return node("span");
    if (!day) return node("span", "No medical report");
    if (day.mode === "none") {
      const text = node("span", "No symptoms reported");
      text.className = "has-no-symptoms";
      return text;
    }
    const peak = day.symptoms.reduce((a, b) => b.intensity > a.intensity ? b : a);
    const extra = day.symptoms.length - 1;
    const label = node("span", symptomLabel(peak));
    const more = "+" + extra + (extra === 1 ? " symptom" : " symptoms");
    if (extra) label.append(node("small", more));
    const trigger = node("button");
    trigger.type = "button";
    trigger.append(label);
    trigger.setAttribute("aria-expanded", "false");
    trigger.setAttribute("aria-label", "Medical check-in for " + member.playerName + ", " + date + ", "
      + symptomLabel(peak) + (extra ? ", " + more : ""));
    trigger.addEventListener("click", event => {
      event.stopPropagation();
      void toggle(row, trigger, member.playerId);
    });
    return trigger;
  }

  function show(squad, { from, today }) {
    if (!date || date < from || date > today) return clear();
    const members = new Map(squad.map(member => [member.playerId, member]));
    const rows = [...overview.querySelectorAll("[data-medical-roster-row]")].map(row => {
      const member = members.get(row.dataset.medicalRosterRow);
      return { row, member, day: member?.days.find(item => item.date === date) };
    });
    if (!rows.some(({ member }) => member && member.since <= date)) return clear();
    // Refreshing another day must not collapse a report being read here.
    const key = JSON.stringify(rows.map(({ member, day }) => [member?.playerId, member?.since, day]));
    if (key === signature) return;
    clear();
    signature = key;
    for (const head of overview.querySelectorAll(".medical-roster-list-head")) {
      const title = node("span", "Medical check-in");
      head.lastElementChild.before(title);
      cells.push(title);
    }
    for (const { row, member, day } of rows) {
      const cell = summary(row, member, day);
      cell.classList.add("medical-availability-checkin");
      row.querySelector(".medical-roster-quick-cell").before(cell);
      cells.push(cell);
    }
  }

  return { show, clear };
}
