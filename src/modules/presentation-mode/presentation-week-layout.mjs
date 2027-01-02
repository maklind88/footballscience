// The calendar is already projected for this viewer. Only collapse a run when
// its leading entries match in order, including places and duplicate entries.
const overviewLimit = 9;
export const focusLimit = 7;

export function isOffDay(day) {
  const [event] = day.entries || [];
  return day.entries?.length === 1 && event.start === null && /^(off day|day off)$/i.test(event.title);
}

function sameEvent(a, b) {
  return a.title === b.title && a.start === b.start && a.end === b.end &&
    a.location === b.location && a.audience === b.audience;
}

function sharedBlock(days, from) {
  const first = days[from];
  const events = first.entries || [];
  let common = events.length, count = common, best;
  if (common < 2 || common > overviewLimit || first.unavailable) return;
  for (let i = from + 1; i < days.length; i++) {
    const next = days[i];
    if (next.unavailable || !next.entries?.length || next.timeZone !== first.timeZone) break;
    common = Math.min(common, next.entries.length);
    let j = 0;
    while (j < common && sameEvent(events[j], next.entries[j])) j++;
    common = j;
    count += next.entries.length;
    const size = i - from + 1;
    const extra = count - size * common;
    // Long or substantially different days are easier to read individually.
    if (common < 2 || extra > 3 || common + extra > overviewLimit) break;
    const members = days.slice(from, i + 1);
    best = {
      members, entries: events.slice(0, common),
      extras: members.flatMap(day => day.entries.slice(common).map(event => ({ day, event }))),
    };
  }
  return best;
}

function blocksFor(days, separate) {
  const blocks = [];
  for (let i = 0; i < days.length;) {
    // A custom order may reveal the second day before the shared rows.
    const group = !separate && sharedBlock(days, i);
    const block = group || { members: [days[i]], entries: days[i].entries || [], extras: [] };
    blocks.push(block);
    i += block.members.length;
  }
  return blocks;
}

function units({ members, entries, extras }, limit) {
  if (isOffDay(members[0])) return 1.8;
  const lines = Math.min(limit + 1, Math.max(1, entries.length));
  return members.length === 1 ? 2 + lines : 3 + entries.length + extras.length + (extras.length ? .45 : 0);
}

function balance(content, limit) {
  const heights = content.map(block => units(block, limit));
  const total = heights.reduce((sum, n) => sum + n, 0);
  let split = 1, height = total, used = 0;
  for (let i = 1; i < heights.length; i++) {
    used += heights[i - 1];
    const needed = Math.max(used, total - used);
    if (needed < height) { split = i; height = needed; }
  }
  return { split, height, limit };
}

export function weekLayout(days, mode) {
  const blocks = blocksFor(days, mode === "custom");
  const rest = blocks.filter(block => isOffDay(block.members[0]));
  const footer = mode !== "custom" && rest.length === 2 ? rest : [];
  const content = blocks.filter(block => !footer.includes(block));
  const space = footer.length ? 35.25 : 42.15;
  // Keep large weeks readable on the projector. Day focus always has every row.
  let fit = balance(content, overviewLimit);
  for (let limit = overviewLimit - 1; limit >= 3 && space / fit.height < 1.8; limit--) {
    const candidate = balance(content, limit);
    if (candidate.height < fit.height) fit = candidate;
  }
  const columns = [content.slice(0, fit.split), content.slice(fit.split)].filter(items => items.length);
  return { columns, footer, limit: fit.limit, row: Math.min(4.05, space / fit.height) };
}
