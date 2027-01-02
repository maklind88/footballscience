import { openRequests, unansweredQuestions } from "./nutrition-state.mjs";
import { wasDeclined } from "./nutrition-conversation-state.mjs";
import { requestSlot } from "./nutrition-request-review.mjs";

// Keep the original week and message index for all reads and writes. Dates
// describe the meal, not when the player sent a message.
function compareMealDates(a, b, today) {
  if (a >= today && b >= today) return a.localeCompare(b);
  return b.localeCompare(a);
}

export function conversations({ roster, data, today }) {
  const players = new Map(roster.map(p => [p.id, p]));
  return Object.entries(data.plans).flatMap(([key, plan]) => {
    const player = players.get(key.slice(0, -11));
    const latest = plan.chat?.at(-1);
    if (!player || !latest) return [];
    const open = openRequests(plan);
    const questions = unansweredQuestions(plan);
    const unread = plan.pending && latest.type !== "Reply";
    const pending = unread && [...questions, ...open].find(item => item.index === plan.chat.length - 1);
    const subject = pending || questions[0] || open[0] || latest;
    return [{ player, key, plan, latest, subject, open, questions, unread: !!pending, waiting: !!(open.length || questions.length) }];
  }).sort((a, b) => Number(b.unread) - Number(a.unread) || Number(b.waiting) - Number(a.waiting)
    || compareMealDates(a.subject.n, b.subject.n, today));
}

export function inboxPlayers(ctx) {
  const players = new Map();
  for (const row of conversations(ctx)) {
    const { player, subject } = row;
    if (!players.has(player.id)) players.set(player.id, {
      player, subject, questions: 0, requests: 0, weeks: [],
    });
    const group = players.get(player.id);
    group.questions += row.questions.length;
    group.requests += row.open.length;
    group.weeks.push(row);
  }
  const order = new Map(ctx.inboxOrder?.map((id, index) => [id, index]));
  return [...players.values()].sort((a, b) =>
    (order.get(a.player.id) ?? order.size) - (order.get(b.player.id) ?? order.size));
}

export function inboxSummary(groups) {
  const count = groups.reduce((total, group) => total + group.requests + group.questions, 0);
  const label = count === 1 ? "1 outstanding request" : `${count || "No"} outstanding requests`;
  return { count, label };
}

export function hasInboxDate(plan, date, outstandingOnly) {
  const items = outstandingOnly ? [...unansweredQuestions(plan), ...openRequests(plan)] : plan?.chat;
  return items?.some(item => item.n === date);
}

export function mealSubject(item) {
  const slot = requestSlot(item);
  const [first, ...lines] = item.text.split("\n");
  const title = slot < 0 ? "" : first.split(" · ").slice(2).join(" · ").trim();
  const text = title && lines.length ? lines.join("\n").trim() : item.text;
  return { slot, title, text, time: slot < 0 ? "" : first.split(" · ")[1] };
}

export function topicsFor(weeks) {
  const days = new Map();
  for (const { plan, subject, questions, open } of weeks) {
    const waiting = new Set([...questions, ...open].map(m => m.index));
    plan.chat.forEach((message, index) => {
      const day = message.n;
      const prior = days.get(day);
      if (prior?.waiting && (!waiting.has(index) || prior.item.index === subject.index)) return;
      const parent = plan.chat[message.replyTo];
      const original = parent ? { ...parent, index: message.replyTo } : prior?.item;
      const item = message.type === "Reply" && original ? original : { ...message, index };
      days.set(day, { date: day, item, waiting: waiting.has(index), declined: wasDeclined(plan, item.index) });
    });
  }
  return [...days.values()].sort((a, b) => b.date.localeCompare(a.date));
}

export const inInbox = ctx => ctx.view === "inbox" || (ctx.view === "chat" && ctx.fromInbox);
export const isConversation = ctx => ctx.view === "chat" || ctx.view === "inbox";
