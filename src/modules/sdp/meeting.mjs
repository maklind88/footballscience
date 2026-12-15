import { area, button, check, displayDate, e, empty, facts, field, focusSelect, grid, lines, notes, select } from "./ui.mjs";
import { meetingFields, owners, statuses } from "./library.mjs";
import { prepareConversation } from "./guidance.mjs";
import { nextMeeting } from "./process.mjs";
import { selectScheduleEventsForDate } from "../schedule/events.mjs";

function draftText(draft) {
  return [
    "What we discussed last time", draft.last, ...draft.agreements, "",
    "What has changed?", ...draft.observed, ...draft.changes, ...draft.reviews, "", "What remains unexplored?", draft.followUp,
    "", "What might I be missing?", draft.perspective,
    "", "Questions", ...draft.questions, "", "Possible follow-up questions", ...draft.probes,
    "", "What to observe next", draft.observe, "", "Leadership reminder", draft.reminder,
  ].join("\n");
}

export function scheduleContext(source, date) {
  const events = selectScheduleEventsForDate(source, date);
  return events.length ? "Team schedule · " + events.map(i => [i.time, i.title].filter(Boolean).join(" ")).join(" · ") :
    "No team events shown for this day. This meeting stays in Staff Development.";
}

export function guide(model, row, meeting) {
  const { plan, staff } = row;
  const latest = model.privateNotes[staff.id]?.notes.findLast(n => n.kind === "preparation" &&
    n.id && (!n.meetingId || n.meetingId === meeting.id));
  const brief = prepareConversation({ plan, staff, meeting, ...model.library, today: model.today, actorId: model.actorId });
  const template = model.library.templates.find(t => t.id === meeting.templateId);
  const review = ["quarterly", "annual"].includes(template.id);
  const focus = plan.areas.find(a => a.id === meeting.areaId);
  return `<div class="sd-prep">
    <div data-context>
      <span class="sd-eyebrow">${e(focus?.name || "All focus areas")}</span>
      <h3>${brief.since ? "Since your last conversation" : "Before your first conversation"}</h3>
      ${facts({ last: "Previous conversation" }, brief)}
      ${review ? facts({ summary: "Period summary · all focus areas" }, brief) : ""}
      ${brief.agreements.length ? "<h4>Previous agreements</h4>" + lines(brief.agreements) : ""}
      <h4>What has changed?</h4>
      ${brief.observed.length ? lines(brief.observed) : empty("No new observations. Ask for a recent example.")}
      ${brief.changes.length ? "<h4>Completed actions & outcomes</h4>" + lines(brief.changes) : ""}
      ${brief.reviews.length ? "<h4>What we learned from experiments</h4>" + lines(brief.reviews) : ""}
      <h4>What remains unexplored?</h4>
      <p>${e(brief.followUp)}</p>
      ${facts({ perspective: "What might I be missing?" }, brief)}
      <h4>What you promised</h4>
      ${brief.promised.length ? lines(brief.promised) : empty("No open promises for this focus.")}
      <h4>Questions worth exploring</h4>${lines(brief.questions)}
      ${facts({ reminder: "Leadership reminder", observe: "What to observe next" }, brief)}
      <details><summary>Plan, commitments & template</summary>
        ${row.areas.map(a => `<p><strong>${e(a.name)}</strong> · ${e(a.status)} · Review ${displayDate(a.reviewDate)}
          ${a.evidence ? "<br>" + e(a.evidence) : ""}</p>`).join("")}
        ${row.open.length ? "<h4>All open commitments</h4>" + lines(row.open.map(c =>
          owners[c.owner] + " · " + c.action + " · " + displayDate(c.dueDate))) : ""}
        <h4>${e(template.name)}</h4>${lines(template.questions)}
      </details>
    </div>
    <details data-conversation><summary>Prepare Conversation</summary>
      <small>Private draft · Review the questions before you decide what to keep.</small>
      ${latest ? `<details><summary>Saved private guide · ${displayDate(latest.createdAt)}</summary>
        <p>${e(latest.body)}</p>${button("reuse", "Replace draft with saved guide", latest.id)}</details>` : ""}
      ${area("preparation", "Conversation guide", meeting.preparation || draftText(brief), 'maxlength="14000" class="sd-draft"')}
      <div class="sd-tools">${button("savePrivate", "Save privately")}</div>
      <details><summary>Optional AI questions</summary>
        <p class="sd-hint">If enabled, selected profile, plan, meeting and observation text goes to your organisation’s configured AI provider. Free text may identify a person. Private notes and files stay here.</p>
        ${button("suggest", "Request AI questions")}<div data-suggestions role="status"></div>
      </details>
      ${check("approvePreparation", "I approve including this edited guide in the formal meeting record", false)}
    </details></div>`;
}

function completed(model, row, meeting) {
  const title = model.library.templates.find(t => t.id === meeting.templateId).name;
  const items = row.plan.commitments.filter(c => c.meetingId === meeting.id);
  return [title, `<p>${displayDate(meeting.date)} · ${e(meeting.time)} · ${meeting.duration} min · ${e(meeting.status)}</p>
    ${facts({ preparation: "Approved conversation guide", notes: "Notes", ...meetingFields, nextDate: "Follow-up" }, meeting)}
    ${items.length ? lines(items.map(c => owners[c.owner] + " · " + c.action + " · " + c.status)) : ""}
    ${meeting.status === "completed" ? button("reflection", "Leadership reflection", meeting.id, "", row.staff.id) : ""}`, ""];
}

export function suggestFollowUp(model, row, meeting) {
  const suggested = nextMeeting({ meetings: [...row.plan.meetings.filter(m =>
    m.id !== meeting.id && (m.status === "scheduled" ? m.date > meeting.date : m.date <= meeting.date)),
    { ...meeting, status: "completed" }] }, model.library.templates, model.today).date;
  // An overdue review stays visible in Overview. Do not book it in the past by default.
  return suggested > meeting.date && suggested >= model.today ? suggested : "";
}

export function updateFields(row, id) {
  const a = row.areas.find(i => i.id === id);
  if (!a) return "";
  return `<fieldset><legend>Plan update · ${e(a.name)}</legend>
    ${grid(select("areaStatus", "Development status", statuses, a.status) + field("reviewDate", "Review date", a.reviewDate, "date"))}
    ${area("evidence", "New evidence")}
    ${check("approveUpdate", "Apply this status, review date, evidence and agreed actions to the focus", false)}
  </fieldset>`;
}

export function meetingContents(model, row, ref, getSchedule) {
  const previous = row.plan.meetings.find(m => m.id === ref);
  if (previous && previous.status !== "scheduled") return completed(model, row, previous);
  const meeting = previous || {
    date: ref === "new" || row.suggestion.date < model.today ? model.today : row.suggestion.date,
    time: "10:00", templateId: row.suggestion.templateId, areaId: row.areas.length === 1 ? row.areas[0].id : "",
  };
  const template = model.library.templates.find(t => t.id === meeting.templateId);
  return [previous ? "Development meeting" : "New development meeting",
    `${grid(select("templateId", "Meeting type", model.library.templates.map(t => [t.id, t.name]), template.id) +
      field("duration", "Minutes", meeting.duration || template.duration, "number", "min=5 max=480 required"))}
    ${grid(field("date", "Meeting date", meeting.date, "date", "required") +
      field("time", "Start time", meeting.time, "time", "required"))}
    <small data-schedule>${e(scheduleContext(getSchedule(), meeting.date))}</small>
    ${focusSelect(row.plan, meeting.areaId)}
    <button type="button" data-mode="start">Conversation Mode</button>
    <section data-live-view hidden></section>
    <section data-brief>${guide(model, row, meeting)}</section>
    ${area("notes", "Conversation notes", meeting.notes, 'maxlength="12000" placeholder="Use this space during the conversation or return afterwards."')}
    <button type="button" class="primary" data-mode="finish" hidden>Finish conversation</button>
    <details data-outcome><summary>After the meeting</summary>
      <p class="sd-hint">Review next steps and the follow-up date, then choose Complete meeting.</p>
      ${grid(notes(meetingFields, meeting))}
      <div data-commitments></div>${button("addCommitment", "Add commitment")}
      ${field("nextDate", "Book next follow-up", meeting.nextDate || suggestFollowUp(model, row, meeting), "date")}
      <small>Booked on completion. Clear the date to leave it as a suggestion.</small>
      <div data-update>${updateFields(row, meeting.areaId)}</div>
    </details>
    ${previous ? check("cancelMeeting", "Cancel this meeting and retain its history", false) : ""}
    <small>Use Save to keep a scheduled meeting or draft notes. Complete meeting records decisions and books the follow-up.</small>`,
    "Save", '<button type="submit" name="finish" value="yes" class="primary">Complete meeting</button>'];
}

export function calendarFile(meeting) {
  const start = new Date(meeting.date + "T" + meeting.time + ":00");
  const end = new Date(start.getTime() + meeting.duration * 60000);
  const stamp = d => d.toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");
  return ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Football Science//SDP//EN", "BEGIN:VEVENT",
    "UID:" + meeting.id + "@footballscience.xyz", "DTSTAMP:" + stamp(new Date()), "DTSTART:" + stamp(start),
    "DTEND:" + stamp(end), "CLASS:PRIVATE", "SUMMARY:Development meeting", "BEGIN:VALARM", "TRIGGER:-PT30M",
    "ACTION:DISPLAY", "DESCRIPTION:Development meeting", "END:VALARM", "END:VEVENT", "END:VCALENDAR", ""].join("\r\n");
}
