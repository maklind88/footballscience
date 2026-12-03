import { availableBodyFilters, bodyLabel, dailyIntensity, filterMedicalReports } from "./medical-wellness-body-report-model.mjs";

import { createMedicalWellnessPlayerMap } from "./medical-wellness-heatmap.mjs";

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

function intensityTrend(doc, reports) {
  const peak = dailyIntensity(reports);
  const section = node(doc, "section", "medical-wellness-trend");
  section.append(node(doc, "h3", "", "Highest reported intensity by day"));
  if (!peak.length) {
    section.append(node(doc, "p", "", "No intensity ratings in this selection."));
    return section;
  }
  const list = node(doc, "ol", "medical-wellness-trend-list");
  for (const { date, intensity } of peak) {
    const item = node(doc, "li", "medical-wellness-trend-day");
    const meter = node(doc, "meter");
    meter.min = 0;
    meter.max = 10;
    meter.value = intensity;
    meter.setAttribute("aria-hidden", "true");
    item.append(dayLabel(doc, date, shortDateFormat), meter, node(doc, "span", "", `${intensity} / 10`));
    list.append(item);
  }
  section.append(list);
  return section;
}

function sensationDetails(doc, sensation) {
  const item = node(doc, "li", "medical-wellness-sensation");
  const head = node(doc, "div", "medical-wellness-sensation-head");
  const title = node(doc, "div");
  const scale = node(doc, "p", "medical-wellness-intensity", `${sensation.intensity} / 10`);
  scale.setAttribute("aria-label", `Reported intensity ${sensation.intensity} out of 10`);
  title.append(node(doc, "h4", "", bodyLabel(sensation.region)), node(doc, "p", "",
    `${bodyLabel(sensation.type)} · ${bodyLabel(sensation.view)} view`));
  head.append(title, scale);
  item.append(head);
  const details = node(doc, "dl", "medical-wellness-details");
  for (const [key, title] of [
    ["status", "Status"], ["onset", "Started"], ["development", "Change"],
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
  return item;
}

function daySummary(doc, report) {
  const { date, sensations } = report;
  const summary = node(doc, "summary", "medical-wellness-day-summary");
  const captions = node(doc, "span", "medical-wellness-day-labels");
  const count = sensations.length;
  const newCount = sensations.filter(({ status }) => status === "new").length;
  const worseCount = sensations.filter(({ development }) => development === "worse").length;
  captions.append(node(doc, "span", "", count === 1 ? "1 sensation" : `${count} sensations`));
  if (newCount) captions.append(node(doc, "span", "medical-wellness-reported-change", `${newCount} new`));
  if (worseCount) captions.append(node(doc, "span", "medical-wellness-reported-change", `${worseCount} worse`));
  const alerts = sensations.filter(sensation => sensation.reviewReasons?.length).length;
  if (alerts) captions.append(node(doc, "span", "medical-wellness-review-flag", alerts === 1 ? "1 review alert" : `${alerts} review alerts`));
  summary.append(dayLabel(doc, date), captions);
  return summary;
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

function reportTimeline(doc, reports, getReview) {
  const section = node(doc, "section", "medical-wellness-timeline");
  section.append(node(doc, "h3", "", "Report history"));
  const list = node(doc, "ol", "medical-wellness-days");
  reports.forEach((report, index) => {
    const row = node(doc, "li", "medical-wellness-day");
    if (!report.sensations.length) {
      const quietDay = node(doc, "div", "medical-wellness-day-summary");
      quietDay.append(dayLabel(doc, report.date), node(doc, "span", "", "No symptoms reported"));
      row.append(quietDay);
    } else {
      const disclosure = node(doc, "details");
      disclosure.open = index === 0;
      const locations = node(doc, "ul", "medical-wellness-sensation-list");
      locations.append(...report.sensations.map((sensation) => sensationDetails(doc, sensation)));
      disclosure.append(daySummary(doc, report), locations);
      row.append(disclosure);
    }
    if (report.activityContext?.length) row.append(dayActivities(doc, report.activityContext));
    const reviewPanel = getReview?.(report.date);
    if (reviewPanel) row.append(reviewPanel);
    list.append(row);
  });
  section.append(list);
  return section;
}

export function buildMedicalWellnessView(doc, reports, { createReview } = {}) {
  const wrapper = node(doc, "div", "medical-wellness-body");
  const header = node(doc, "header", "medical-wellness-heading");
  header.append(node(doc, "h3", "", "Body reports"), node(doc, "p", "", "Player-reported symptoms from the last 30 days."));
  wrapper.append(header);
  if (!reports.length) {
    wrapper.append(node(doc, "p", "", "This player hasn’t submitted a body report in the last 30 days."));
    return wrapper;
  }

  const { filterBar, fields, reset } = filterPanel(doc, reports);
  const feedback = node(doc, "p", "medical-wellness-filter-status");
  feedback.setAttribute("role", "status");
  const results = node(doc, "div", "medical-wellness-results");
  const reviewPanels = new Map();
  const getReview = createReview && ((date) => {
    if (!reviewPanels.has(date)) reviewPanels.set(date, createReview(date));
    return reviewPanels.get(date);
  });
  wrapper.append(filterBar, feedback, results);
  const update = () => {
    const filters = Object.fromEntries(Object.entries(fields).map(([key, control]) => [key, control.value]));
    reset.hidden = Object.values(filters).every((value) => !value);
    if (filters.from && filters.through && filters.from > filters.through) {
      feedback.textContent = "Choose an end date on or after the start date.";
      results.replaceChildren();
      return;
    }
    const filtered = filterMedicalReports(reports, filters);
    feedback.textContent = filtered.length ? `${filtered.length} ${filtered.length === 1 ? "day" : "days"} of reports`
      : "No reports match these filters.";
    const panels = filtered.some(report => report.sensations.length)
      ? [createMedicalWellnessPlayerMap({ reports: filtered, document: doc })] : [];
    if (filtered.length) panels.push(intensityTrend(doc, filtered), reportTimeline(doc, filtered, getReview));
    results.replaceChildren(...panels);
  };
  filterBar.addEventListener("change", update);
  reset.addEventListener("click", () => {
    for (const control of Object.values(fields)) control.value = "";
    update();
    fields.region.focus();
  });
  update();
  return wrapper;
}
