import { area, button, check, displayDate, e, empty, facts, field, focusSelect, grid, lines, notes, select } from "./ui.mjs";
import { meetingFields, owners, statuses } from "./library.mjs";
import { later } from "./retention.mjs";
import { voiceFields, voiceForm, voiceQuotes } from "./staff-voice.mjs";
import { defaultArea, matchingGuide, priorityEditor } from "./priorities.mjs";
import { prepareConversation } from "./guidance.mjs";
import { nextMeeting, sameFocus } from "./process.mjs";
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
  const latest = matchingGuide(model, row, meeting) || model.privateNotes[staff.id]?.notes.findLast(n =>
    n.kind === "preparation" && n.id && !n.questions && (!n.meetingId || n.meetingId === meeting.id));
  const brief = prepareConversation({ plan, staff, meeting, ...model.library, today: model.today, actorId: model.actorId });
  const template = model.library.templates.find(t => t.id === meeting.templateId);
  const review = ["quarterly", "annual"].includes(template.id);
  const focus = plan.areas.find(a => a.id === meeting.areaId);
  return `<div class="sd-prep">
    <details class="sd-background"><summary>Previous conversations & observations</summary>
    <div data-context>
      <span class="sd-eyebrow">${e(focus?.name || "All focus areas")}</span>
      <h3>${brief.since ? "Since your last conversation" : "Before your first conversation"}</h3>
      ${facts({ last: "Previous conversation" }, brief)}
      ${brief.previousId ? voiceQuotes({ meetings: plan.meetings.filter(m => m.id === brief.previousId) }, () => true) : ""}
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

      ${facts({ reminder: "Leadership reminder", observe: "What to observe next" }, brief)}
      <details><summary>Plan, commitments & template</summary>
        ${row.areas.map(a => `<p><strong>${e(a.name)}</strong> · ${e(a.status)} · Review ${displayDate(a.reviewDate)}
          ${a.evidence ? "<br>" + e(a.evidence) : ""}</p>`).join("")}
        ${row.open.length ? "<h4>All open commitments</h4>" + lines(row.open.map(c =>
          owners[c.owner] + " · " + c.action + " · " + displayDate(c.dueDate))) : ""}
        <h4>${e(template.name)}</h4>${lines(template.questions)}
      </details>
    </div></details>
    <details data-conversation><summary>Prepare Conversation</summary>
      ${priorityEditor(model, row, meeting, brief)}
      <details data-full-guide><summary>Private guide & notes</summary>
      <div data-saved-guide>${latest ? `<details><summary>Saved private guide · ${displayDate(latest.createdAt)}</summary>
        <p>${e(latest.body)}</p>${button("reuse", "Replace draft with saved guide", latest.id)}</details>` : ""}</div>
      ${area("preparation", "Conversation guide", meeting.preparation || draftText(brief), 'maxlength="14000" class="sd-draft"')}
      ${check("approvePreparation", "Include this guide in the formal meeting record", false)}
      </details>
      <details><summary>Optional AI questions</summary>
        <p class="sd-hint">If enabled, selected profile, plan, meeting and observation text goes to your organisation’s configured AI provider. Free text may identify a person. Private notes and files stay here.</p>
        ${button("suggest", "Request AI questions")}<div data-suggestions role="status"></div>
      </details>

    </details></div>`;
}

function completed(model, row, meeting) {
  const title = model.library.templates.find(t => t.id === meeting.templateId).name;
  const items = row.plan.commitments.filter(c => c.meetingId === meeting.id);
  return [title, `<p>${displayDate(meeting.date)} · ${e(meeting.time)} · ${meeting.duration} min · ${e(meeting.status)}</p>
    ${facts({ preparation: "Approved conversation guide", notes: "Notes", ...meetingFields, ...voiceFields, nextDate: "Follow-up" }, meeting)}
    ${items.length ? lines(items.map(c => owners[c.owner] + " · " + c.action + " · " + c.status)) : ""}
    ${meeting.status === "completed" ? button("reflection", "Leadership reflection", meeting.id, "", row.staff.id) : ""}`, ""];
}

export function suggestFollowUp(model, row, meeting) {
  const suggested = nextMeeting({ meetings: [...row.plan.meetings.filter(m =>
    m.id !== meeting.id && (m.status === "scheduled" ? m.date > meeting.date && sameFocus(m, meeting) : m.date <= meeting.date)),
    { ...meeting, status: "completed" }] }, model.library.templates, model.today).date;
  const booked = row.plan.meetings.filter(m => m.status === "scheduled" && m.date === suggested);
  if (booked.length && !booked.some(m => sameFocus(m, meeting))) return "";
  // An overdue review stays visible in Today. Do not book it in the past by default.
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
    time: "10:00", templateId: row.suggestion.templateId, areaId: defaultArea(model, row),
  };
  const template = model.library.templates.find(t => t.id === meeting.templateId);
  const nextDate = meeting.nextDate || "";
  return [previous ? "Development meeting" : "New development meeting",
    `<details data-booking-settings><summary>Meeting settings · ${displayDate(meeting.date)}</summary>
    ${grid(select("templateId", "Meeting type", model.library.templates.map(t => [t.id, t.name]), template.id) +
      field("duration", "Minutes", meeting.duration || template.duration, "number", "min=5 max=480 required"))}
    ${grid(field("date", "Meeting date", meeting.date, "date", "required") +
      field("time", "Start time", meeting.time, "time", "required"))}
    <div class="sd-line" role="status" data-slot-warning hidden></div>
    <small data-schedule>${e(scheduleContext(getSchedule(), meeting.date))}</small></details>
    ${focusSelect(row.plan, meeting.areaId)}
    <section data-live-view hidden></section>
    <section data-brief>${guide(model, row, meeting)}</section>
    ${area("notes", "Conversation notes · Optional", meeting.notes, 'maxlength="12000" placeholder="What do you want to remember?"')}
    <div class="sd-line" data-live-actions hidden>
      <button type="button" class="quiet" data-mode="back">Back to preparation</button>
      <button type="button" class="quiet" data-finish data-mode="finish">Finish conversation</button>
    </div>
    <details data-outcome><summary>After the meeting</summary>
      <div class="sd-close-heading">
        <div class="sd-line">
          <button type="button" class="quiet" data-mode="start"><span aria-hidden="true">‹</span> Back to notes</button>
          ${button("close", "Close", "", "quiet")}
        </div>
        <div data-close-person></div><h3 id="sd-agreement-title">What did you agree?</h3>
      </div>
      ${grid(field("theirStep", "Their next step", "", "text", 'maxlength="1000" placeholder="Optional"') +
        field("myStep", "My next step", "", "text", 'maxlength="1000" placeholder="Optional"'))}
      <label class="sd-check"><input type="checkbox" data-book-next data-suggested-date="${e(suggestFollowUp(model, row, meeting))}"${nextDate ? " checked" : ""}>
        <span data-book-label>Book the next conversation</span></label>
      <div data-next-slot>
        <input name="nextDate" type="date" aria-label="Next conversation date" value="${e(nextDate)}">
        <input name="nextTime" type="time" aria-label="Next conversation time" value="${e(meeting.time)}">
      </div>
      <small data-booking role="status" hidden></small>
      <div hidden data-step-due>${field("stepDue", "Steps due", later(model.today, 7), "date", "disabled required")}</div>
      <details data-more-outcome><summary>More details</summary>
        ${area("discovery", "Main takeaway", meeting.discovery, 'maxlength="4000" placeholder="What stood out?"')}
        ${voiceForm(meeting)}
        <h4>Meeting record</h4>
        ${grid(notes({ reflections: meetingFields.reflections, decisions: meetingFields.decisions, actions: meetingFields.actions }, meeting))}
        <div data-commitments></div>${button("addCommitment", "Add commitment")}
        <div data-update>${updateFields(row, meeting.areaId)}</div>
      </details>
    </details>
    ${previous ? check("cancelMeeting", "Cancel this meeting and retain its history", false) : ""}
    <small data-meeting-hint>Save keeps a booking. Open After the meeting to record the outcome.</small>`,
    "Save", button("savePrivate", "Save privately", "", "quiet") +
      '<button type="button" data-mode="start" class="primary">Conversation Mode</button>' +
      '<button type="submit" name="finish" value="yes" class="primary">Complete conversation</button>'];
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
