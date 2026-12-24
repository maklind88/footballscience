import { bodyMarkerPoint, bodyViews, preferredBodyView, regionNames } from "../wellness/body-map-regions.mjs";
import { reportDate, uuidPattern } from "./medical-wellness-body-report-model.mjs";
import { createBodyRotation } from "./medical-body-rotation.mjs";

const dateFormat = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const tierColors = ["low", "medium", "high"];
const emptyCounts = { players: 0, reports: 0 };
const frequency = ({ players, reports }) => players ?? reports;
const colorTier = (count) => count === 1 ? "low" : count <= 3 ? "medium" : "high";
const quantity = (number, singular) => `${number} ${singular}${number === 1 ? "" : "s"}`;
const countLabel = ({ players, reports }, player) => player
  ? quantity(reports, "report") : `${quantity(players, "player")} · ${quantity(reports, "report")}`;
const markerPoint = (view, region, counts) =>
  (counts?.lastView === view && counts?.lastPoint) || bodyMarkerPoint(view, region);

export function projectMedicalWellnessHeatmap(payload) {
  const { ok, from, through, regions } = payload ?? {};
  if (ok !== true || !reportDate(from) || !reportDate(through) || from > through
    || !Array.isArray(regions) || regions.length > Object.keys(regionNames).length) return null;

  const days = (Date.parse(through) - Date.parse(from)) / 86400000 + 1;
  const reported = new Map();
  for (const row of regions) {
    const { region, players, reports } = row ?? {};
    if (typeof region !== "string" || !Object.hasOwn(regionNames, region) || reported.has(region)
      || !Number.isSafeInteger(players) || players < 1 || !Number.isSafeInteger(reports)
      || reports < players || reports / players > days) return null;
    reported.set(region, { players, reports });
  }

  return { from, through, reported };
}

export function summarizeMedicalWellnessPlayerAreas(reports) {
  const areas = new Map();
  for (const { date, sensations } of reports) {
    const seen = new Set();
    for (const { region, view, point } of sensations) {
      if (seen.has(region)) continue;
      seen.add(region);
      const counts = areas.get(region) ?? { reports: 0 };
      counts.reports += 1;
      if (!counts.lastDate || date > counts.lastDate) {
        counts.lastDate = date;
        counts.lastView = view;
        if (point) counts.lastPoint = point;
        else delete counts.lastPoint;
      }
      areas.set(region, counts);
    }
  }
  return areas;
}

function comparisonGroups(reported) {
  const groups = new Map();
  for (const [region, counts] of reported) {
    const side = /^(left|right)-(.+)$/.exec(region);
    const key = side?.[2] ?? region;
    if (!groups.has(key)) {
      const label = side ? regionNames[region].slice(side[1].length + 1) : regionNames[region];
      groups.set(key, {
        label: label[0].toUpperCase() + label.slice(1),
        regions: side ? [`left-${key}`, `right-${key}`] : [key],
        peak: 0,
      });
    }
    const group = groups.get(key);
    group.peak = Math.max(group.peak, frequency(counts));
  }

  return [...groups.values()].sort((a, b) => b.peak - a.peak || a.label.localeCompare(b.label));
}

function node(document, tag, name, copy) {
  const element = document.createElement(tag);
  if (name) element.className = `medical-wellness-heatmap-${name}`;
  if (copy) element.textContent = copy;
  return element;
}

function button(document, name, copy, action) {
  const control = node(document, "button", name, copy);
  control.type = "button";
  control.addEventListener("click", action);
  return control;
}

function buildRegionList(document, reported, player, selectRegion) {
  const section = node(document, "section", "list-panel");
  section.append(node(document, "h3", "section-title", "Reported areas"));
  const list = node(document, "ul", "areas");
  const controls = new Map();

  for (const { label, regions } of comparisonGroups(reported)) {
    const item = node(document, "li", "area");
    const detail = node(document, "div", regions.length === 1 ? "area-center" : "area-sides");
    item.append(node(document, "h4", "area-label", label), detail);
    for (const region of regions) {
      const counts = reported.get(region) ?? emptyCounts;
      const isPaired = regions.length > 1;
      const sideLabel = region.startsWith("left-") ? "Left" : "Right";
      const entry = counts.reports
        ? button(document, "area-count", "", () => selectRegion(region))
        : node(document, "span", "area-count");
      if (isPaired) entry.append(node(document, "span", "area-side", sideLabel));
      entry.append(node(document, "span", "count-label", countLabel(counts, player)));
      if (counts.reports) {
        entry.dataset.heat = colorTier(frequency(counts));
        entry.setAttribute("aria-label", `${regionNames[region]}, ${countLabel(counts, player)}`);
        controls.set(region, entry);
      }
      detail.append(entry);
    }
    list.append(item);
  }

  section.append(list);
  return { section, controls };
}

function buildMap(document, reported, player, chooseView, rotatable) {
  const map = node(document, "section", "map-panel");
  const options = node(document, "div", "views");
  options.setAttribute("role", "group");
  options.setAttribute("aria-label", "Body view");
  const controls = new Map(Object.entries(bodyViews).map(([id, label]) => [
    id, button(document, "view-button", label, () => chooseView(id)),
  ]));
  options.append(...controls.values());

  const figure = node(document, "div", "figure");
  figure.setAttribute("aria-hidden", "true");
  let orient;
  if (rotatable) {
    orient = createBodyRotation(figure, "medical-wellness-heatmap-athlete", chooseView);
  } else {
    const image = node(document, "img", "athlete");
    image.alt = "";
    image.width = 344;
    image.height = 640;
    figure.append(image);
    orient = view => { image.src = `/assets/wellness/athlete-${view}.png`; };
  }
  const markers = node(document, "div", "markers");
  figure.append(markers);
  const orientation = node(document, "p", "orientation");
  orientation.setAttribute("aria-hidden", "true");

  const legend = node(document, "ul", "legend");
  const unit = player ? "report" : "player";
  legend.setAttribute("aria-label", `Map color scale by number of ${unit}s`);
  [quantity(1, unit), `2–3 ${unit}s`, `4+ ${unit}s`].forEach((label, index) => {
    const key = node(document, "li", "legend-item", label);
    key.dataset.heat = tierColors[index];
    legend.append(key);
  });
  const detail = node(document, "p", "map-detail");
  detail.setAttribute("role", "status");
  map.append(options, figure, orientation, legend, detail);

  let currentView;
  const entries = [...reported].sort(([, a], [, b]) => frequency(a) - frequency(b));
  return {
    map,
    update(view, selection) {
      for (const [id, control] of controls) control.setAttribute("aria-pressed", String(view === id));
      if (currentView !== view) {
        currentView = view;
        orient(view);
      }
      const visual = [];
      for (const [region, counts] of entries) {
        const point = markerPoint(view, region, counts);
        if (!point) continue;
        const marker = node(document, "span", "marker");
        marker.dataset.heat = colorTier(frequency(counts));
        marker.classList.toggle("is-selected", selection === region);
        marker.style.left = `${point.x * 100}%`;
        marker.style.top = `${point.y * 100}%`;
        visual.push(marker);
      }
      markers.replaceChildren(...visual);
      orientation.textContent = view === "front" ? "Player’s right · Player’s left"
        : view === "back" ? "Player’s left · Player’s right" : bodyViews[view];
      if (!selection) {
        detail.textContent = visual.length ? "Select an area in the list to locate it." : "No reports in this view.";
        return;
      }
      const counts = reported.get(selection);
      const summary = `${regionNames[selection]} · ${countLabel(counts, player)}`;
      detail.textContent = counts.lastDate ? `${summary} · Last reported ${dateFormat.format(new Date(counts.lastDate))}` : summary;
    },
  };
}

function buildHeatmap(document, reported, player = false, rotatable = true) {
  const locationView = (region) => {
    const counts = reported.get(region);
    return markerPoint(counts?.lastView, region, counts) ? counts.lastView : preferredBodyView(region);
  };
  const recent = player ? [...reported].sort(([, a], [, b]) => b.lastDate.localeCompare(a.lastDate))[0] : undefined;
  let selected = recent?.[0];
  let view = selected ? locationView(selected) : "front";
  const { map, update } = buildMap(document, reported, player, (next) => {
    view = next;
    if (!markerPoint(view, selected, reported.get(selected))) selected = undefined;
    render();
  }, rotatable);
  const { section, controls } = buildRegionList(document, reported, player, (region) => {
    selected = selected === region ? undefined : region;
    if (selected && !markerPoint(view, selected, reported.get(selected))) view = locationView(selected);
    render();
  });
  const layout = node(document, "div", "layout");
  layout.append(map, section);

  function render() {
    update(view, selected);
    for (const [region, control] of controls) control.setAttribute("aria-pressed", String(region === selected));
  }

  render();
  return layout;
}

export function createMedicalWellnessPlayerMap({ reports = [], document = globalThis.document, rotatable = false }) {
  const section = document.createElement("section");
  section.className = "medical-wellness-player-map";
  const reported = summarizeMedicalWellnessPlayerAreas(reports);
  section.append(node(document, "h3", "section-title", "Body map"));
  if (!reported.size) {
    section.append(node(document, "p", "description", "No body areas were reported in this selection."));
    return section;
  }
  section.append(node(document, "p", "description", "Markers use the most recent reported point when available. Reports are counted once per day per area."),
    buildHeatmap(document, reported, true, rotatable));
  return section;
}

export function createMedicalWellnessHeatmap({ load, document = globalThis.document }) {
  const element = document.createElement("dialog");
  element.className = "medical-wellness-heatmap";
  element.setAttribute("aria-label", "Squad wellness heatmap");
  const head = node(document, "header", "header");
  const heading = node(document, "div", "heading");
  const date = node(document, "p", "date");
  heading.append(node(document, "h2", "title", "Squad wellness heatmap"), date);
  const dismiss = button(document, "close", "Close", close);
  dismiss.autofocus = true;
  head.append(heading, dismiss);
  const body = node(document, "div", "body");
  element.append(head, body);

  let pending;
  function clear() {
    pending?.abort();
    pending = undefined;
    date.textContent = "";
    body.replaceChildren();
    body.removeAttribute("aria-busy");
    body.scrollTop = 0;
  }

  function close() {
    clear();
    if (element.open) element.close();
  }

  function status(copy, retry) {
    const panel = node(document, "div", "status");
    const message = node(document, "p", "status-message", copy);
    message.setAttribute("role", "status");
    panel.append(message);
    if (retry) panel.append(button(document, "retry", "Try again", retry));
    body.replaceChildren(panel);
  }

  function showResult({ from, through, reported }) {
    date.textContent = dateFormat.formatRange(new Date(from), new Date(through));
    if (!reported.size) {
      status("No body areas were reported during this period.");
      return;
    }
    const explanation = node(document, "p", "description",
      "Players are counted once per area. Reports are counted once per player, per day, per area.");
    body.replaceChildren(explanation, buildHeatmap(document, reported));
  }

  async function open(teamId) {
    if (!element.isConnected || typeof teamId !== "string" || !uuidPattern.test(teamId)) {
      close();
      return false;
    }
    clear();
    const controller = new AbortController();
    pending = controller;
    const isCurrent = () => pending === controller && element.isConnected && element.open;
    if (!element.open) element.showModal();
    dismiss.focus();
    status("Loading squad wellness reports…");
    body.setAttribute("aria-busy", "true");

    try {
      const payload = await load(teamId, { signal: controller.signal });
      if (!isCurrent()) return false;
      const result = projectMedicalWellnessHeatmap(payload);
      if (!result) throw new Error("Invalid wellness heatmap response");
      showResult(result);
      return true;
    } catch {
      if (isCurrent()) status("Couldn’t load the squad wellness heatmap.", () => open(teamId));
      return false;
    } finally {
      if (pending === controller) {
        pending = undefined;
        body.removeAttribute("aria-busy");
      }
    }
  }

  element.addEventListener("cancel", (event) => {
    event.preventDefault();
    close();
  });
  element.addEventListener("close", () => { if (!element.open) clear(); });
  return { element, open, close };
}
