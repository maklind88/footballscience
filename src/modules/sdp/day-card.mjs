import { dayBrief } from "./day-brief.mjs";
import { icon, personBanner } from "./day-identity.mjs";
import { button, displayDate, e } from "./ui.mjs";

function fact(mark, label, entry, quote = false) {
  if (!entry) return "";
  const body = quote ? "“" + e(entry.text) + "”" : e(entry.text);
  const value = entry.text.length > 230
    ? `<details><summary><span>${e(entry.text.slice(0, 175).trimEnd())}…</span><small>Show less</small></summary><p>${body}</p></details>`
    : `<p>${body}</p>`;
  return `<div class="sd-day-fact">${icon(mark)}<div><strong>${e(label)}
    <small> · ${displayDate(entry.date)}</small></strong>${value}</div></div>`;
}

function evidence({ voice, agreement, observation }) {
  return (voice ? fact("talk", "Staff Voice", voice, true) : fact("talk", "Last agreement", agreement)) +
    fact("eye", "Latest observation", observation);
}

function actionLabel(item) {
  if (item.kind === "meeting") return item.ref ? "Open meeting" : "Schedule conversation";
  return ({ review: "Review focus", retention: "Observe again", experiment: "Review experiment" })[item.kind] || "Follow up";
}

export function dayCard(model, item) {
  const { staff, ref, kind, date, label } = item;
  const row = model.managed.find(r => r.staff.id === staff.id);
  const brief = dayBrief(model, row, item);
  const meeting = kind === "meeting" && row.scheduled.find(m => m.id === ref);
  const start = meeting && date === model.today;
  const when = date === model.today ? "Today" : (item.overdue ? "Overdue · " : "") + displayDate(date);
  const timing = start ? `Today · ${meeting.time} · ${meeting.duration} min` : when;
  const task = kind === "commitment";
  const subject = start ? brief.focus || label.split(" · ")[0] : label;
  const context = evidence(brief);
  const promise = !task && brief.promise;
  const action = start ? ["conversation", "Start conversation"] : [item.action, actionLabel(item)];
  return `<section class="sd-sheet sd-day-card" aria-label="Selected item">
    ${personBanner(staff, row.role)}
    <div class="sd-day-body">
      <div class="sd-timing">${icon("clock")}${task && item.mine ? "My commitment · " : ""}${e(timing)}</div>
      <h2>${e(subject)}</h2>
      ${context || (start ? '<p class="sd-hint">Begin with what they want to work on.</p>' : "")}
      ${promise ? `<div class="sd-promise">
        <div><small>${promise.owner === "shared" ? "Shared commitment" : "You promised"} · ${displayDate(promise.dueDate)}</small>
        <p>${e(promise.action)}</p></div>
        ${button("followUp", "Follow up", promise.id, "quiet", staff.id)}</div>` : ""}
      <div class="sd-card-actions">
        ${button("person", "View profile", staff.id, "quiet")}
        ${start ? button("meeting", "Open meeting", ref, "quiet", staff.id) : ""}
        <button class="primary" type="button" data-action="${action[0]}" data-ref="${e(ref)}" data-person="${e(staff.id)}">
          ${action[1]}${icon("arrow")}</button>
      </div>
    </div>
  </section>`;
}
