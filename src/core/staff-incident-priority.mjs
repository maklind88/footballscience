// Use the ledger's server timestamps, never the client's wall clock or severity.
// A signal is a deduplicated case, not a retry count or an affected-person count.
const hour = 60 * 60 * 1000;
const rank = { critical: 0, high: 1, normal: 2, low: 3 };
const urgentStorage = new Set(["quota", "storage"]);
const infrastructure = new Set(["backup", "database"]);

function priority(row, count) {
  if (row.status !== "attention") return "low";
  if (row.diagnosis === "offline") return "normal";
  const atRisk = urgentStorage.has(row.diagnosis) || (infrastructure.has(row.source)
    && ["busy", "unverified", "runtime"].includes(row.diagnosis));
  if (count >= 6 || (atRisk && count >= 3)) return "critical";
  if (atRisk || count >= 3) return "high";
  return "normal";
}

// Largest one-hour cluster containing each case, within the same status.
// Keep an unresolved cluster visible after the hour passes. Closing a case or
// receiving its late recovery removes it from the open count immediately.
function scoreGroup(group) {
  group.sort((a, b) => a.time - b.time);
  const peaks = [];
  let start = 0, end = 0, head = 0;
  for (const [i, item] of group.entries()) {
    while (head < peaks.length && peaks[head].index < i) head++;
    while (end < group.length && group[end].time - item.time < hour) {
      while (group[end].time - group[start].time >= hour) start++;
      const size = end - start + 1;
      while (peaks.length > head && peaks.at(-1).size <= size) peaks.pop();
      peaks.push({ index: end++, size });
    }
    const occurrences = peaks[head].size;
    const level = priority(item.row, occurrences);
    Object.assign(item.row, { occurrences, priority: level, technical: rank[level] < 2 });
  }
}

export function prioritizeIncidents(rows, libraryRejections = []) {
  const rejections = new Set(libraryRejections);
  const groups = new Map();
  const result = rows.map(source => {
    const row = { ...source };
    // Before rejection evidence existed a single device could report all
    // retained copies on every startup. Keep them visible and actionable.
    if (row.source === "exercise-library" && row.diagnosis === "conflict" && row.status === "attention") {
      row.libraryRejected = rejections.has(row.id);
      if (!row.libraryRejected) return { ...row, occurrences: 0, priority: "normal", technical: false };
    }
    const key = [row.source, row.diagnosis, row.status].join("/");
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push({ row, time: Date.parse(row.libraryRejected ? row.updatedAt : row.createdAt) });
    return row;
  });
  for (const group of groups.values()) scoreGroup(group);
  return result.sort((a, b) => rank[a.priority] - rank[b.priority] ||
    b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id));
}

export function technicalSummary(rows, libraryRejections = []) {
  const problems = new Set();
  let critical = 0;
  for (const row of prioritizeIncidents(rows, libraryRejections)) {
    if (!row.technical) break;
    const key = row.source + "/" + row.diagnosis;
    if (problems.has(key)) continue;
    problems.add(key);
    if (row.priority === "critical") critical++;
  }
  return { count: problems.size, critical };
}
