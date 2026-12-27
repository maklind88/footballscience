import { defaultEscapeHtml as escape } from "../../core/default-escape-html.mjs";
import { getMedicalRtpExerciseCatalogItems } from "./medical-rtp-exercise-bank-data.mjs";
import { getMedicalExerciseDemonstration } from "./medical-rtp-exercise-media.mjs";
import { exerciseDose } from "./medical-rtp-program-resources-renderer.mjs";

export const weekDays = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
export const shift = (date, n) => new Date(Date.parse(date) + n * 86400000).toISOString().slice(0, 10);
export const weekday = date => (new Date(date).getUTCDay() + 6) % 7;
export const monday = date => shift(date, -weekday(date));
export const label = date => new Date(date).toLocaleDateString("en-GB", { timeZone: "UTC", day: "numeric", month: "short" });
export const bank = getMedicalRtpExerciseCatalogItems();
export const templates = plan => (plan.medicalBoard?.exercises || []).filter(Boolean).map(x => ({
  name: x.title, dose: exerciseDose(x), catalog: bank.find(t => t.name === x.title)?.id || "",
}));
export const action = (key, text, css = "", attrs = "") =>
  `<button type="button" data-rx="${escape(key)}" class="${css}" ${attrs}>${text}</button>`;
const arrow = (key, name, inverse = false) => action(key, "", "rx-arrow" + (inverse ? " reverse" : ""),
  `aria-label="${name}" title="${name}"`);
export function dayStatus(row, date, today) {
  if (row?.rest) return ["rest", "Rest day"];
  if (!row?.exercises.length) return [row?.drawing ? "planned" : "empty", row?.drawing ? "Field only" : "Unplanned"];
  const done = row.exercises.filter(x => x.response?.state === "done").length;
  if (row.exercises.some(x => x.response?.state === "issue")) return ["issue", "Problem"];
  if (done === row.exercises.length) return ["done", "Completed"];
  if (done) return ["partial", "Partial"];
  return date < today ? ["none", "No report"] : ["planned", "Planned"];
}
export function calendar({ date, today, plan, days, follow }) {
  const start = monday(date);
  const nav = weekDays.map((name, i) => {
    const day = shift(start, i);
    const row = days.find(x => x.day === day);
    const outside = day < plan.startDate || day > plan.endDate;
    const [kind, text] = outside ? ["outside", "Outside plan"] : dayStatus(row, day, today);
    const n = row?.exercises.length || 0;
    const count = n ? `${n} exercise${n === 1 ? "" : "s"}` : "";
    return action("day:" + day, `<strong>${name} ${Number(day.slice(-2))}</strong>
      <small>${count}</small><span class="rx-state ${kind}">${text}</span>`, "rx-day " + kind,
    `aria-label="${name} ${label(day)} ${count} ${text}" aria-pressed="${day === date}" ${outside ? "disabled" : ""} ${day === today ? 'aria-current="date"' : ""}`);
  }).join("");
  return `<div class="rx-bar"><div>${arrow("prev", "Previous week", true)}
    <strong>${label(start)} – ${label(shift(start, 6))}</strong>${arrow("next", "Next week")}
    ${action("today", "Today", "rx-link")}</div><div>
    ${action("copy", "Copy", "rx-copy")}${action("follow", follow ? "Day view" : "Weekly follow-up")}
    ${action("templates", "Program templates", "rx-link")}</div></div>
    <div class="rx-week">${nav}</div>`;
}

function rowView(x, i, editable) {
  const entry = bank.find(t => t.id === x.catalog && t.name === x.name);
  const response = x.response?.state;
  const visual = entry && getMedicalExerciseDemonstration(entry)
    ? action("play:" + i, `<img alt="" loading="lazy" referrerpolicy="no-referrer" src="https://i.ytimg.com/vi/${getMedicalExerciseDemonstration(entry).videoId}/hqdefault.jpg">`, "rx-video", `aria-label="Play ${escape(x.name)}"`)
    : '<span class="rehab-custom-visual" aria-hidden="true"></span>';
  const edit = (key, name, css) => action(key + ":" + i, "", "rehab-icon " + css,
    `aria-label="${name} ${escape(x.name)}" title="${name} exercise"`);
  return `<article class="rehab-exercise">
    <div class="medical-program-exercise-visual">${visual}</div>
    <div class="rehab-movement"><strong>${escape(x.name)}</strong>
      <small>${escape([x.area, x.note].filter(Boolean).join(" · "))}</small></div>
    <div class="rehab-volume"><strong>${escape(x.dose)}</strong>
      ${response === "issue" ? action("report:" + i, "Problem", "rx-link issue") :
        `<small class="${response || ""}">${response ? "Done" : "Planned"}</small>`}</div>
    <div class="rehab-row-tools">${editable && !response ? edit("edit", "Edit", "rehab-edit") + edit("remove", "Remove", "rehab-remove") : ""}</div>
  </article>`;
}
export function daily(state) {
  const { date, today, days, follow } = state;
  const row = days.find(x => x.day === date);
  const items = row?.exercises || [];
  const editable = date >= today;
  const title = `${date === today ? "Today" : weekDays[weekday(date)]} · ${label(date)}`;
  if (follow) return `<header><h3>Weekly follow-up</h3></header>${weekDays.map((name, i) => {
    const day = shift(monday(date), i);
    if (day < state.plan.startDate || day > state.plan.endDate) return "";
    const record = days.find(x => x.day === day);
    const [kind, text] = dayStatus(record, day, today);
    const entries = record?.exercises || [];
    return action("inspect:" + day, `<b>${name} ${label(day)}</b><span class="rx-state ${kind}">${text}</span>
      <span>${entries.length ? entries.filter(x => x.response?.state === "done").length + " / " + entries.length : ""}</span>`, "rx-line");
  }).join("")}`;
  const n = items.filter(x => x.response?.state === "done").length;
  return `<header><h3>${title} ${items.length ? `<small>${n}/${items.length}</small>` : ""}</h3>
    ${editable && !row?.rest ? action("add", "Add exercise", "rx-primary") : ""}</header>
    ${items.length ? items.map((x, i) => rowView(x, i, editable)).join("") :
      `<div class="rx-empty"><strong>${row?.rest ? "Planned rest day" : row?.drawing ? "Field only" : "No plan yet"}</strong>
        ${!editable || row?.drawing ? "" : action(row?.rest ? "unset" : "rest", row?.rest ? "Remove rest day" : "Set rest day")}</div>`}`;
}

export function issueDetails(x, day, canReview, key) {
  const r = x.response;
  return `<div class="rx-issue"><div><strong>${escape(x.name)}</strong> · ${label(day)}
    <p>${escape(r.reason || "Problem reported")}</p>${r.note ? `<p>${escape(r.note)}</p>` : ""}</div>
    ${r.reviewedAt ? '<span class="done">Reviewed</span>' : canReview ? action("review:" + key, "Mark reviewed") : "<span>New</span>"}</div>`;
}

export function library(plan, filter = "") {
  const saved = templates(plan);
  const rows = bank.map((t, i) => {
    if (!`${t.name} ${t.equipment} ${t.bodyRegions}`.toLowerCase().includes(filter.trim().toLowerCase())) return "";
    return action("bank:" + i, `<span>${escape(t.name)}</span><small>${escape([t.bodyRegions?.[0],
      getMedicalExerciseDemonstration(t) ? "Video" : ""].filter(Boolean).join(" · "))}</small>`, "rx-option");
  }).join("");
  return `${!filter && saved.length ? `<strong>Program templates</strong>${saved.map((x, i) =>
    action("template:" + i, escape(x.name) + `<small>${escape(x.dose)}</small>`, "rx-option")).join("")}<strong>Exercise Bank</strong>` : ""}
    ${rows || "<p>No matches</p>"}`;
}

export function prescriptionForm({ date, plan }, item, editing) {
  const max = [plan.endDate, shift(date, 90)].sort()[0];
  const last = [max, shift(date, 13)].sort()[0];
  const field = (key, label, limit, attr = "") => `<label>${label}<input name="${key}" value="${escape(item[key] || "")}" maxlength="${limit}" ${attr}></label>`;
  return `<div class="rx-pair">${field("name", "Exercise", 90, item.catalog ? "readonly" : "required")}
    ${field("dose", "Dose", 90, 'required placeholder="Sets, reps or time"')}</div>
    ${field("area", "Focus area", 48)}${field("note", "Note for player", 180)}
    <div class="rx-switch"><label><input type="radio" name="scope" value="once" checked>This day only</label>
    <label><input type="radio" name="scope" value="series">${editing ? "This and future dates" : "Repeat on days"}</label></div>
    <fieldset class="rx-repeat" hidden disabled>
      <legend>Repeat on</legend><div>${weekDays.map((n, i) => `<label><input type="checkbox" name="weekdays" value="${i}" ${i === weekday(date) ? "checked" : ""}>${n}</label>`).join("")}</div>
      <div class="rx-pair"><label>From<input type="date" name="day" value="${date}" min="${date}" max="${max}" ${editing ? "readonly" : ""} required></label>
      <label>Until<input type="date" name="until" value="${last}" min="${date}" max="${max}" required></label></div>
      ${editing ? "<small>Replaces scheduled days for this series within these dates. Reported exercises stay unchanged.</small>" : ""}
    </fieldset>`;
}
