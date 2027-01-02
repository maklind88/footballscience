import { defaultEscapeHtml as escape } from "../../core/default-escape-html.mjs";
import { addDaysToDateValue } from "./presentation-deck-defaults.mjs";
import { customSlideName } from "./presentation-slide-names.mjs";
import { linkedWeek, weekDayFields } from "./presentation-week.mjs";

const dayName = new Intl.DateTimeFormat("en-GB", { weekday: "long", timeZone: "UTC" });
const shortDate = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const range = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

function zoneLabel(week) {
  if (!week?.timeZone) return "";
  const zone = new Intl.DateTimeFormat("en-US", { timeZone: week.timeZone, timeZoneName: "short" });
  const name = day => zone.formatToParts(new Date(day.date + "T12:00:00Z")).find(p => p.type === "timeZoneName").value;
  const zones = [...new Set(week.days.map(name))];
  return "All times " + zones.join(" / ");
}

function eventLine(event) {
  const time = event.start === null ? "All day" : event.start + "–" + event.end;
  return `<li><time>${escape(time)}</time><span title="${escape(event.title)}">${escape(event.title)}</span></li>`;
}

function renderDay(day) {
  const date = new Date(day.date + "T00:00:00Z");
  const rows = day.entries || [];
  const message = day.loading ? "Loading…" : day.unavailable ? "Schedule unavailable" : "No events scheduled";
  const field = weekDayFields[(date.getUTCDay() + 6) % 7];
  return `<section class="presentation-week-day" data-presentation-motion-field="${field}" aria-label="${dayName.format(date)} · ${shortDate.format(date)}">
    <h2>${dayName.format(date)}<time datetime="${escape(day.date)}">${shortDate.format(date)}</time></h2>
    ${rows.length ? `<ol>${rows.slice(0, 14).map(eventLine).join("")}${rows.length > 14
      ? `<li class="week-overflow">${rows.length - 14} more in Schedule</li>` : ""}</ol>`
      : `<p>${message}</p>`}
  </section>`;
}

// Balance by number of events, never split one day across columns.
function columns(days) {
  const rows = days.map(day => 2 + Math.max(1, Math.min(15, day.entries?.length || 0)));
  const total = rows.reduce((a,b) => a + b, 0);
  let split = 1, height = total, used = 0;
  for (let i = 1; i < days.length; i++) {
    used += rows[i - 1];
    const needed = Math.max(used, total - used);
    if (needed < height) { split = i; height = needed; }
  }
  const column = items => `<div class="presentation-week-column">${items.map(renderDay).join("")}</div>`;
  return `<div class="presentation-week-columns" style="--week-row:${Math.min(3.1, 41.1 / height).toFixed(3)}cqw">
    ${column(days.slice(0, split))}${column(days.slice(split))}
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
  // Keep one target per day even if the first click precedes the calendar response.
  const animated = weekDayFields.some(key => slide.textFieldStyles?.[key]?.motion?.length);
  const days = week?.days || (animated && !week?.unavailable && weekDayFields.map((_, i) => ({
    date: addDaysToDateValue(start, i), loading: true,
  })));
  return `<header class="presentation-week-heading">
    <p>Staff <span>/</span> ${escape(dates)}</p>
    <h1 title="${escape(title)}">${escape(title)}</h1>
    ${week?.timeZone ? `<small>${escape(zoneLabel(week))}</small>` : ""}
  </header>
  ${days ? columns(days) : `<p class="presentation-week-status" role="status">${message}</p>`}
  ${warning ? `<small class="presentation-week-warning" role="status">${escape(warning)}</small>` : ""}`;
}
