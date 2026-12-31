// Message indexes are stable within the append-only, player-scoped week.
// A legacy reply without a parent can close at most one earlier question.
// If it could also have been about an adjustment, retain the question.
export function questionIndexes(chat = []) {
  const pending = new Set();
  const previous = new Map();
  chat.forEach((item, index) => {
    if (item.type === "Question") pending.add(index);
    if (item.type === "Reply") {
      const parent = item.replyTo ?? previous.get(item.n);
      if (chat[parent]?.n === item.n) pending.delete(parent);
    }
    previous.set(item.n, index);
  });
  return pending;
}

export function wasDeclined(plan, index) {
  return !!plan?.resolved?.includes(index) && !!plan.chat?.findLast(m => m.replyTo === index)?.declined;
}
