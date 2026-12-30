import { asPlan, resolveLibrary } from "./library.mjs";
import { pendingCheck } from "./retention.mjs";
import { nextMeeting, nextScheduled } from "./process.mjs";
import { formatScheduleDateValue, parseScheduleDateValue } from "../schedule/events.mjs";

export function isMyCommitment(item, staffId, actorId) {
  return (item.owner !== "staff" && item.managerId === actorId) ||
    (item.owner !== "manager" && staffId === actorId);
}

export function selectStaff(data, today, time) {
  const library = resolveLibrary(data.library);
  const soon = parseScheduleDateValue(today);
  soon.setDate(soon.getDate() + 7);
  const horizon = formatScheduleDateValue(soon);
  const rows = data.staff.map(staff => {
    const plan = asPlan(data.plans[staff.id]);
    const areas = plan.areas.filter(a => !a.archivedAt);
    const meetings = [...plan.meetings].sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
    const last = meetings.findLast(m => m.status === "completed");
    const scheduled = meetings.filter(m => m.status === "scheduled");
    const open = plan.commitments.filter(c => c.status === "open");
    const suggestion = nextMeeting(plan, library.templates, today, time);
    const attention = [];
    function add(kind, action, label, date = "", ref = "", mine = false, time = "") {
      attention.push({ kind, action, staff, ref, label, date, time, mine, overdue: Boolean(date && date < today) });
    }
    if (staff.canManage) {
      if (!areas.length) add("plan", "person", "No active development plan");
      if (!scheduled.length) add("meeting", "meeting", "Arrange " +
        library.templates.find(t => t.id === suggestion.templateId).name, last ? suggestion.date : "");
      for (const meeting of scheduled.filter(m => m.date <= horizon)) {
        add("meeting", "meeting", library.templates.find(t => t.id === meeting.templateId).name + " · " + meeting.time, meeting.date, meeting.id, false, meeting.time);
      }
      for (const area of areas.filter(a => a.reviewDate <= horizon)) {
        add("review", "area", "Review " + area.name, area.reviewDate, area.id);
      }
      for (const trial of plan.experiments.filter(x => x.status === "active" && x.reviewDate <= horizon)) {
        add("experiment", "reviewExperiment", "Review experiment · " + trial.title, trial.reviewDate, trial.id);
      }
      for (const trial of plan.experiments.filter(x => pendingCheck(plan, x) && x.retentionDate <= horizon)) {
        add("retention", "retention", "Observe again · " + trial.title, trial.retentionDate, trial.id);
      }
      for (const item of open) {
        const mine = isMyCommitment(item, staff.id, data.actorId);
        add("commitment", "followUp", item.action, item.dueDate, item.id, mine);
      }
    }
    return {
      staff, plan, last, scheduled, nextBooked: nextScheduled(scheduled, today, time),
      suggestion, areas, open, attention,
      department: plan.profile.department || staff.department, role: plan.profile.role || staff.role,
    };
  });
  const managed = rows.filter(r => r.staff.canManage);
  const attention = managed.flatMap(r => r.attention).sort((a, b) =>
    (a.date || today).localeCompare(b.date || today) || Number(b.mine) - Number(a.mine));
  const upcoming = managed.flatMap(r => r.scheduled.filter(m => m.date >= today).map(m => ({ ...m, staff: r.staff })))
    .sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
  const counts = [
    ["Total staff members", rows.length], ["With active plans", managed.filter(r => r.areas.length).length],
    ["Active development areas", managed.reduce((n, r) => n + r.areas.length, 0)],
    ["Areas due for review", attention.filter(i => i.kind === "review" && i.date <= today).length],
    ["Upcoming meetings", upcoming.length], ["Overdue meetings", attention.filter(i => i.kind === "meeting" && i.overdue).length],
    ["Open commitments", attention.filter(i => i.kind === "commitment").length],
    ["My commitments", attention.filter(i => i.mine).length],
  ];
  return { ...data, rows, managed, attention, counts, upcoming, library, today, horizon };
}
