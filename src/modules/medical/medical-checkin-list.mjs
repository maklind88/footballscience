import { playerAvatar } from "./medical-inbox-list.mjs";
import { checkinPeriod, summarizeCheckins } from "./medical-checkin-period.mjs";

const label = new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" });
const rangeLabel = (start, end) => label.formatRange(new Date(start + "T00:00Z"), new Date(end + "T00:00Z"));
const categories = { submitted: "Submitted", reported: "With symptoms", none: "No symptoms", missing: "No report" };

export function createCheckinList(doc, squad, { from, today }, { open, refresh, state = {} }) {
  const node = (tag, cls, text) => {
    const el = doc.createElement(tag);
    if (tag === "button") el.type = "button";
    if (cls) el.className = cls;
    if (text != null) el.textContent = text;
    return el;
  };
  function icon(cls, name, fn) {
    const btn = node("button", "ci-icon ci-" + cls);
    btn.setAttribute("aria-label", name);
    btn.title = name;
    btn.addEventListener("click", fn);
    return btn;
  }
  const element = node("div");
  const bar = node("div", "ci-bar");
  const title = node("div", "ci-title");
  const interval = node("small");
  title.append(node("h3", "", "Player check-ins"), interval);
  const modes = node("div", "ci-modes");
  modes.setAttribute("role", "group");
  modes.setAttribute("aria-label", "Check-in period");
  const pager = node("div", "ci-pager");
  const previous = icon("previous", "Previous period", () => choose(period.previous));
  const next = icon("next", "Next period", () => choose(period.next));
  const date = node("input");
  date.type = "date";
  date.min = from;
  date.max = today;
  date.setAttribute("aria-label", "Check-in date");
  date.addEventListener("change", () => choose(date.value));
  const reset = node("button", "ci-today", "Today");
  reset.addEventListener("click", () => choose(today));
  pager.append(previous, date, next, reset);
  for (const mode of ["Day", "Week", "Month"]) {
    const button = node("button", "", mode);
    button.addEventListener("click", () => { state.mode = mode; choose(state.date); });
    modes.append(button);
  }
  const collapse = icon("toggle", "Collapse check-ins", () => {
    state.collapsed = !state.collapsed;
    expand();
  });
  const actions = node("div", "ci-actions");
  actions.append(icon("refresh", "Refresh check-ins", refresh), collapse);
  bar.append(title, modes, pager, actions);
  const controls = node("div", "ci-controls");
  const search = node("input", "ci-search");
  search.type = "search";
  search.value = state.search || "";
  search.placeholder = "Search player";
  search.setAttribute("aria-label", "Search check-ins by player");
  search.addEventListener("input", () => { state.search = search.value; renderRows(); });
  const filters = node("div", "ci-filters");
  filters.setAttribute("role", "group");
  filters.setAttribute("aria-label", "Check-in filters");
  for (const [key, text] of Object.entries(categories)) {
    const btn = node("button", "ci-" + key);
    btn.dataset.count = key;
    btn.append(node("strong"), node("span", "", text));
    btn.addEventListener("click", () => { state.filter = state.filter === key ? "" : key; renderRows(); });
    filters.append(btn);
  }
  controls.append(filters, search);
  const table = node("div", "ci-table");
  const heading = node("div", "ci-row ci-head");
  const results = node("div");
  const byId = new Map();
  const matches = node("div", "ci-matches");
  matches.setAttribute("role", "status");
  table.append(heading, results);
  element.append(bar, controls, table, matches);
  let period, summary;
  function expand() {
    table.hidden = controls.hidden = matches.hidden = Boolean(state.collapsed);
    collapse.setAttribute("aria-expanded", String(!state.collapsed));
    collapse.title = state.collapsed ? "Expand check-ins" : "Collapse check-ins";
    collapse.setAttribute("aria-label", collapse.title);
  }
  function choose(value) {
    state.date = value && value >= from && value <= today ? value : state.date || today;
    date.value = state.date;
    state.mode ||= "Day";
    for (const button of modes.children) button.setAttribute("aria-pressed", String(state.mode === button.textContent));
    period = checkinPeriod(state.date, state.mode, from, today);
    previous.disabled = !period.previous;
    next.disabled = !period.next;
    reset.disabled = state.date === today;
    summary = summarizeCheckins(squad, period);
    const { counts } = summary;
    interval.textContent = rangeLabel(period.start, period.end) + " · " +
      (state.mode === "Day" ? summary.players.length + " players" : "Daily reports");
    for (const btn of filters.children) {
      const key = btn.dataset.count;
      btn.firstElementChild.textContent = counts[key] + (key === "submitted" ? "/" + counts.total : "");
    }
    if (!counts[state.filter]) state.filter = "";
    const titles = state.mode === "Day" ? ["Player", "Check-in", "Body area", "Intensity"]
      : ["Player", "Submitted", "Symptom days", "Peak intensity"];
    heading.replaceChildren(...titles.map(t => node("span", "", t)));
    renderRows();
  }
  function renderRows() {
    const term = search.value.trim().toLowerCase();
    const { filter } = state;
    for (const btn of filters.children) btn.setAttribute("aria-pressed", String(filter === btn.dataset.count));
    const rows = summary.players.filter(row => (!filter || row.stats[filter]) && row.playerName.toLowerCase().includes(term));
    const single = state.mode === "Day";
    results.replaceChildren();
    byId.clear();
    table.scrollTop = 0;
    for (const member of rows) {
      const { playerName, player, days, stats, regions, peak } = member;
      const row = node(stats.submitted ? "button" : "div", "ci-row ci-player");
      const identity = node("span", "ci-identity");
      identity.append(playerAvatar(doc, playerName, player), node("strong", "", playerName));
      const kind = stats.reported ? "reported" : stats.submitted ? "none" : "missing";
      const status = node("span", "ci-state ci-" + kind, single ? categories[kind] : stats.submitted + "/" + stats.total + " days");
      const region = regions.length ? regions[0] + (regions.length > 1 ? " +" + (regions.length - 1) : "") : "";
      const area = node("span", "ci-area", !stats.submitted ? "" : single ? region : stats.reported + (stats.reported === 1 ? " day" : " days")
        + (region ? " · " + region : ""));
      const intensity = node("span", "ci-peak", peak == null ? "" : peak + "/10");
      row.append(identity, status, area, intensity);
      if (stats.submitted) {
        byId.set(member.playerId, row);
        row.addEventListener("click", () => {
          const calendar = [];
          for (let day = period.end; day >= period.start && day >= member.since;
            day = new Date(Date.parse(day) - 86400000).toISOString().slice(0, 10)) {
            calendar.push(days.find(d => d.date === day) || { date: day, mode: "missing", symptoms: [] });
          }
          const first = ["none", "missing"].includes(filter) ? calendar.find(day => day.mode === filter) :
            days.find(day => day.symptoms.some(symptom => symptom.intensity === peak)) || days[0];
          open(member.source, row, calendar, first.date);
        });
      }
      results.append(row);
    }
    if (!rows.length) results.append(node("p", "ci-empty", "No matching players."));
    matches.textContent = rows.length + " of " + summary.players.length + " players";
    if (filter || term) {
      const clear = node("button", "ci-clear", "Clear filters");
      clear.addEventListener("click", () => {
        state.filter = search.value = state.search = "";
        renderRows();
        search.focus();
      });
      matches.append(clear);
    }
  }
  if (state.date < from || state.date > today) state.date = today;
  choose(state.date || today);
  expand();
  return { element, state, today, findPlayer: id => byId.get(id) };
}
