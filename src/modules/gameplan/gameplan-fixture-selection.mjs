export function getGameplanToday() {
  const today = new Date();
  return `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
}

export function resolveGameplanFixture({
  plans = [], matches = [], selection = "", activeId = "", today = getGameplanToday(),
} = {}) {
  const nextMatch = matches.find((match) => match.date >= today);
  const planForMatch = new Map();
  for (const plan of plans) {
    if (!planForMatch.has(plan.matchEventId) || plan.id === activeId) planForMatch.set(plan.matchEventId, plan);
  }
  const options = [
    ...matches.filter((match) => match.date >= today && !planForMatch.has(match.id)).map((match) => ({
      key: `fixture:${match.id}`, match, date: match.date, title: match.title,
    })),
    ...plans.map((plan) => {
      const match = matches.find((event) => event.id === plan.matchEventId);
      return { key: plan.id, plan, match, date: match?.date || plan.date, title: match?.title || plan.title };
    }),
  ].sort((first, second) => {
    const firstUpcoming = first.date >= today;
    const secondUpcoming = second.date >= today;
    if (firstUpcoming !== secondUpcoming) return firstUpcoming ? -1 : 1;
    return firstUpcoming ? first.date.localeCompare(second.date) : second.date.localeCompare(first.date);
  });
  const nextKey = nextMatch && (planForMatch.get(nextMatch.id)?.id || `fixture:${nextMatch.id}`);
  const current = options.find((option) => option.key === selection)
    || options.find((option) => option.key === nextKey)
    || options.find((option) => option.key === activeId)
    || options[0] || null;
  return { options, current, nextKey: nextKey || "", today };
}
