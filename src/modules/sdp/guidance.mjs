import { followThrough } from "./assistant-follow-up.mjs";
import { isMyCommitment } from "./selectors.mjs";
import { templates as defaults } from "./templates.mjs";
import { nextMeeting, shiftMonths } from "./process.mjs";

export const reflectionQuestions = Object.freeze([
  "Did I listen more than I spoke?",
  "Did I help the person discover their own answers?",
  "Did I challenge them enough?",
  "Did I understand their perspective?",
  "Did they leave with greater clarity and ownership?",
  "What could I do better next time?",
]);

function excerpt(text, length = 120) {
  const value = String(text || "").replace(/\s+/g, " ").trim();
  return value.length > length ? value.slice(0, length - 1).trimEnd() + "…" : value;
}

const recentFirst = (a, b) => b.date.localeCompare(a.date) || (b.time || "").localeCompare(a.time || "");
const unique = items => [...new Set(items.filter(Boolean))];
const quote = value => "“" + excerpt(value, 86) + "”";

function previousConversation(last) {
  if (!last) return "No previous conversation is documented.";
  const highlights = unique([last.reflections, last.discovery, last.decisions, last.actions, last.notes])
    .slice(0, 3).map(text => excerpt(text));
  return [last.date, ...(highlights.length ? highlights : ["No summary recorded."])].join(" · ");
}

function followUps(open, areas, observations, today) {
  const responsibilities = { manager: "Manager", staff: "Staff member", shared: "Shared" };
  const rows = open.slice(0, 4).map(item =>
    [responsibilities[item.owner], excerpt(item.action, 84), (item.dueDate < today ? "overdue " : "due ") + item.dueDate].join(" · ")
  );
  if (open.length > 4) rows.push("Plus " + (open.length - 4) + " other open commitments.");
  for (const area of areas) {
    if (area.reviewDate) rows.push(excerpt(area.name) + " · review " + area.reviewDate);
  }
  for (const question of unique(observations.map(o => o.question)).slice(0, 4)) {
    rows.unshift("Recorded question · " + excerpt(question, 220));
  }
  return rows.join("\n") || "No open follow-ups recorded. Ask what needs attention now.";
}

function reviewSummary({ plan, template, completed, observations, date }) {
  if (!["annual", "quarterly"].includes(template.id)) {
    const observation = observations[0];
    return observation ? ["Observed", observation.date, excerpt(observation.observation)].join(" · ") :
      "No observation for this conversation. Invite a recent example from their work.";
  }
  const months = template.interval || (template.id === "annual" ? 12 : 3);
  const start = shiftMonths(date, -months);
  const period = value => value && value.slice(0, 10) >= start && value.slice(0, 10) <= date;
  // Deliberately omit unstructured audit details, private drafts, manager reflections and files.
  const records = [
    ...completed.map(m => [m.date, "Meeting", m.decisions || m.reflections || m.actions || m.discovery || m.notes]),
    ...observations.map(o => [o.date, "Observed", o.observation]),
    ...(plan.commitments || []).filter(c => c.status === "completed").map(c => [c.completedDate, "Completed", c.action]),
    ...(plan.history || []).filter(h => ["Milestone", "Evidence"].includes(h.type) && h.areaId && !h.reference)
      .map(h => [h.date, h.type, h.details || h.title]),
    ...(plan.areas || []).filter(a => a.archivedAt).map(a => [a.archivedAt.slice(0, 10), "Focus archived", a.name]),
  ].filter(([day, , text]) => period(day) && text).sort(([a], [b]) => a.localeCompare(b));
  // Include early and recent evidence even when most entries are clustered near the review.
  const selected = records.length > 5 ? [...records.slice(0, 2), ...records.slice(-3)] : records;
  return [start + " – " + date, ...selected.map(([day, label, text]) => [day, label, excerpt(text, 90)].join(" · ")),
    ...(!selected.length ? ["No dated examples recorded in this period."] : [])].join("\n");
}

function conversationQuestions({ profile, staff, area, competency, open, observation, template, last }) {
  const role = profile.role || staff.title || staff.role;
  const theme = area?.name;
  const independent = open.find(item => item.owner !== "manager");
  const strength = profile.strengths && "Where could you put " + quote(profile.strengths) + " to use in a new situation?";
  const ambition = profile.ambitions && "What would a first step towards " + quote(profile.ambitions) + " look like?";
  const recent = observation && "Thinking about " + observation.date + ", what stood out to you in " +
    quote(observation.observation) + "?";
  const focus = theme && "Which moment this week would you revisit to explore " + quote(theme) + "?";
  const evidence = area?.evidence && "What does " + quote(area.evidence) + " tell you about what has changed?";
  const commitment = independent && "Where do things stand with " + quote(independent.action) + "?";
  const support = (profile.support || area?.support) && "What would useful support from me look like in practice?";
  const rolePrompt = role && "Which part of your work as " + excerpt(role, 68) + " would you like to explore?";
  const first = template.id === "initial";
  const review = ["annual", "quarterly"].includes(template.id);
  const prompts = !last && template.id === "monthly"
    ? template.questions.filter(q => q !== defaults.find(t => t.id === "monthly").questions[0])
    : template.questions;
  const questions = unique([
    prompts[0],
    first ? ambition || rolePrompt : recent || focus || rolePrompt,
    review ? evidence || strength : first ? strength || focus : commitment || evidence,
    competency?.questions?.[0],
    review ? ambition : support,
    focus, commitment, strength, ambition, ...prompts,
    "Which example would help us understand that better?",
    "What would you like to try next?",
    "How will you know what changed?",
  ]);
  return questions.slice(0, 5);
}

function outcomes(plan, matches, since, until) {
  return (plan.commitments || []).filter(c => c.status === "completed" && matches(c) &&
    c.completedDate >= since && c.completedDate <= until).sort((a,b) => b.completedDate.localeCompare(a.completedDate))
    .slice(0, 3).map(c => {
      const record = c.id && plan.history?.findLast(h => h.type === "Commitment" && h.reference === c.id &&
        h.date === c.completedDate && h.details?.startsWith("Completed\n"));
      return [c.completedDate, excerpt(c.action), record && excerpt(record.details.slice("Completed\n".length), 220)].filter(Boolean).join(" · ");
    });
}

export function prepareConversation({ plan, staff = {}, meeting, templates = defaults, competencies = [], today, actorId }) {
  const target = meeting || nextMeeting(plan, templates, today);
  const date = meeting?.date && meeting.date < today ? meeting.date : today;
  const template = templates.find(t => t.id === target.templateId) || templates[0];
  const completed = (plan.meetings || []).filter(m => m.status === "completed" && m.date <= date &&
    m.id !== target.id && (m.date !== target.date || !target.time || m.time < target.time)).sort(recentFirst);
  const matches = item => !target.areaId || item.areaId === target.areaId;
  // A later meeting on a different focus must not move this starting point.
  const last = completed.find(matches) || completed.find(m => !m.areaId);
  const since = last?.date || "";
  // Observations have no time. Include the conversation date and show dates explicitly.
  const observations = (plan.observations || []).filter(o => o.date <= date && matches(o)).reverse().sort(recentFirst);
  const recent = observations.filter(o => o.date >= since);
  const changes = outcomes(plan, matches, since, date);
  const reviews = (plan.experiments || []).filter(x => x.status === "completed" && matches(x) &&
    x.reviewedAt?.slice(0, 10) >= since && x.reviewedAt.slice(0, 10) <= date)
    .sort((a,b) => b.reviewedAt.localeCompare(a.reviewedAt)).slice(0, 3)
    .map(x => x.reviewedAt.slice(0, 10) + " · " + excerpt(x.title) + " · " + excerpt(x.learned, 220));
  const open = (plan.commitments || []).filter(c => c.status === "open").sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  const areas = (plan.areas || []).filter(a => !a.archivedAt);
  const area = target.areaId ? plan.areas?.find(a => a.id === target.areaId) :
    areas.find(a => a.slot === "primary") || areas[0];
  const relevant = open.filter(matches);
  const myPart = relevant.filter(c => actorId ? isMyCommitment(c, staff.id, actorId) : c.owner !== "staff");
  const competency = competencies.find(c => c.id === area?.competencyId);
  const observation = recent[0];
  const experiment = (plan.experiments || []).find(x => x.status === "active" && x.areaId === area?.id &&
    x.startDate <= date && date <= x.reviewDate);
  const behaviour = experiment?.behaviour || area?.actions?.trim().split("\n").filter(Boolean).at(-1) || area?.desired || competency?.behaviours?.[0];
  const support = myPart[0];
  const profile = plan.profile || {};
  return {
    followThrough: followThrough(plan, target, date, actorId),
    last: previousConversation(last),
    agreements: unique([last?.decisions, last?.actions]).map(line => excerpt(line, 220)),
    questionsToRevisit: unique(recent.map(o => o.question)).slice(0, 4).map(q => excerpt(q, 220)),
    perspective: observation ? "What might the person who was there have noticed that you missed? Ask before interpreting the observation." :
      "Whose perspective would help you understand this focus? Ask for their example first.",
    since, previousId: last?.id, changes, reviews,
    observed: recent.slice(0, 5).map(o => [o.date, excerpt(o.observation, 220)].filter(Boolean).join(" · ")),
    promised: myPart.map(c => c.dueDate + " · " + excerpt(c.action)),
    followUp: followUps(relevant, areas.filter(a => !target.areaId || a.id === target.areaId), recent, today),
    questions: conversationQuestions({ profile, staff, area, competency, open: relevant, observation, template, last }),
    probes: [
      area?.desired ? "How would you recognise " + quote(area.desired) + " in a real situation?" : "What happened just before that?",
      area?.why ? "What makes " + quote(area.why) + " important to you now?" : "What other explanation might fit?",
      changes.length ? "What changed after you tried it, and what did you see that tells you so?" :
        "What would you choose to do next, and when should we check in?",
    ],
    observe: behaviour ? "Use " + quote(behaviour) + " as a prompt. Note what happens before and after." :
      "Agree on one situation to observe. Capture the words or actions you notice and ask how they experienced it.",
    reminder: support ? "Start with your part in " + quote(support.action) + ". Ask what support is still needed." :
      "Let them describe the moment first. Ask what you might be missing before offering your view.",
    summary: reviewSummary({ plan, template, completed, observations: ["annual", "quarterly"].includes(template.id) ?
      (plan.observations || []) : recent, date }),
  };
}
