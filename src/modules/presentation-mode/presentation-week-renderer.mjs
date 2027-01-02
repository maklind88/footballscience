import { defaultEscapeHtml as escape } from "../../core/default-escape-html.mjs";
import { homeIcon as icon } from "../home/home-icons.mjs";
import { addDaysToDateValue } from "./presentation-deck-defaults.mjs";
import { customSlideName } from "./presentation-slide-names.mjs";
import { motionTimeline } from "./presentation-motion.mjs";
import { weekMotionMode } from "./presentation-week-motion.mjs";
import { linkedWeek, weekDayFields } from "./presentation-week.mjs";
import { focusLimit, isOffDay, weekLayout } from "./presentation-week-layout.mjs";

const format = options => new Intl.DateTimeFormat("en-GB", { ...options, timeZone: "UTC" });
const dayName = format({ weekday: "long" });
const shortDate = format({ day: "numeric", month: "short" });
const longDate = format({ day: "numeric", month: "long" });
const range = format({ day: "numeric", month: "long", year: "numeric" });
const asDate = day => new Date(day.date + "T00:00:00Z");
const dayIndex = day => (asDate(day).getUTCDay() + 6) % 7;
const name = day => dayName.format(asDate(day));
const label = day => name(day) + " · " + shortDate.format(asDate(day));
const sun = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true">
  <circle cx="12" cy="12" r="4.5"/><path d="M12 1v2.5M12 20.5V23M1 12h2.5M20.5 12H23M4.2 4.2 6 6m12 12 1.8 1.8M4.2 19.8 6 18M18 6l1.8-1.8"/></svg>`;

function symbol(title) {
  if (/\bidp\b/i.test(title)) return "idp";
  if (/\b(lift|weights|strength|gym)\b/i.test(title)) return "lift";
  if (/\b(training|practice|träning)\b/i.test(title)) return "pitch";
  if (/\b(lunch|dinner|breakfast|meal)\b/i.test(title)) return "meal";
  if (/\b(briefing|video|review)\b/i.test(title)) return "meeting";
  if (/\b(meeting|orientation)\b/i.test(title)) return "staff";
  if (/\b(preactivation|warm[- ]?up|recovery)\b/i.test(title)) return "pulse";
  if (/\b(prep|preparation)\b/i.test(title)) return "review";
  if (/\b(match|kick[- ]?off)\b/i.test(title)) return "flag";
  return "cal";
}

function eventLine(event, detail = false, extraDay = null) {
  const time = event.start === null ? "All day" : event.start + "–" + event.end;
  const kind = symbol(event.title);
  const practice = kind === "pitch";
  const badge = extraDay ? `<b>${name(extraDay).slice(0, 3)}</b>` : "";
  return `<li${practice ? ' class="is-week-training"' : ""}>${badge}<time>${escape(time)}</time>
    ${detail || practice ? icon(kind) : ""}
    <span title="${escape(event.title)}">${escape(event.title)}</span></li>`;
}

function empty(day) {
  return `<p>${day.loading ? "Loading…" : day.unavailable ? "Schedule unavailable" : "No events scheduled"}</p>`;
}

function dayButton(day, compact = false) {
  const text = compact ? name(day).slice(0, 3) : name(day);
  return `<button type="button" data-week-open="${dayIndex(day)}" aria-label="Show ${label(day)}">
    ${text}<time datetime="${escape(day.date)}">${shortDate.format(asDate(day))}</time>${icon("right")}</button>`;
}

function dayAttributes(day) {
  return `data-presentation-motion-field="${weekDayFields[dayIndex(day)]}" aria-label="${label(day)}"`;
}

function renderDay(day, limit) {
  const rows = day.entries || [];
  const off = isOffDay(day);
  const count = rows.length > limit + 1 ? limit : rows.length;
  return `<section class="presentation-week-day${off ? " is-week-off" : ""}" ${dayAttributes(day)}>
    <h2>${dayButton(day)}</h2>
    ${off ? `<strong>${sun}${escape(rows[0].title)}</strong>`
      : rows.length ? `<ol>${rows.slice(0, count).map(row => eventLine(row)).join("")}${rows.length > count
        ? `<li class="week-overflow"><button type="button" data-week-open="${dayIndex(day)}" data-week-page="${Math.floor(count / focusLimit)}">+${rows.length - count} more ${icon("right")}</button></li>` : ""}</ol>`
      : empty(day)}
  </section>`;
}

function renderBlock({ members, entries, extras }, limit) {
  if (members.length === 1) return renderDay(members[0], limit);
  // Each click reveals one heading and its own exceptions. The first day
  // brings in the shared rows, which remain visible through subsequent days.
  const sections = members.map((day, index) => {
    const rows = extras.filter(item => item.day === day);
    const offset = rows.length ? extras.indexOf(rows[0]) : 0;
    return `<section class="presentation-week-day" ${dayAttributes(day)} style="--member:${index + 1}">
      <h2>${dayButton(day, members.length > 3)}</h2>
      ${index ? "" : `<ol>${entries.map(row => eventLine(row)).join("")}</ol>`}
      ${rows.length ? `<ol class="week-extras" style="--prior-extras:${offset}">${rows.map(({ event }) => eventLine(event, false, day)).join("")}</ol>` : ""}
    </section>`;
  });
  return `<section class="presentation-week-group" aria-label="Shared schedule"
    style="--member-count:${members.length};--shared-rows:${entries.length}">${sections.join("")}</section>`;
}

function overview(days, mode) {
  const { columns, footer, row, limit } = weekLayout(days, mode);
  const block = item => renderBlock(item, limit);
  return `<div class="presentation-week-columns" style="--week-row:${row.toFixed(3)}cqw">
    ${columns.map(items => `<div class="presentation-week-column">${items.map(block).join("")}</div>`).join("")}
    ${footer.length ? `<div class="week-rest">${footer.map(block).join("")}</div>` : ""}
  </div>`;
}

function focusDay(days, focus) {
  const day = days[focus.index];
  const entries = day.entries || [];
  const pages = Math.ceil(entries.length / focusLimit);
  const page = Math.max(0, Math.min(pages - 1, focus.page));
  const rows = entries.slice(page * focusLimit, (page + 1) * focusLimit);
  const controls = pages > 1 ? `<div class="week-pager">
    <button type="button" aria-label="Earlier events" data-week-page="${page - 1}" ${!page ? "disabled" : ""}>${icon("prev")}</button>
    ${page + 1} / ${pages}
    <button type="button" aria-label="Later events" data-week-page="${page + 1}" ${page + 1 === pages ? "disabled" : ""}>${icon("right")}</button>
  </div>` : "";
  return `<div class="presentation-week-focus">
    <nav aria-label="Weekdays">
      <button type="button" data-week-back>${icon("prev")}Week overview</button>
      ${days.map((item, i) => `<button type="button" data-week-open="${i}" aria-pressed="${i === focus.index}" ${focus.allowed.includes(i) ? "" : "disabled"}>
        <time datetime="${escape(item.date)}">${escape(item.date.slice(-2))}</time>${name(item)}${icon("right")}</button>`).join("")}
    </nav>
    <section aria-live="polite" aria-label="${label(day)}">
      <header><h2>${name(day)}<time>${longDate.format(asDate(day))}</time></h2>${controls}</header>
      ${isOffDay(day) ? `<div class="week-free">${sun}${escape(entries[0].title)}<small>All day</small></div>`
        : rows.length ? `<ol>${rows.map(row => eventLine(row, true)).join("")}</ol>` : empty(day)}
    </section>
  </div>`;
}

export function weekContent(model, slide) {
  const start = linkedWeek(model, slide);
  if (!start) return "";
  const week = model.scheduleWeek?.start === start ? model.scheduleWeek : null;
  const dates = range.formatRange(new Date(start), new Date(addDaysToDateValue(start, 6)));
  const title = customSlideName(slide) || "Weekly schedule";
  const warning = week?.days?.find(day => day.syncWarning)?.syncWarning;
  const message = week?.unavailable ? "Team schedule unavailable" : "Loading weekly schedule…";
  // Keep the seven targets mounted at the same playback position during a close-up.
  const mode = weekMotionMode(motionTimeline(slide.textFieldStyles || {}));
  const animated = mode !== "all";
  const days = week?.days || (animated && !week?.unavailable && weekDayFields.map((_, i) => ({
    date: addDaysToDateValue(start, i), loading: true,
  })));
  const focus = week?.days && week.focus?.slideId === slide.id && !model.weekThumbnail && week.focus;
  return `<header class="presentation-week-heading">
    <h1 title="${escape(title)}">${escape(title)}</h1>
    <p><span>Staff</span> ${escape(dates)}</p>
  </header>
  ${!days ? `<p class="presentation-week-status" role="status">${message}</p>`
    : !focus ? overview(days, mode)
    : (animated ? `<div hidden>${overview(days, mode)}</div>` : "") + focusDay(days, focus)}
  ${warning ? `<small class="presentation-week-warning" role="status">${escape(warning)}</small>` : ""}`;
}
