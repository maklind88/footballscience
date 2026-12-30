import { areaFields, asPlan, meetingFields, owners, profileFields, resolveLibrary, statuses } from "./library.mjs";
import { check, date, existing, fields, minutes, oneOf, text, updateLibrary, upsert } from "./validation.mjs";
import { voiceFields } from "./staff-voice.mjs";
import { pendingCheck } from "./retention.mjs";
import { saveMeeting } from "./process.mjs";

function savePrivate(doc, cmd, now) {
  const kind = oneOf(cmd.kind, ["reflection", "preparation", "leadershipFocus"]);
  const meetingId = text(cmd.meetingId, 60);
  const note = { id: crypto.randomUUID(), kind, meetingId, body: text(cmd.body, 14000, true), createdAt: now };
  if (kind === "leadershipFocus") {
    check(!meetingId && /^\d{4}-\d\d$/.test(cmd.month) && typeof cmd.month === "string");
    note.month = date(cmd.month + "-01").slice(0, 7);
    note.body = text(cmd.body, 500, true);
    note.review = text(cmd.review);
  }
  if (kind === "preparation" && cmd.questions !== undefined) {
    check(Array.isArray(cmd.questions) && cmd.questions.length === 3, "Choose three questions.");
    note.questions = cmd.questions.map(q => text(q, 500, true));
    // Reserve a separate meeting ID. No guide content or private note ID goes into the plan.
    if (!meetingId) note.bookingId = crypto.randomUUID();
    note.areaId = text(cmd.areaId, 60);
    note.afterId = text(cmd.afterId, 60);
    note.templateId = text(cmd.templateId, 60, true);
  }
  return { ...doc, notes: [...(doc.notes || []), note] };
}

function history(state, type, title, details = "", areaId = "", eventDate = state.today, reference = "") {
  state.plan.history.push({
    id: crypto.randomUUID(), type, title, details, areaId, date: eventDate, actorId: state.actorId,
    recordedAt: state.now, reference,
  });
}

function saveArea(state, input) {
  const { plan, library } = state;
  const previous = input.id && existing(plan.areas, input.id);
  check(!previous?.archivedAt, "This area has already been archived.");
  const slot = oneOf(input.slot, ["primary", "secondary"]);
  check(!plan.areas.some(a => !a.archivedAt && a.slot === slot && a.id !== previous?.id),
    "There is already an active area in this focus.");
  const competency = input.competencyId && existing(library.competencies, input.competencyId);
  const area = {
    id: previous?.id || crypto.randomUUID(), slot, name: competency?.name || text(input.name, 120, true),
    competencyId: competency?.id || "", ...fields(input, areaFields),
    status: oneOf(input.status, statuses), startDate: date(input.startDate), reviewDate: date(input.reviewDate),
    strength: input.strength === true,
  };
  check(area.reviewDate >= area.startDate, "Review date must be on or after the start date.");
  check(!plan.experiments.some(x => x.areaId === area.id && x.startDate < area.startDate),
    "The focus must start on or before its first experiment.");
  check(!plan.areas.some(a => !a.archivedAt && a.id !== area.id &&
    (a.name.toLowerCase() === area.name.toLowerCase() || (area.competencyId && a.competencyId === area.competencyId))),
    "Choose a different focus for each development area.");
  plan.areas = upsert(plan.areas, area);
  history(state, "Area", previous ? "Focus updated" : "Focus identified", [area.name, area.desired, area.actions].filter(Boolean).join("\n"),
    area.id, previous ? state.today : area.startDate);
  if (!previous && area.current) plan.history.at(-1).startingPoint = area.current;
  if (area.status !== (previous?.status || statuses[0])) {
    history(state, "Status", area.name, (previous?.status || statuses[0]) + " → " + area.status, area.id);
    if (area.status === "Established") history(state, "Milestone", "Established · " + area.name, area.evidence, area.id);
  }
  if (area.evidence && area.evidence !== previous?.evidence) history(state, "Evidence", area.name, area.evidence, area.id);
}

function archive(state, input) {
  const area = existing(state.plan.areas, input.id);
  check(!area.archivedAt, "This focus is already archived.");
  check(!state.plan.experiments.some(x => x.areaId === area.id && x.status === "active"),
    "Review or end the active experiments before archiving this focus.");
  area.archivedAt = state.now;
  history(state, "Completed", area.name, [area.status, area.evidence, text(input.details)].filter(Boolean).join("\n"), area.id);
}

function link(plan, id) {
  return id ? existing(plan.areas, id).id : "";
}

function saveExperiment(state, input) {
  const { plan, now, actorId } = state;
  const previous = input.id && existing(plan.experiments, input.id);
  const focus = existing(plan.areas, input.areaId);
  check(!focus.archivedAt && (!previous || (previous.status === "active" && previous.areaId === focus.id)),
    "Choose an active focus and experiment.");
  const item = {
    id: previous?.id || crypto.randomUUID(), areaId: focus.id, status: "active",
    createdAt: previous?.createdAt || now, actorId: previous?.actorId || actorId,
    title: text(input.title, 160, true), period: text(input.period, 180),
    behaviour: text(input.behaviour, 1200, true), evidence: text(input.evidence, 1200, true),
    support: text(input.support, 1200), activity: oneOf(input.activity, ["training", "match", "meeting", "any"]),
    startDate: date(input.startDate), reviewDate: date(input.reviewDate),
  };
  check(item.startDate >= focus.startDate && item.reviewDate >= item.startDate,
    "Start on or after the focus start date and review on or after the experiment starts.");
  check(!plan.observations.some(o => o.experimentId === item.id && o.date < item.startDate),
    "The start date cannot move past a linked observation.");
  plan.experiments = upsert(plan.experiments, item);
  history(state, "Experiment", item.title, [previous ? "Updated" : "Planned", item.behaviour, item.evidence,
    item.startDate + " – " + item.reviewDate].join("\n"), focus.id, state.today, item.id);
}

function reviewExperiment(state, input) {
  const trial = existing(state.plan.experiments, input.id);
  check(trial.status === "active", "This experiment is already closed.");
  trial.status = input.cancel === true ? "cancelled" : "completed";
  trial.reviewedAt = state.now;
  trial.reviewedBy = state.actorId;
  if (trial.status === "completed" && input.retentionDate) trial.retentionDate = futureDate(state, input.retentionDate);
  trial.happened = text(input.happened, 4000, true);
  check(trial.status === "cancelled" || trial.startDate <= state.today, "This experiment has not started yet.");
  trial.learned = text(input.learned, 4000, trial.status === "completed");
  trial.keep = text(input.keep);
  trial.change = text(input.change);
  history(state, "Experiment review", trial.title, [trial.status === "completed" ? "Completed" : "Ended early",
    trial.happened, trial.learned, trial.keep, trial.change].filter(Boolean).join("\n"), trial.areaId, state.today, trial.id);
}

function futureDate(state, value) {
  const when = date(value);
  check(when > state.today, "Choose a future date to check again.");
  return when;
}

function changeReminder(state, input) {
  const trial = existing(state.plan.experiments, input.id);
  check(pendingCheck(state.plan, trial), "This reminder is no longer active.");
  trial.retentionDate = input.retentionDate ? futureDate(state, input.retentionDate) : "";
  history(state, "Reminder", trial.title, trial.retentionDate || "Removed", trial.areaId, state.today, trial.id);
}

function addObservation(state, input) {
  const { plan } = state;
  const item = {
    id: crypto.randomUUID(), date: date(input.date), areaId: link(plan, input.areaId),
    observation: text(input.observation, 4000, true), reflection: text(input.reflection), question: text(input.question),
    actorId: state.actorId,
  };
  check(item.date <= state.today, "An observation cannot be in the future.");
  if (input.experimentId) {
    const trial = existing(plan.experiments, input.experimentId);
    check(trial.areaId === item.areaId && item.date >= trial.startDate,
      "Choose an experiment in this focus and check the observation date.");
    if (input.retention === true) {
      check(pendingCheck(plan, trial) && item.date >= trial.retentionDate, "This follow-up is not due or is already recorded.");
      item.retention = true;
      item.context = text(input.context, 160, true);
    } else check(trial.status === "active", "This experiment has ended.");
    item.experimentId = trial.id;
  }
  if (input.attachment) {
    const { id, name, mime, size } = input.attachment;
    check(Number.isSafeInteger(size) && size > 0 && size <= 50 * 1024 ** 2);
    item.attachment = { id: text(id, 80, true), name: text(name, 200, true), mime: text(mime, 140, true), size };
  }
  plan.observations.push(item);
  history(state, "Observation", "Observed behaviour", item.observation, item.areaId, item.date, item.id);
  if (item.reflection) history(state, "Reflection", "Observer’s reflection", item.reflection, item.areaId, item.date, item.id);
  if (item.attachment) history(state, "Evidence", "Attachment", item.attachment.name, item.areaId, item.date, item.id);
}

function linkObservation(state, input) {
  const item = existing(state.plan.observations, input.id);
  const focus = existing(state.plan.areas, input.areaId);
  check(!item.areaId && !focus.archivedAt, "Choose an unlinked observation and an active focus.");
  item.areaId = focus.id;
  for (const entry of state.plan.history) {
    if (entry.reference === item.id && ["Observation", "Evidence", "Reflection"].includes(entry.type)) entry.areaId = focus.id;
  }
  history(state, "Focus linked", focus.name, "Observation from " + item.date, focus.id);
}

function addCommitment(state, input, meetingId = "", mine = false) {
  const { plan } = state;
  check(input && typeof input === "object" && !Array.isArray(input));
  const owner = oneOf(input.owner, Object.keys(owners));
  const item = {
    id: crypto.randomUUID(), action: text(input.action, 1000, true), owner, dueDate: date(input.dueDate),
    areaId: link(plan, input.areaId), meetingId, status: "open", completedDate: "",
    managerId: mine ? state.actorId : plan.managerId || state.actorId,
  };
  plan.commitments.push(item);
  history(state, "Commitment", item.action, owners[owner] + " · Due " + item.dueDate, item.areaId, undefined, item.id);
}

function followUp(state, input) {
  const item = existing(state.plan.commitments, input.id);
  check(item.status === "open", "This commitment has already been closed.");
  item.status = oneOf(input.status, ["completed", "cancelled", "open"]);
  let description;
  if (item.status === "open") {
    const due = date(input.dueDate);
    check(due !== item.dueDate, "Choose a different date to reschedule.");
    description = "Rescheduled from " + item.dueDate + " to " + due;
    item.dueDate = due;
  } else if (item.status === "completed") {
    item.completedDate = state.today;
    description = "Completed";
  } else description = "Cancelled";
  history(state, "Commitment", item.action, [description, text(input.details)].filter(Boolean).join("\n"), item.areaId, undefined, item.id);
}

function recordMeeting(state, input) {
  const { plan, library, today } = state;
  const previous = input.id && existing(plan.meetings, input.id);
  const template = existing(library.templates, input.templateId);
  if (input.bookingId) {
    check(!plan.retiredMeetingIds?.includes(input.bookingId), "This conversation was deleted. Start a new one.");
    check(!previous && !plan.meetings.some(m => m.id === input.bookingId), "This meeting is already booked.");
  }
  const meeting = {
    id: previous?.id || input.bookingId || crypto.randomUUID(), templateId: template.id,
    date: date(input.date), time: text(input.time, 5, true),
    duration: minutes(input.duration, !previous && input.status === "completed" && input.measured === true ? 1 : 5),
    status: oneOf(input.status, ["scheduled", "completed", "cancelled"]),
    areaId: link(plan, input.areaId), managerId: previous?.managerId || plan.managerId || state.actorId,
    notes: text(input.notes, 12000), preparation: previous?.preparation || "", ...fields(input, meetingFields), ...fields({ ...previous, ...input }, voiceFields),
    nextDate: input.nextDate ? date(input.nextDate) : "",
  };
  const clockTime = /^([01]\d|2[0-3]):[0-5]\d$/;
  check(clockTime.test(meeting.time), "Choose a valid time.");
  if (input.nextTime !== undefined) {
    check(meeting.status === "completed" && meeting.nextDate && typeof input.nextTime === "string" &&
      clockTime.test(input.nextTime), "Choose a valid time for the next conversation.");
  }
  if (meeting.status === "completed") meeting.completedBy = state.actorId;
  if (input.approvePreparation === true) meeting.preparation = text(input.preparation, 14000, true);
  check(!previous || previous.status === "scheduled", "This meeting is closed.");
  state.plan = saveMeeting({ plan, meeting, nextTime: input.nextTime, templates: library.templates, today });
  history(state, "Meeting", template.name + " · " + meeting.status,
    [meeting.notes, meeting.discovery, meeting.decisions, meeting.actions].filter(Boolean).join("\n"),
    meeting.areaId, meeting.date, meeting.id);
  if (meeting.reflections) history(state, "Reflection", template.name, meeting.reflections, meeting.areaId, meeting.date, meeting.id);
  for (const item of state.plan.meetings) {
    if (item.id === meeting.id) continue;
    const before = plan.meetings.find(other => other.id === item.id);
    if (before?.status === item.status) continue;
    const label = existing(library.templates, item.templateId).name;
    history(state, "Meeting", label + " · " + item.status, item.date, item.areaId, state.today, item.id);
  }
  if (input.commitments !== undefined) check(Array.isArray(input.commitments));
  if (input.commitments?.length) {
    check(Array.isArray(input.commitments) && input.commitments.length <= 12 && meeting.status === "completed",
      "Complete the meeting before adding commitments.");
    for (const item of input.commitments) addCommitment(state, item, meeting.id);
  }
  const myStep = text(input.myStep, 1000);
  const theirStep = text(input.theirStep, 1000);
  if (myStep || theirStep) {
    check(meeting.status === "completed", "Complete the meeting to save the steps.");
    check((input.commitments?.length || 0) + Number(!!myStep) + Number(!!theirStep) <= 12, "Use up to 12 commitments per meeting.");
    const timing = { areaId: meeting.areaId, dueDate: meeting.nextDate || date(input.stepDue) };
    if (theirStep) addCommitment(state, { ...timing, action: theirStep, owner: "staff" }, meeting.id);
    if (myStep) addCommitment(state, { ...timing, action: myStep, owner: "manager" }, meeting.id, true);
  }
  if (input.approveUpdate === true) {
    check(meeting.status === "completed", "Complete the meeting to update the plan.");
    const area = existing(state.plan.areas, meeting.areaId);
    saveArea(state, {
      ...area, status: input.areaStatus, reviewDate: input.reviewDate || area.reviewDate,
      actions: [area.actions, meeting.actions, theirStep].filter(Boolean).join("\n"),
      evidence: [area.evidence, text(input.evidence)].filter(Boolean).join("\n"),
    });
  }
}

function deleteMeeting(plan, id) {
  check(typeof id === "string" && id && plan.meetings.filter(m => m.id === id).length === 1,
    "Refresh to find the conversation.");
  const meeting = existing(plan.meetings, id);
  check(["completed", "cancelled"].includes(meeting.status), "Cancel a scheduled meeting before deleting it.");

  // A booking and a commitment have their own lifecycle. Only detach the link.
  plan.meetings = plan.meetings.filter(m => m.id !== id);
  for (const source of plan.meetings) {
    if (source.followUpId !== id) continue;
    delete source.followUpId;
    source.nextDate = "";
  }
  for (const task of plan.commitments) {
    if (task.meetingId === id) task.meetingId = "";
  }
  plan.history = plan.history.filter((entry, index, events) => {
    if (entry.type === "Meeting") return entry.reference !== id;
    if (entry.type !== "Reflection") return true;
    if (entry.reference) return entry.reference !== id;
    // Earlier versions wrote the reflection immediately after the meeting,
    // in the same command, without a reference. Never match by date alone.
    const previous = events[index - 1];
    return !(previous?.type === "Meeting" && previous.reference === id &&
      entry.recordedAt && previous.recordedAt === entry.recordedAt && previous.actorId === entry.actorId &&
      previous.date === entry.date && previous.areaId === entry.areaId &&
      ["scheduled", "completed", "cancelled"].some(status => previous.title === entry.title + " · " + status));
  });
  // A private preparation can reserve an ID before booking. Keep only the
  // retired ID so the guide cannot reappear as unused or recreate this meeting.
  (plan.retiredMeetingIds ??= []).push(id);
}

// Only the server selects the document, scope, actor and current version. Never merge a browser document.
export function applyCommand({ document = {}, command, actorId, now, library = {}, staffIds = [] }) {
  check(command && typeof command === "object" && !Array.isArray(command));
  if (command.type === "private") return savePrivate(document, command, now || new Date().toISOString());
  if (command.type === "library") return updateLibrary(document, command);
  const timestamp = now || new Date().toISOString();
  const state = {
    plan: structuredClone(asPlan(document)), actorId, now: timestamp,
    today: timestamp.slice(0, 10), library: resolveLibrary(library),
  };
  const { plan } = state;
  switch (command.type) {
    case "assign":
      check(command.managerId === "" || staffIds.includes(command.managerId), "Select an active manager.");
      history(state, "Profile", command.managerId ? "Manager assigned" : "Manager removed");
      Object.assign(plan.history.at(-1), { previousManagerId: plan.managerId, managerId: command.managerId });
      plan.managerId = command.managerId;
      break;
    case "profile":
      plan.profile = { ...fields(command, profileFields), department: text(command.department, 120), role: text(command.role, 120) };
      history(state, "Profile", "Professional profile updated", plan.profile.ambitions);
      break;
    case "share":
      plan.sharedFeedback = text(command.sharedFeedback);
      history(state, "Feedback", plan.sharedFeedback ? "Feedback shared" : "Feedback withdrawn", plan.sharedFeedback);
      break;
    case "area": saveArea(state, command); break;
    case "archive": archive(state, command); break;
    case "reminder": changeReminder(state, command); break;
    case "experiment": saveExperiment(state, command); break;
    case "reviewExperiment": reviewExperiment(state, command); break;
    case "observation": addObservation(state, command); break;
    case "linkObservation": linkObservation(state, command); break;
    case "meeting": recordMeeting(state, command); break;
    case "deleteMeeting": deleteMeeting(plan, command.id); break;
    case "commitment": addCommitment(state, command); break;
    case "followUp": followUp(state, command); break;
    default: check(false, "Unknown development action.");
  }
  return state.plan;
}
