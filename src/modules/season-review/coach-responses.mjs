import { personalHistoryPrompts } from "../home/home-reflections.mjs";
import { displayDate, e } from "./ui.mjs";
import { icon } from "./visuals.mjs";

const submissionTime = new Intl.DateTimeFormat("en-GB", { timeStyle: "short", timeZone: "America/New_York" });
const writtenAt = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium", timeStyle: "short", timeZone: "America/New_York",
});
const symbols = {
  check: '<path d="m5 12 4 4L19 6"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  bell: '<path d="M5 10a7 7 0 0 1 14 0c0 5 2 5 2 7H3c0-2 2-2 2-7Zm5 10a3 3 0 0 0 4 0"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
};
const symbol = key => `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
  stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${symbols[key]}</svg>`;
const progress = (done, total) => `<span class="sr-response-bar" aria-hidden="true"><i style="width:${total ? done / total * 100 : 0}%"></i></span>`;
export const participants = day => day.names.concat(day.pending || []);

export function dayProgress(day, coach) {
  if (!day.tracked) return coach ? "" : `<small>${e(day.names.join(" · "))}</small>`;
  const total = participants(day).length;
  const done = day.names.length;
  if (coach) return `<small>${day.names.includes(coach) ? "Completed" : "Pending"}</small>`;
  if (!total) return "<small>No coaches</small>";
  return `<span class="sr-day-total" aria-label="${done} of ${total} completed">${done} / ${total}</span>${progress(done, total)}`;
}

function articles(entries) {
  return entries.map(entry => `<article>
    <small>${e(writtenAt.format(entry.at))} ET</small>
    <dl>${personalHistoryPrompts(entry).map(([key, prompt]) => `<dt>${e(prompt)}</dt><dd>${e(entry[key])}</dd>`).join("")}</dl>
  </article>`).join("");
}

export function answers({ name, entries }, index) {
  return `<details class="sr-coach-answer"${index ? "" : " open"}>
    <summary>${e(name)}</summary>${articles(entries)}
  </details>`;
}

function seasonRate(days, name) {
  let done = 0;
  let count = 0;
  for (const day of days) {
    if (!day.tracked || day.outsideRoster?.includes(name)) continue;
    if (day.names.includes(name)) { count++; done++; }
    else if (day.pending.includes(name)) count++;
  }
  return count ? `<span class="sr-response-rate"><b>${Math.round(done * 100 / count)}%</b>
    <small>${done}/${count}</small></span>` : '<span class="sr-response-rate">—</span>';
}

function responseRow(name, entries, days) {
  const names = name.trim().split(/\s+/);
  const initials = (names[0][0] + (names.length > 1 ? names.at(-1)[0] : "")).toUpperCase();
  const at = entries?.length && Math.max(...entries.map(item => item.at));
  const cells = `<span class="sr-response-name"><span aria-hidden="true">${e(initials)}</span>${e(name)}</span>
    <span class="sr-response-state ${entries ? "is-complete" : "is-pending"}">
      ${entries ? symbol("check") + "Completed" : symbol("clock") + "Pending"}
    </span>
    <span class="sr-response-time">${at ? e(submissionTime.format(at)) : "—"}</span>
    ${seasonRate(days, name)}${entries ? symbol("down") : ""}`;
  if (!entries) return `<div class="sr-response-row">${cells}</div>`;
  return `<details class="sr-coach-answer" data-sr-author="${e(name)}">
    <summary class="sr-response-row">${cells}</summary>${articles(entries)}
  </details>`;
}

export function reminderPrompt(day) {
  return `<div class="sr-reminder-confirm">
    <p>Remind ${e(new Intl.ListFormat("en").format(day.pending))} on Home about ${displayDate(day.date)}?</p>
    <button type="button" data-sr-cancel-reminder>Cancel</button>
    <button type="button" class="sr-primary" data-sr-send-reminder>Send reminder</button>
  </div>`;
}

export function responseOverview(day, days, entries, coach) {
  const names = participants(day).filter(name => !coach || coach === name);
  const saved = new Map(entries.map(item => [item.name, item.entries]));
  const done = day.names.length;
  const total = done + day.pending.length;
  return `<div class="sr-response-top">
    <div><h2>${icon("calendar")}${displayDate(day.date)}</h2>
      ${total ? `<p><strong>${done} of ${total} completed</strong> · ${day.pending.length} pending</p>` : ""}
    </div>
    ${!coach && day.pending.length ? `<button type="button" data-sr-remind>${symbol("bell")}Remind pending</button>` : ""}
  </div>
  <div data-sr-reminder role="status"></div>
  ${!names.length ? "<p>No coaches assigned for this training day.</p>" : `<div class="sr-responses">
    <div class="sr-response-row sr-response-labels">
      <span>Coach</span><span>Status</span><span>Sent (ET)</span><span>Season rate</span>
    </div>
    ${names.map(name => responseRow(name, saved.get(name), days)).join("")}
  </div>`}`;
}
