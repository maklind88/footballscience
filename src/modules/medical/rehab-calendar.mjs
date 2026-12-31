import { defaultEscapeHtml as escape } from "../../core/default-escape-html.mjs";
import { getMedicalRtpExerciseCatalogItems } from "./medical-rtp-exercise-bank-data.mjs";
import { getMedicalExerciseDemonstration } from "./medical-rtp-exercise-media.mjs";
import { exerciseDose } from "./medical-rtp-program-resources-renderer.mjs";
import { exerciseVideo } from "./rehab-demonstration.mjs";

export const weekDays = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
export const shift = (date, n) => new Date(Date.parse(date) + n * 86400000).toISOString().slice(0, 10);
export const weekday = date => (new Date(date).getUTCDay() + 6) % 7;
export const monday = date => shift(date, -weekday(date));
export const label = date => new Date(date).toLocaleDateString("en-GB", { timeZone: "UTC", day: "numeric", month: "short" });
export const outsidePlan = (day, plan) => day < plan.startDate || day > plan.endDate;
function rangeLabel(start, end, planDates = false) {
  const first = start.slice(0, 7) === end.slice(0, 7) ? Number(start.slice(-2)) : label(start);
  const year = planDates && start.slice(0, 4) !== end.slice(0, 4) ? " " + start.slice(0, 4) : "";
  return first + year + " – " + label(end) + " " + end.slice(0, 4);
}
export const bank = getMedicalRtpExerciseCatalogItems();
export const templates = plan => (plan.medicalBoard?.exercises || []).filter(Boolean).map(x => ({
  name: x.title, dose: exerciseDose(x), catalog: bank.find(t => t.name === x.title)?.id || "",
}));
export const action = (key, text, css = "", attrs = "") =>
  `<button type="button" data-rx="${escape(key)}" class="${css}" ${attrs}>${text}</button>`;
const arrow = (key, name, disabled) => action(key, "", "rx-arrow" + (key === "prev" ? " reverse" : ""),
  `aria-label="${name}" title="${name}" ${disabled ? "disabled" : ""}`);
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
  const end = shift(start, 6);
  // Only full Monday-Sunday weeks fit the schedule API's four-digit years.
  const min = "0001-01-01", max = "9999-12-26";
  const nav = weekDays.map((name, i) => {
    const day = shift(start, i);
    const outside = outsidePlan(day, plan);
    const row = outside ? null : days.find(x => x.day === day);
    const [kind, text] = outside ? ["outside", "Outside plan"] : dayStatus(row, day, today);
    const n = row?.exercises.length || 0;
    const count = n ? `${n} exercise${n === 1 ? "" : "s"}` : "";
    return action("day:" + day, `<strong>${name} <span>${Number(day.slice(-2))}</span></strong>
      ${count ? `<small>${count}</small>` : ""}<span class="rx-state ${kind}">${text}</span>`, "rx-day " + kind,
    `aria-label="${name} ${label(day)} ${count} ${text}" aria-pressed="${day === date}" ${day === today ? 'aria-current="date"' : ""}`);
  }).join("");
  const tool = (key, caption, name, disabled = false) => action(key, caption, "rx-" + key,
    `aria-label="${name}" title="${name}"${disabled ? " disabled" : ""}`);
  return `<div class="rx-calendar">
    <div class="rx-navigation" role="group" aria-label="Week navigation">
      <div class="rx-picker">
        ${action("jump", rangeLabel(start, end), "rx-range", 'title="Go to date"')}
        <input type="date" value="${escape(date)}" aria-label="Go to date" tabindex="-1" min="${min}" max="${max}">
      </div>
      ${arrow("prev", "Previous week", start <= min)}
      ${action("today", "Today", "rx-today")}
      ${arrow("next", "Next week", end >= max)}
    </div>
    <div class="rx-week" role="group" aria-label="${rangeLabel(start, end)}">${nav}</div>
    <div class="rx-week-tools" role="group" aria-label="Program actions">
      ${tool("copy", "Copy", "Copy to date", outsidePlan(date, plan))}
      ${tool("follow", follow ? "Day view" : "Follow-up", follow ? "Day view" : "Weekly follow-up")}
      ${tool("templates", "Templates", "Program templates")}
    </div>
  </div><div class="rx-clipboard" aria-live="polite"></div>`;
}

export function copySelection(row, indices) {
  if (!row || (!row.rest && !row.drawing && !row.exercises.length)) return null;
  const source = { source: row.day, sourceRevision: row.revision };
  if (indices) {
    const items = indices.map(i => row.exercises[i]);
    if (!items.length || items.some(item => !item?.id)) return null;
    return { ...source, names: items.map(x => x.name.toLowerCase()),
      ...(items.length === 1 ? { exerciseId: items[0].id, title: items[0].name }
        : { exerciseIds: items.map(x => x.id), title: items.length + " selected exercises" }) };
  }
  const count = row.exercises.length;
  const summary = row.rest ? "Rest day" : [count && count + (count === 1 ? " exercise" : " exercises"),
    row.drawing && "Field board"].filter(Boolean).join(" + ");
  return { ...source, exerciseId: null, title: summary };
}

export function pasteBlock({ date, plan, today, days, clipboard }) {
  const row = days.find(x => x.day === date);
  if (outsidePlan(date, plan)) return "Outside plan";
  if (date === clipboard.source) return "Paste";
  if (date < today) return "Past day";
  if (row?.rest) return "Rest day";
  if (clipboard.exerciseId === null) return row?.drawing || row?.exercises.length ? "Day already planned" : "";
  if (row?.exercises.some(x => clipboard.names.includes(x.name.toLowerCase()))) return "Already scheduled";
  return (row?.exercises.length || 0) + clipboard.names.length > 32 ? "Day full" : "";
}

export function clipboardBar(state) {
  const { date, clipboard } = state;
  if (!clipboard || state.follow) return "";
  const blocked = pasteBlock(state);
  const from = weekDays[weekday(clipboard.source)] + " " + label(clipboard.source);
  const to = weekDays[weekday(date)] + " " + label(date);
  return `<div><strong>${escape(clipboard.title)}</strong><small>Copied from ${from}</small></div>
    ${action("paste", blocked || "Paste to " + to, "rx-paste", blocked ? "disabled" : "")}
    ${action("clear-copy", "", "rx-close", 'aria-label="Clear copy" title="Clear copy"')}`;
}

function rowView(x, i, editable, sortable) {
  const entry = bank.find(t => t.id === x.catalog && t.name === x.name);
  const response = x.response?.state;
  const video = exerciseVideo(x, getMedicalExerciseDemonstration(entry)?.videoId);
  const visual = x.media?.image
    ? action("image:" + i, "Image", "rx-image", `aria-label="View image for ${escape(x.name)}"`)
    : video ? action("play:" + i, `<img alt="" loading="lazy" referrerpolicy="no-referrer" src="https://i.ytimg.com/vi/${video}/hqdefault.jpg">`, "rx-video", `aria-label="Play ${escape(x.name)}"`)
    : '<span class="rehab-custom-visual" aria-hidden="true"></span>';
  const tool = (key, name, css) => action(key + ":" + i, "", "rehab-icon " + css,
    `aria-label="${name} ${escape(x.name)}" title="${name} exercise"`);
  return `<article class="rehab-exercise" data-rx-index="${i}">
    <div class="rx-pick">
      <input type="checkbox" data-rx-select aria-label="Select ${escape(x.name)}">
      ${sortable && !response ? `<button type="button" class="rehab-icon rx-grip" aria-label="Move ${escape(x.name)}"
        title="Move exercise" aria-expanded="false"></button>` : ""}
    </div>
    <div class="medical-program-exercise-visual">${visual}</div>
    <div class="rehab-movement"><strong>${escape(x.name)}</strong>
      <small>${escape([x.area, x.note].filter(Boolean).join(" · "))}</small></div>
    <div class="rehab-volume"><strong>${escape(x.dose)}</strong>
      ${response === "issue" ? action("report:" + i, "Problem", "rx-link issue") :
        `<small class="${response || ""}">${response ? "Done" : "Planned"}</small>`}</div>
    <div class="rehab-row-tools">${tool("copy-exercise", "Copy", "rx-copy-exercise")}
      ${editable && !response ? tool("edit", "Edit", "rehab-edit") + tool("remove", "Remove", "rehab-remove") : ""}</div>
  </article>`;
}
export function daily(state) {
  const { date, today, days, follow, plan } = state;
  const row = days.find(x => x.day === date);
  const items = row?.exercises || [];
  const editable = date >= today;
  const title = `${date === today ? "Today" : weekDays[weekday(date)]} · ${label(date)}`;
  const start = monday(date);
  if (follow ? start > plan.endDate || shift(start, 6) < plan.startDate : outsidePlan(date, plan)) {
    return `<div class="rx-empty"><div><strong>${follow ? "Week" : title} · Outside plan</strong>
      <small>Plan dates: ${rangeLabel(plan.startDate, plan.endDate, true)}</small></div>
      ${action("plan", "Back to plan", "rx-link")}</div>`;
  }
  if (follow) return `<header><h3>Weekly follow-up</h3></header>${weekDays.map((name, i) => {
    const day = shift(start, i);
    if (outsidePlan(day, plan)) return "";
    const record = days.find(x => x.day === day);
    const [kind, text] = dayStatus(record, day, today);
    const entries = record?.exercises || [];
    return action("inspect:" + day, `<b>${name} ${label(day)}</b><span class="rx-state ${kind}">${text}</span>
      <span>${entries.length ? entries.filter(x => x.response?.state === "done").length + " / " + entries.length : ""}</span>`, "rx-line");
  }).join("")}`;
  const n = items.filter(x => x.response?.state === "done").length;
  const sortable = editable && items.filter(item => !item.response).length > 1;
  return `<header><h3>${items.length ? '<input type="checkbox" data-rx-all aria-label="Select all exercises">' : ""}
    ${title} ${items.length ? `<small>${n}/${items.length}</small>` : ""}</h3>
    <div class="rx-day-actions">
      ${items.length ? action("copy-selected", "", "rx-copy-selected", 'hidden title="Copy selected exercises"') : ""}
      ${editable && !row?.rest ? action("add", "Add exercise", "rx-primary") : ""}</div></header>
    ${items.length ? items.map((x, i) => rowView(x, i, editable, sortable)).join("") :
      `<div class="rx-empty"><strong>${row?.rest ? "Planned rest day" : row?.drawing ? "Field only" : "No plan yet"}</strong>
        ${!editable || row?.drawing ? "" : action(row?.rest ? "unset" : "rest", row?.rest ? "Remove rest day" : "Set rest day")}</div>`}`;
}

export function issueDetails(x, day, canReview, key) {
  const r = x.response;
  return `<div class="rx-issue"><div><strong>${escape(x.name)}</strong> · ${label(day)}
    <p>${escape(r.reason || "Problem reported")}</p>${r.note ? `<p>${escape(r.note)}</p>` : ""}</div>
    ${r.reviewedAt ? '<span class="done">Reviewed</span>' : canReview ? action("review:" + key, "Mark reviewed") : "<span>New</span>"}</div>`;
}

export function prescriptionForm({ date, plan }, item, editing) {
  const max = [plan.endDate, shift(date, 90)].sort()[0];
  const last = [max, shift(date, 13)].sort()[0];
  const field = (key, label, limit, attr = "") => `<label>${label}<input name="${key}" value="${escape(item[key] || "")}" maxlength="${limit}" ${attr}></label>`;
  return `<div class="rx-pair">${field("name", "Exercise", 90, item.catalog ? "readonly" : "required")}
    ${field("dose", "Dose", 90, 'required placeholder="Sets, reps or time"')}</div>
    ${field("area", "Focus area", 48)}${field("note", "Note for player", 180)}
    <div class="rx-media" role="group" aria-label="Demonstration">
      <div class="rx-media-tools"><strong>Demonstration</strong>
        <button type="button" data-video>Video link</button>
        <button type="button" data-image>Upload image</button>
        <input type="file" accept="image/jpeg,image/png,image/webp" aria-label="Choose image" hidden>
      </div>
      <input type="url" aria-label="YouTube link" placeholder="https://www.youtube.com/watch?v=..." maxlength="1024" required disabled hidden>
      <div class="rx-media-content"><div class="rx-preview"></div>
        <button type="button" data-clear class="rx-link" hidden>Remove</button>
      </div>
      <span role="alert"></span>
    </div>
    <div class="rx-switch"><label><input type="radio" name="scope" value="once" checked>This day only</label>
    <label><input type="radio" name="scope" value="series">${editing ? "This and future dates" : "Repeat on days"}</label></div>
    <fieldset class="rx-repeat" hidden disabled>
      <legend>Repeat on</legend><div>${weekDays.map((n, i) => `<label><input type="checkbox" name="weekdays" value="${i}" ${i === weekday(date) ? "checked" : ""}>${n}</label>`).join("")}</div>
      <div class="rx-pair"><label>From<input type="date" name="day" value="${date}" min="${date}" max="${max}" ${editing ? "readonly" : ""} required></label>
      <label>Until<input type="date" name="until" value="${last}" min="${date}" max="${max}" required></label></div>
      ${editing ? "<small>Replaces scheduled days for this series within these dates. Reported exercises stay unchanged.</small>" : ""}
    </fieldset>`;
}
