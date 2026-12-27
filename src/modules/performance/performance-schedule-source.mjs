// Calendar identity must survive owner sync. Count duplicates before filtering the requested range.
export function validSchedule(events, from = "", until = "9999-12-32") {
  if (!Array.isArray(events)) return [];
  const counts = new Map();
  for (const row of events) counts.set(row?.id, (counts.get(row?.id) || 0) + 1);
  return events.filter(row => {
    if (typeof row?.id !== "string" || !row.id.trim() || row.id.length > 180 || counts.get(row.id) !== 1 ||
        row.archivedAt || row.deletedAt || typeof row.date !== "string" || row.date < from || row.date >= until ||
        !/^\d{4}-\d{2}-\d{2}$/.test(row.date)) return false;
    const [year, month, day] = row.date.split("-").map(Number);
    const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
    return day > 0 && day <= [0,31,leap ? 29 : 28,31,30,31,30,31,31,30,31,30,31][month];
  });
}
