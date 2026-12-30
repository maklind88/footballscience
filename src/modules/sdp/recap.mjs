import { icon } from "./day-identity.mjs";
import { sameFocus } from "./process.mjs";
import { button, displayDate, e } from "./ui.mjs";

function managedPlan(model, staffId) {
  const rows = model?.managed?.filter(r => r.staff.id === staffId && r.staff.canManage);
  return rows?.length === 1 ? rows[0].plan : null;
}

// The write returns no meeting ID. Only the very next version can confirm a new
// completion. A date match alone could pick an old record after a failed refresh.
export function savedConversation(before, after, staffId, command) {
  if (command?.type !== "meeting" || command.status !== "completed" || !staffId ||
    !before?.teamId || before.teamId !== after?.teamId || !before.actorId ||
    before.actorId !== after.actorId || before.admin !== after.admin) return null;

  const prior = managedPlan(before, staffId);
  const saved = managedPlan(after, staffId);
  if (!prior || !saved || !Number.isSafeInteger(prior.version) || saved.version !== prior.version + 1) return null;

  const expectedId = command.id || command.bookingId;
  const matches = saved.meetings.filter(m => m.id && (!expectedId || m.id === expectedId) &&
    m.status === "completed" && m.completedBy === after.actorId && m.date === command.date &&
    m.time === command.time && m.templateId === command.templateId && sameFocus(m, command) &&
    (m.nextDate || "") === (command.nextDate || ""));
  if (matches.length !== 1) return null;
  const [meeting] = matches;
  if (saved.meetings.filter(m => m.id === meeting.id).length !== 1) return null;
  const previous = prior.meetings.filter(m => m.id === meeting.id);
  if (command.id) return previous.length === 1 && previous[0].status === "scheduled" ? meeting : null;
  return previous.length ? null : meeting;
}

function followUp(plan, meeting) {
  if (!meeting.nextDate) return null;
  // Reusing an independent appointment leaves followUpId empty. Use the
  // scheduled time of that appointment, never the time of the conversation.
  const matches = plan.meetings.filter(m => m.status === "scheduled" && m.date === meeting.nextDate &&
    sameFocus(m, meeting) && (!meeting.followUpId || meeting.followUpId === m.id));
  return matches.length === 1 ? matches[0] : null;
}

function ownerLabel(item, staff, actorId) {
  if (item.owner === "shared") return "Shared next step";
  if (item.owner === "staff") return staff.name.trim().split(/\s+/)[0] + "’s next step";
  return item.managerId === actorId ? "My next step" : "Manager’s next step";
}

export function recap(model, row, meeting) {
  if (!model?.actorId || !model.teamId || !row?.staff?.id || !row.staff.canManage || !meeting?.id ||
    meeting.status !== "completed" ||
    meeting.completedBy !== model.actorId || managedPlan(model, row.staff.id) !== row.plan ||
    !row.plan.meetings.includes(meeting)) return "";

  const { plan, staff } = row;
  const steps = plan.commitments.filter(c => c.meetingId === meeting.id && c.status === "open");
  const booking = followUp(plan, meeting);
  const facts = steps.map(c => `<div><dt>${e(ownerLabel(c, staff, model.actorId))}
    <small>· ${displayDate(c.dueDate)}</small></dt><dd>${e(c.action)}</dd></div>`);
  const decision = meeting.decisions?.trim();
  if (decision) facts.unshift(`<div><dt>Decision</dt><dd>${e(decision)}</dd></div>`);
  if (booking) facts.push(`<div><dt>Next conversation</dt>
    <dd>${displayDate(booking.date)} · ${e(booking.time)}</dd></div>`);

  return `<div class="sd-recap-body">
    <p class="sd-recap-saved">${icon("tick")}Conversation saved</p>
    <h2 id="sd-recap-title">${facts.length ? "What we agreed" : "Conversation complete"}</h2>
    ${facts.length ? `<dl class="sd-recap-facts">${facts.join("")}</dl>` : ""}
    <div class="sd-line sd-recap-actions">
      ${button("person", "View profile", staff.id, "quiet")}
      ${button("reflection", "Leadership reflection", meeting.id, "quiet", staff.id)}
      ${button("page", "Back to Today", "overview", "primary")}
    </div></div>`;
}
