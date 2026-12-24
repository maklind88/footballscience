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
  return "How did it go with " + quote + "?";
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
  const step = c => {
    const status = c.status === "completed" ? "Completed" : "Open";
    const when = c.status === "completed" ? c.completedDate : "Due " + c.dueDate;
    const owner = role(c);
    return { status, owner, date: c.completedDate || c.dueDate, text: c.action, line: [status, owner, when, c.action].join(" · ") };
  };
  const recorded = [
    ...String(last.decisions || "").split("\n").filter(Boolean).map(text => ({ status: "Decision", text, line: "Decision · " + text })),
    ...String(last.actions || "").split("\n").filter(Boolean).map(text => ({ status: "Agreed", text, line: text })),
  ];
  const lines = [...open.map(step), ...done.map(step), ...recorded].map(row => row.line);
  // Keep older open commitments in history. The opening prompt and recap refer
  // to the linked meeting, or the most recent one for this exact focus.
  const pending = open.filter(c => c.meetingId === last.id);
  const completed = done.filter(c => c.meetingId === last.id);
  const first = pending.find(own) || pending[0];
  const next = pending.find(c => c !== first);
  const rows = [completed[0], first, next, completed[1]].filter(Boolean).map(step);
  const items = [...rows, ...recorded].filter((row, index, all) =>
    all.findIndex(item => item.text === row.text && item.owner === row.owner) === index).slice(0, 2);
  const questions = [];
  if (first) questions.push(prompt(first, own(first)));
  const second = completed[0] || next;
  if (second) questions.push(prompt(second, own(second)));
  if (recorded.length && questions.length < 2) {
    questions.push("We agreed on " + short(recorded[0].text) + ". How has that worked out?");
  }
  if (!questions.length && open.length) {
    const previous = open.find(own) || open[0];
    questions.push(prompt(previous, own(previous)));
  }
  const lastTime = { date: last.date, linked: last !== earlier[0], items };
  return { lines, questions, lastTime };
}
