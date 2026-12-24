import { sameFocus } from "./process.mjs";

function short(value) {
  const text = value.replace(/\s+/g, " ").trim().replace(/[.!]+$/, "");
  return "“" + (text.length > 100 ? text.slice(0, 97).trimEnd() + "…" : text) + "”";
}

function prompt(item, mine) {
  const quote = short(item.action);
  if (item.status === "completed") return "What changed after " + quote + "?";
  if (mine) return "I took on " + quote + ". What do you still need from me?";
  if (item.owner === "shared") return "Where are we with " + quote + " and what should we do next?";
  return "How is " + quote + " going, and what would help?";
}

// Only the saved meeting and its commitments can seed another conversation.
// Neither listening drafts, private preparations nor inferred outcomes belong here.
export function followThrough(plan, target, date, actorId) {
  const earlier = (plan.meetings || []).filter(m => m.id && m.id !== target.id && m.status === "completed" &&
    m.date <= date && sameFocus(m, target) && (!target.id || target.id === "new" ||
      m.date !== target.date || !target.time || m.time < target.time))
    .sort((a, b) => b.date.localeCompare(a.date) || (b.time || "").localeCompare(a.time || ""));
  const last = earlier.find(m => target.id && m.followUpId === target.id) || earlier[0];
  if (!last) return { lines: [], questions: [] };
  const ids = new Set(earlier.map(m => m.id));
  const relevant = (plan.commitments || []).filter(c => c.action && ids.has(c.meetingId) && sameFocus(c, target));
  const open = relevant.filter(c => c.status === "open").sort((a,b) => a.dueDate.localeCompare(b.dueDate));
  const done = relevant.filter(c => c.status === "completed" && c.completedDate >= last.date && c.completedDate <= date)
    .sort((a,b) => b.completedDate.localeCompare(a.completedDate));
  const own = c => c.owner === "manager" && actorId && c.managerId === actorId;
  const role = c => own(c) ? "Me" : { staff: "Staff", manager: "Manager", shared: "Shared" }[c.owner];
  const lines = [
    ...open.map(c => ["Open", role(c), "Due " + c.dueDate, c.action].join(" · ")),
    ...done.map(c => ["Completed", role(c), c.completedDate, c.action].join(" · ")),
    last.decisions && "Decision · " + last.decisions,
    last.actions,
  ].filter(Boolean);
  const questions = [];
  const first = open.find(own) || open[0];
  if (first) questions.push(prompt(first, own(first)));
  const second = done[0] || open.find(c => c !== first);
  if (second) questions.push(prompt(second, own(second)));
  const decision = last.decisions || last.actions;
  if (decision && questions.length < 2) {
    questions.push("Last time we agreed on " + short(decision.split("\n")[0]) + ". How has that worked out?");
  }
  return { lines, questions };
}
