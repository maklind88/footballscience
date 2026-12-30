import { videoAnalysisPhases } from "../constants/phases.js";
import { phaseForSubPhase } from "../services/footballLanguageService.js";
import { formatClipSourceRange } from "../timeline/timeline.clip-review.js";
import { playerHeaderIcon as icon } from "./playerHeaderIcons.js";

const prefixes = { IP: "In Possession", OP: "Out of Possession" };
const perPage = 50;

export function groupEvents(events, phases) {
  const groups = new Map();
  for (const event of events) {
    const { code, kind } = event;
    if (!groups.has(code)) {
      // Only infer explicit Sportscode prefixes. Preserve the entire original code on save.
      const match = /^(IP|OP)(?:\.\d+)*\s*\|\s*\S/i.exec(code);
      if (kind === "tag" && match && !phases.has(code)) phases.set(code, prefixes[match[1].toUpperCase()]);
      groups.set(code, { code, kind, items: [] });
    }
    groups.get(code).items.push(event);
  }
  return [...groups.values()];
}

export function eventImportRows(panel, { selected, phases, change, jump }) {
  const doc = panel.ownerDocument;
  const find = selector => panel.querySelector(selector);
  const list = find(".fs-event-rows"), toolbar = find(".fs-event-toolbar");
  const search = find("[type=search]"), master = find("[data-master]");
  const pageBar = find(".fs-event-pages"), previous = find("[data-prev]"), next = find("[data-next]");
  const views = [...panel.querySelectorAll("[data-view]")];
  const fallback = find("[name=tagPhase]");
  let page = 0, view, data, matches = [], visible = [], checks = [];
  const text = (className, value) => {
    const el = doc.createElement("span");
    el.className = "fs-event-" + className;
    el.textContent = value;
    return el;
  };
  function mark(box, items) {
    const count = items.reduce((sum, item) => sum + Number(selected.has(item.row)), 0);
    box.checked = count > 0 && count === items.length;
    box.indeterminate = count > 0 && count < items.length;
  }
  function toggle(items, checked) {
    for (const item of items) {
      if (checked) selected.add(item.row);
      else selected.delete(item.row);
    }
    sync();
    change();
  }
  function sync() {
    mark(master, visible);
    for (const { box, items } of checks) mark(box, items);
  }
  function phaseControl(group) {
    if (group.kind !== "tag") {
      return text("phase", group.kind === "phase" ? group.code : phaseForSubPhase(group.code));
    }
    const select = doc.createElement("select");
    select.setAttribute("aria-label", "Phase for " + group.code);
    select.add(new doc.defaultView.Option(fallback.value || "Choose phase", ""));
    for (const name of videoAnalysisPhases) select.add(new doc.defaultView.Option(name, name));
    select.value = phases.get(group.code) || "";
    select.className = "fs-event-phase";
    const update = () => { select.dataset.missing = String(!select.value && !fallback.value); };
    update();
    select.onchange = () => {
      phases.set(group.code, select.value);
      update();
      change();
    };
    return select;
  }
  function renderRow(item) {
    const line = doc.createElement("div");
    if (item.issue) {
      line.className = "fs-event-issue";
      line.textContent = `Row ${item.row}: ${item.issue}`;
      return line;
    }
    const grouped = view === "codes", items = grouped ? item.items : [item];
    const label = doc.createElement("label"), box = doc.createElement("input");
    box.type = "checkbox";
    box.setAttribute("aria-label", grouped ? "Select code " + item.code : `Select row ${item.row}: ${item.code}`);
    box.onchange = () => toggle(items, box.checked);
    checks.push({ box, items });
    const name = text("name", item.code);
    if (!grouped && item.players.length) name.append(text("players", item.players.join(", ")));
    label.append(box, name);
    line.append(label);
    if (grouped) {
      line.append(text("count", items.length), phaseControl(item));
    } else {
      const go = doc.createElement("button");
      go.type = "button";
      go.title = "Close preview and go to event";
      go.setAttribute("aria-label", go.title + ": " + item.code);
      go.innerHTML = icon("arrowUpRight");
      go.onclick = () => jump(item.start);
      line.append(text("range", formatClipSourceRange(item.start, item.end)), go);
    }
    return line;
  }
  function renderPage() {
    checks = [];
    const start = page * perPage, end = Math.min(start + perPage, matches.length);
    list.replaceChildren(...matches.slice(start, end).map(renderRow));
    if (!matches.length) list.append(text("empty", "No matching results"));
    list.scrollTop = 0;
    previous.disabled = !page;
    next.disabled = end === matches.length;
    pageBar.hidden = matches.length <= perPage;
    find("[data-page]").textContent = `${start + 1} - ${end} of ${matches.length}`;
    sync();
  }
  function filter() {
    page = 0;
    const query = search.value.trim().toLowerCase();
    matches = !query ? data[view] : data[view].filter(item =>
      [item.code, item.issue, ...(item.players || [])].join(" ").toLowerCase().includes(query));
    visible = view === "codes" ? matches.flatMap(group => group.items) : view === "events" ? matches : [];
    master.disabled = !visible.length;
    master.setAttribute("aria-label", query ? "Select all matching events" : "Select all");
    renderPage();
  }
  function switchView(key) {
    view = key;
    for (const button of views) button.setAttribute("aria-pressed", String(button.dataset.view === key));
    find(".fs-event-head").hidden = key === "issues";
    find("[data-title]").textContent = key === "codes" ? "Code" : "Event";
    find("[data-quantity]").textContent = key === "codes" ? "Events" : "Start & end";
    find("[data-phase]").textContent = key === "codes" ? "Phase" : "";
    find(".fs-event-table").dataset.mode = key;
    search.value = "";
    search.placeholder = key === "codes" ? "Search codes" : key === "issues" ? "Search issues" : "Search events or players";
    filter();
  }
  master.onchange = () => toggle(visible, master.checked);
  search.oninput = filter;
  previous.onclick = () => { page--; renderPage(); };
  next.onclick = () => { page++; renderPage(); };
  for (const button of views) button.onclick = () => switchView(button.dataset.view);
  return {
    renderPage,
    show({ events, issues }, codes) {
      data = { codes, events, issues };
      toolbar.hidden = !events.length && !issues.length;
      for (const button of views) {
        const count = data[button.dataset.view].length;
        button.hidden = !count;
        button.querySelector("span").textContent = count;
      }
      switchView(!events.length ? "issues" : events.length > 8 ? "codes" : "events");
    },
  };
}
