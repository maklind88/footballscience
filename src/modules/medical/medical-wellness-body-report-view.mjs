import { availableBodyFilters, bodyLabel, dailyIntensity, filterMedicalReports } from "./medical-wellness-body-report-model.mjs";

import { createMedicalWellnessPlayerMap } from "./medical-wellness-heatmap.mjs";
import { createMedicalDayMap } from "./medical-wellness-day-map.mjs";

const dateFormat = new Intl.DateTimeFormat("en-GB", {
  day: "numeric", month: "short", year: "numeric", timeZone: "UTC",
});
const shortDateFormat = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const asUtcDate = (date) => new Date(`${date}T00:00:00Z`);

function node(doc, tag, className, text) {
  const element = doc.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function dayLabel(doc, date, formatter = dateFormat) {
  const time = node(doc, "time", "", formatter.format(asUtcDate(date)));
  time.dateTime = date;
  return time;
}

function labelledControl(doc, text, control) {
  const label = node(doc, "label", "medical-wellness-field");
  label.append(node(doc, "span", "", text), control);
  return label;
}

function options(doc, values, everyLabel) {
  const select = node(doc, "select");
  for (const [value, label] of [["", everyLabel], ...values]) {
    const option = node(doc, "option", "", label);
    option.value = value;
    select.append(option);
  }
  return select;
}

function dateInput(doc, min, max) {
  const input = node(doc, "input");
  input.type = "date";
  input.min = min;
  input.max = max;
  return input;
}

function filterPanel(doc, reports) {
  const filterBar = node(doc, "div", "medical-wellness-filters");
  filterBar.setAttribute("role", "group");
  filterBar.setAttribute("aria-label", "Filter body reports");
  const choices = availableBodyFilters(reports);
  const fields = {
    region: options(doc, choices.region.map((code) => [code, bodyLabel(code)]), "All regions"),
    from: dateInput(doc, reports.at(-1).date, reports[0].date),
    through: dateInput(doc, reports.at(-1).date, reports[0].date),
    type: options(doc, choices.type.map((code) => [code, bodyLabel(code)]), "All symptoms"),
    change: options(doc, [
      ["new", "New"], ["worse", "Worse"], ["same", "Same"], ["better", "Better"], ["recurrent", "Recurrent"],
      ["ongoing", "Ongoing"], ["resolved", "Resolved"],
    ], "All reports"),
    minimum: options(doc, Array.from({ length: 10 }, (_, index) => [String(index + 1), `${index + 1} / 10 and above`]), "Any intensity"),
  };
  const labels = { region: "Body region", from: "From", through: "Through", type: "Symptom",
    change: "Reported change", minimum: "Minimum intensity" };
  for (const [key, control] of Object.entries(fields)) filterBar.append(labelledControl(doc, labels[key], control));
  const reset = node(doc, "button", "medical-wellness-reset", "Clear filters");
  reset.type = "button";
  reset.hidden = true;
  filterBar.append(reset);
  return { filterBar, fields, reset };
}

function button(doc, name, label) {
  const control = node(doc, "button", name, label);
  control.type = "button";
  return control;
}

function sensationDetails(doc, sensation, index, locate) {
  const item = node(doc, "li", "medical-wellness-sensation");
  const head = button(doc, "medical-wellness-sensation-head");
  const title = node(doc, "span");
  const scale = node(doc, "span", "medical-wellness-intensity", `${sensation.intensity} / 10`);
  scale.setAttribute("aria-label", `Reported intensity ${sensation.intensity} out of 10`);
  scale.style.setProperty?.("--reported-intensity", `${sensation.intensity * 10}%`);
  title.append(node(doc, "strong", "", bodyLabel(sensation.region)), node(doc, "span", "",
    `${bodyLabel(sensation.type)} · ${bodyLabel(sensation.view)} view`));
  const status = node(doc, "span", "medical-sensation-status", sensation.status ? bodyLabel(sensation.status, "status") : "");
  head.append(node(doc, "span", "medical-day-number", String(index + 1)), title, status, scale);
  head.addEventListener("click", () => locate(index));
  item.append(head);
  const details = node(doc, "dl", "medical-wellness-details");
  for (const [key, title] of [
    ["onset", "Started"], ["development", "Change"],
    ["triggers", "Felt during"], ["impact", "Reported impact"],
  ]) {
    const value = sensation[key];
    if (!value?.length) continue;
    const label = Array.isArray(value) ? value.map((code) => bodyLabel(code, key)).join(", ") : bodyLabel(value, key);
    const group = node(doc, "div");
    group.append(node(doc, "dt", "", title), node(doc, "dd", "", label));
    details.append(group);
  }
  if (details.childElementCount) item.append(details);
  if (sensation.reviewReasons?.length) {
    const alert = node(doc, "p", "medical-wellness-review-flag",
      `Review alert · ${sensation.reviewReasons.map(reason => bodyLabel(reason)).join(", ")}`);
    item.append(alert);
  }
  if (sensation.note) {
    const note = node(doc, "p", "medical-wellness-note");
    note.append(node(doc, "strong", "", "Player note"), node(doc, "span", "", sensation.note));
    item.append(note);
  }
  return { item, head };
}

function dayActivities(doc, activities) {
  const list = node(doc, "ul", "medical-wellness-activities");
  list.setAttribute("aria-label", "Activities with a recorded RPE");
  for (const { type, title } of activities) {
    const activity = node(doc, "li");
    activity.append(node(doc, "strong", "", title), node(doc, "span", "", `${bodyLabel(type)} · RPE recorded`));
    list.append(activity);
  }
  return list;
}

function reportHistory(doc, reports, selectedDate, choose) {
  const section = node(doc, "section", "medical-wellness-timeline");
  const heading = node(doc, "div", "medical-wellness-history-head");
  heading.append(node(doc, "h3", "", "Report history"), node(doc, "span", "", "Highest reported intensity by day"));
  const peak = new Map(dailyIntensity(reports).map(({ date, intensity }) => [date, intensity]));
  const list = node(doc, "ol", "medical-wellness-days");
  for (const { date, sensations } of reports) {
    const row = node(doc, "li");
    const select = button(doc, "medical-wellness-history-row");
    select.setAttribute("aria-pressed", String(date === selectedDate));
    select.setAttribute("aria-label", `Open report for ${dateFormat.format(asUtcDate(date))}`);
    select.addEventListener("click", () => choose(date));
    const regions = [...new Set(sensations.map(s => bodyLabel(s.region)))];
    const info = node(doc, "span", "medical-wellness-history-info");
    info.append(node(doc, "span", "", regions.join(", ") || "No symptoms reported"));
    const newCount = sensations.filter(s => s.status === "new").length;
    const worseCount = sensations.filter(s => s.development === "worse").length;
    const changes = [newCount && `${newCount} new`, worseCount && `${worseCount} worse`].filter(Boolean);
    if (changes.length) info.append(node(doc, "small", "", changes.join(" ")));
    if (sensations.some(s => s.reviewReasons?.length)) info.append(node(doc, "small", "medical-wellness-review-flag", "Review alert"));
    select.append(dayLabel(doc, date, shortDateFormat), info);
    if (peak.has(date)) {
      const meter = node(doc, "meter");
      meter.min = 0;
      meter.max = 10;
      meter.value = peak.get(date);
      meter.setAttribute("aria-hidden", "true");
      select.append(meter, node(doc, "strong", "", `${peak.get(date)} / 10`));
    }
    select.setAttribute("aria-description", [info.textContent, peak.has(date) ? `Peak intensity ${peak.get(date)} out of 10` : ""].join(" "));
    row.append(select);
    list.append(row);
  }
  section.append(heading, list);
  return section;
}

function selectedReport(doc, report, { getReview, fullCount, showFull, dateInHeader = false }) {
  const { date, sensations } = report;
  const section = node(doc, "section", "medical-wellness-selected");
  const heading = node(doc, "h3", "medical-wellness-selected-title");
  if (dateInHeader) heading.append(node(doc, "span", "", "Reported symptoms"), node(doc, "span", "", "Intensity"));
  else heading.append(dayLabel(doc, date));
  section.append(heading);
  if (showFull && sensations.length < fullCount) {
    const expand = button(doc, "medical-wellness-expand", `Showing ${sensations.length} of ${fullCount} symptoms · Show full report`);
    expand.addEventListener("click", showFull);
    section.append(expand);
  }
  const list = node(doc, "ul", "medical-wellness-sensation-list");
  const items = sensations.map((s, i) => sensationDetails(doc, s, i, index => {
    map.locate(index);
    map.panel.scrollIntoView({ block: "nearest" });
  }));
  const map = createMedicalDayMap(doc, sensations, (index, fromPin) => {
    items.forEach(({ head }, i) => head.setAttribute("aria-pressed", String(i === index)));
    if (fromPin) items[index].item.scrollIntoView({ block: "nearest" });
  }, report.modelVariant);
  if (items.length) {
    list.append(...items.map(({ item }) => item));
    section.append(list);
  } else {
    section.append(node(doc, "p", "medical-wellness-quiet", "No symptoms reported"));
  }
  if (report.activityContext?.length) section.append(dayActivities(doc, report.activityContext));
  const review = getReview?.(date);
  if (review) section.append(review);
  return { map: map.panel, section };
}

export function buildReadOnlyMedicalReport(doc, report, receipt) {
  const wrapper = node(doc, "div", "medical-wellness-body");
  const results = node(doc, "div", "medical-wellness-results");
  const right = node(doc, "div", "medical-wellness-record");
  const { map, section } = selectedReport(doc, report, { dateInHeader: true });
  if (receipt) section.append(receipt);
  right.append(section);
  results.append(map, right);
  wrapper.append(results);
  return wrapper;
}

export function buildMedicalWellnessView(doc, reports, { createReview, initialDate } = {}) {
  const wrapper = node(doc, "div", "medical-wellness-body");
  if (!reports.length) {
    wrapper.append(node(doc, "p", "medical-wellness-empty", "This player hasn’t submitted a body report in the last 30 days."));
    return wrapper;
  }

  const header = node(doc, "header", "medical-wellness-heading");
  const title = node(doc, "div", "medical-wellness-title");
  title.append(node(doc, "p", "", "Player-reported symptoms · Last 30 days"));
  header.append(title);
  wrapper.append(header);
  const { filterBar, fields, reset } = filterPanel(doc, reports);
  const mobileDate = node(doc, "time", "medical-wellness-mobile-date");
  title.append(mobileDate);
  const toggle = button(doc, "medical-wellness-filter-toggle", "Filters");
  filterBar.hidden = true;
  toggle.setAttribute("aria-expanded", "false");
  toggle.addEventListener("click", () => {
    filterBar.hidden = !filterBar.hidden;
    toggle.setAttribute("aria-expanded", String(!filterBar.hidden));
  });
  const modes = node(doc, "div", "medical-wellness-modes");
  const day = button(doc, "", "Report");
  const period = button(doc, "", "All areas");
  modes.append(day, period);
  header.append(modes, toggle);
  const feedback = node(doc, "p", "medical-wellness-filter-status");
  feedback.setAttribute("role", "status");
  const results = node(doc, "div", "medical-wellness-results");
  const reviewPanels = new Map();
  // Keep the existing review form, pending request and unsaved note tied to their date.
  const getReview = createReview && ((date) => {
    if (!reviewPanels.has(date)) reviewPanels.set(date, createReview(date));
    return reviewPanels.get(date);
  });
  wrapper.append(filterBar, feedback, results);
  let selectedDate = initialDate || reports[0].date;
  let overview = false;
  function clearFilters() {
    for (const control of Object.values(fields)) control.value = "";
    update();
  }
  function update() {
    const filters = Object.fromEntries(Object.entries(fields).map(([key, control]) => [key, control.value]));
    const count = Object.values(filters).filter(Boolean).length;
    reset.hidden = !count;
    toggle.textContent = count ? `Filters (${count})` : "Filters";
    day.setAttribute("aria-pressed", String(!overview));
    period.setAttribute("aria-pressed", String(overview));
    const invalid = filters.from && filters.through && filters.from > filters.through;
    const filtered = invalid ? [] : filterMedicalReports(reports, filters);
    modes.hidden = !filtered.length;
    mobileDate.hidden = overview || !filtered.length;
    if (!filtered.length) {
      feedback.textContent = invalid ? "Choose an end date on or after the start date." : "No reports match these filters.";
      results.replaceChildren();
      return;
    }
    const report = filtered.find(row => row.date === selectedDate) || filtered[0];
    selectedDate = report.date;
    mobileDate.dateTime = selectedDate;
    mobileDate.textContent = dateFormat.format(asUtcDate(selectedDate));
    feedback.textContent = count ? `${filtered.length} matching ${filtered.length === 1 ? "day" : "days"}` : "";
    const history = reportHistory(doc, filtered, overview ? null : selectedDate, date => {
      selectedDate = date;
      overview = false;
      update();
      day.focus({ preventScroll: true });
      header.scrollIntoView({ block: "start" });
    });
    const right = node(doc, "div", "medical-wellness-record");
    if (overview) {
      right.append(history);
      results.replaceChildren(createMedicalWellnessPlayerMap({ reports: filtered, document: doc }), right);
    } else {
      const fullCount = reports.find(row => row.date === selectedDate).sensations.length;
      const { map, section } = selectedReport(doc, report, {
        getReview, fullCount,
        showFull() {
          clearFilters();
          day.focus();
        },
      });
      right.append(section, history);
      results.replaceChildren(map, right);
    }
  }
  day.addEventListener("click", () => { overview = false; update(); });
  period.addEventListener("click", () => { overview = true; update(); });
  filterBar.addEventListener("change", update);
  reset.addEventListener("click", () => {
    clearFilters();
    fields.region.focus();
  });
  update();
  if (initialDate && getReview) getReview(initialDate).open = true;
  return wrapper;
}
