import { addDays, dateNumber, shortDate, showDate, weekday, weekName, weekStart } from "./nutrition-dates.mjs";
import { changed, copy, education, hasMeals, labels, level, levelTitle, times } from "./nutrition-state.mjs";
import { button, clean, icon, lockIcon, tag, pen } from "./nutrition-renderer.mjs";
import { defaultMeal, mealPrefill } from "./nutrition-bulk-model.mjs";
import { suggestedText } from "./nutrition-library.mjs";
import { shareable } from "./nutrition-calendar.mjs";
import { focusInfo, scheduleWarning, shareWeek } from "./nutrition-review.mjs";
import { applyWeek, fieldName, kickoffTimes, suggestedService, weekRows } from "./nutrition-week-model.mjs";

const text = (name, value, length, attrs = "") =>
  `<input type="text" name="${name}" value="${clean(value)}" maxlength="${length}" ${attrs}>`;

function entry(ctx, row, k) {
  const { iso, day, away } = row;
  const name = labels[k], key = type => fieldName(iso, k, type);
  const read = (type, value) => ctx.temp.weekFields?.[key(type)] ?? value;
  const old = day.m[k];
  const [time, place] = old || suggestedService(ctx.data, day, k);
  const when = read("time", time), where = read("place", !old && !away && place === "Club" ? ctx.temp.venue ?? place : place);
  const title = read("meal", old?.[2] || "");
  const details = read("details", old?.[3] || "");
  const attrs = `aria-label="${name} · ${showDate(iso)}" placeholder="Add ${name.toLowerCase()}" data-dish`;
  const standard = !old && !away && place === "Club";
  const venue = standard ? 'data-home-location' : "";
  const timing = `<input type="time" aria-label="${name} time · ${showDate(iso)}" name="${key("time")}" value="${clean(when)}">`;
  const tools = `<div class="nw-info" data-service="${k}">
    <label>Time${timing}</label>
    <label>${away ? "Pickup location" : "Location"}${text(key("place"), where, 100, venue + ` aria-label="${name} location · ${showDate(iso)}"`)}</label>
    <label class="nw-description">Description · optional<textarea rows="2" maxlength="400" name="${key("details")}">${clean(details)}</textarea></label>
    ${old?.[3] ? `<label class="checkline nw-reuse" ${title === old[2] ? "hidden" : ""}>
      <input type="checkbox" name="${key("reuse")}" ${read("reuse","") ? "checked" : ""}>Keep previous description</label>` : ""}
    </div>`;
  return `<div class="nw-cell" data-slot="${k}" ${k < 3 && !away ? 'data-standard="' + clean(mealPrefill(ctx.data, k)[0]) + '"' : ""}>
    <label><span>${name}</span>${text(key("meal"), title, 100, attrs)}</label>
    <details class="nw-controls">
      <summary aria-label="Edit ${name.toLowerCase()} details · ${showDate(iso)}"><span>${clean(when)} · ${clean(where)}</span>${pen}</summary>
      ${tools}
    </details>
  </div>`;
}

function whyToday(ctx, { day, iso }) {
  const message = ctx.temp.weekFields?.["why-" + iso] ?? education(ctx.data, day)[0];
  const suggestion = suggestedText[level(day)]?.[0];
  const use = suggestion && !message ? button("Use suggestion", "weekNote", iso, "ghost") : "";
  return `<div class="nw-why"><label>Why today? · optional
    ${text("why-" + iso, message, 160, 'placeholder="One sentence for the team"')}</label>
    ${use ? `<div class="between"><small>${clean(suggestion)}</small>${use}</div>` : ""}</div>`;
}

function weekRow(ctx, row) {
  const { day, iso, away, training, included } = row;
  const extras = [3, 7, 4, 5, 6];
  const main = [0, 1, 2];
  const visible = extras.filter(k => (away && (k === 3 || k === 7)) || day.m[k] || ctx.temp.weekFields?.[fieldName(iso, k, "meal")]);
  const more = extras.filter(k => !visible.includes(k));
  const tone = day.c >= 0 ? `<small class="color${day.c}"><span class="dot"></span>${levelTitle(day.c)}</small>` : "";
  const dateLabel = weekStart(ctx.date).slice(0,7) !== addDays(weekStart(ctx.date), 6).slice(0,7) ? shortDate(iso) : dateNumber(iso);
  const label = day.activity || (level(day) >= 4 ? levelTitle(level(day)) : "No team activity");
  const status = changed(ctx.data, iso, ctx.schedule) ? tag("Draft", "wait") : ctx.data.p[iso] ? tag("Shared", "shared") : "";
  const adjusted = Object.keys(kickoffTimes(day)).length > 0;
  const notes = !!education(ctx.data, day)[0] || !!ctx.temp.weekFields?.["why-" + iso];
  return `<section class="nw-row" aria-label="${showDate(iso)}" data-date="${iso}" ${training ? "data-training" : ""}
    ${!included ? 'data-other hidden' : ""}>
    <div class="nw-grid">
      <div class="nw-stamp"><strong>${weekday(iso)} ${dateLabel}</strong>${status}
        ${day.md && day.activity ? tag("MD−1", "away") : ""}<small>${clean(label)}</small>${tone}</div>
      ${main.map(k => entry(ctx, row, k)).join("")}
    </div>
    ${visible.length ? `<div class="nw-grid nw-added">${visible.map(k => entry(ctx, row, k)).join("")}</div>` : ""}
    ${away ? `<small class="nw-travel">${adjusted ? "Suggested times follow kickoff. " : ""}Check meal times and pickup locations before sharing.</small>` : ""}
    ${scheduleWarning({ data: ctx.data, date: iso, schedule: ctx.schedule }, false)}
    <details class="nw-more">
      <summary aria-label="Day message and extra meals · ${showDate(iso)}" title="Why today? &amp; extra meals">
        ${notes ? icon("chat") : ""}Details${icon("down")}</summary>
      ${whyToday(ctx, row)}
      <div class="nw-extra">${more.map(k => entry(ctx, row, k)).join("")}</div>
    </details>
  </section>`;
}

function pasteFields() {
  return `<section class="nw-import" hidden>
    <label>Paste Excel rows for this week
      <textarea name="menuTable" rows="4" maxlength="50000" placeholder="Date    Breakfast    Lunch    Snack"></textarea></label>
    <div class="between"><small>Use M/D/YYYY or YYYY-MM-DD. Include headings for other columns. Only empty meals will be filled.</small>
      <div class="pack">${button("Cancel", "weekCancelPaste")}${button("Fill week", "weekFill", "", "primary")}</div></div>
    <div class="nw-issue" role="alert"></div>
  </section>`;
}

function header(ctx, rows) {
  const { date, format, temp } = ctx;
  const monday = weekStart(date), end = addDays(monday, 6);
  const year = (monday.slice(0,4) === end.slice(0,4) ? "" : monday.slice(0,4) + "/") + end.slice(0,4);
  const present = rows.some(r => hasMeals(r.previous));
  const breakfast = defaultMeal(ctx.data, 0);
  const venue = temp.weekFields?.weekVenue ?? temp.venue ?? "Club";
  return `<header class="nw-head">
    <div class="between">
      ${button(icon("left") + "Back to " + format, "weekExit", "", "ghost")}
      <div class="pack">
        ${button(icon("swap") + "Repeat breakfast on training days", "weekRepeat", "", "ghost", "hidden")}
        ${breakfast ? button("Use regular breakfast", "weekRegular", "", "ghost", "hidden") : ""}
        ${present ? button(icon("swap") + "Copy last week", "weekCopy", "", "inline") : ""}
        ${button(icon("upload") + "Paste from Excel", "weekPaste", "", "inline", 'aria-expanded="false"')}
      </div>
    </div>
    <div class="between nw-title"><div><div class="pack"><h2>Plan week</h2>
      <div class="pack nw-period">${button(icon("left"), "weekStep", -1, "arrow", 'aria-label="Previous week"')}
        <b>${weekName(date)} · ${year}</b>${button(icon("right"), "weekStep", 1, "arrow", 'aria-label="Next week"')}</div>
      </div><small class="nw-count" role="status"></small></div>
      ${rows.some(r => !r.away) ? `<label class="nw-venue">Home location
        ${text("weekVenue", venue, 100, 'list="nw-locations" aria-label="Location for new home meals"')}
        <datalist id="nw-locations"><option>Club</option><option>Stadium</option><option>Hotel</option><option>Team bus</option></datalist></label>` : ""}
    </div>
    ${pasteFields()}</header>`;
}

export function weekPage(ctx) {
  const rows = weekRows(ctx);
  const pending = shareable(ctx).length || focusInfo(ctx.data, ctx.date).edited;
  const remaining = rows.filter(r => !r.included).length;
  const headings = labels.slice(0, 3).map((name, k) => `<span>${icon(name)}${name}
    <time>${clean(mealPrefill(ctx.data, k)?.[0] || times[k])}</time></span>`).join("");
  return `<form class="editor nw" data-submit="saveWeekMeals" autocomplete="off" novalidate>
    ${header(ctx, rows)}
    <div class="nw-grid nw-labels" aria-hidden="true"><span>Day</span>${headings}</div>
    ${rows.map(row => weekRow(ctx, row)).join("")}
    <div class="between nw-actions">
      ${remaining ? button(icon("add") + "Other days (" + remaining + ")", "weekOthers", "", "ghost", 'aria-expanded="false"') : ""}
    </div>
    <footer class="nw-footer">
      <div class="error" role="alert"></div>
      <div class="between">
        <small class="nw-state">${lockIcon}<span role="status">Only shared meals appear in the player app.</span></small>
        <div class="pack">
          <button type="submit" data-submit="saveWeekMeals" disabled>Save draft</button>
          <button type="submit" data-submit="checkWeek" class="primary" ${pending ? "" : "disabled"}>Review week</button>
        </div>
      </div>
    </footer>
  </form>`;
}

export function reviewPage(ctx) {
  const data = copy(ctx.data);
  const { flagged } = applyWeek(ctx, ctx.temp.weekFields, data);
  const current = { ...ctx, data };
  const dates = shareable(current);
  const note = flagged ? '<small class="nw-order-alert">Changed catering orders need review.</small>' : "";
  return `<div class="nw-review">${note}${shareWeek(current, dates)}</div>`;
}
