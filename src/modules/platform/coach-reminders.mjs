// Local bell cache and offline outbox. No task updates or chat read receipts.
export const reminderStorageKey = scope => "fs-home-reminders-v1:" + scope;

const legacyKey = row => JSON.stringify([row.type, row.id, row.keywords]);
export const reminderKey = row => row.type === "review" ? JSON.stringify(["private", row.id]) : row.eventId
  ? JSON.stringify([row.type, row.id, row.keywords, row.eventId])
  : legacyKey(row);

export function createReminderHistory(win) {
  const unsaved = new Map();

  function read(scope) {
    const keys = new Set(unsaved.get(scope));
    try {
      const saved = JSON.parse(win.localStorage.getItem(reminderStorageKey(scope)));
      if (Array.isArray(saved)) {
        for (const key of saved) if (typeof key === "string") keys.add(key);
      }
    } catch { /* Storage can be disabled or contain invalid JSON. */ }
    return keys;
  }

  function save(scope, keys) {
    try {
      win.localStorage.setItem(reminderStorageKey(scope), JSON.stringify([...keys]));
      unsaved.delete(scope);
    } catch {
      unsaved.set(scope, keys);
    }
  }

  function unread(scope, rows, { highlightTimeChanges = false } = {}) {
    if (!scope) return [];
    const known = read(scope);
    // Upgrade each old date/time receipt once. A later event in that slot is new.
    let upgraded = false;
    for (const row of rows) {
      if (row.eventId && known.delete(legacyKey(row))) {
        known.add(reminderKey(row));
        upgraded = true;
      }
    }
    if (upgraded) save(scope, known);
    const pending = new Map();
    for (const row of rows) {
      const key = reminderKey(row);
      if (!known.has(key)) pending.set(key, row);
    }
    const result = [...pending.values()];
    if (!highlightTimeChanges || !result.some(row => row.eventId)) return result;
    // Only compare previously seen times for the same occurrence in this account and team.
    const previous = new Set();
    for (const key of known) {
      try {
        const [type, date, , eventId] = JSON.parse(key);
        if (type === "date" && eventId) previous.add(JSON.stringify([date, eventId]));
      } catch { /* Ignore malformed local receipts. */ }
    }
    return result.map(row => row.type === "date" && row.eventId && previous.has(JSON.stringify([row.id, row.eventId]))
      ? { ...row, changed: true } : row);
  }

  function acknowledge(scope, rows, today) {
    if (!scope || !rows.length) return;
    const known = read(scope);
    for (const row of rows) known.add(reminderKey(row));
    // Expire past dates instead of evicting still-open tasks or other seasons at a fixed count.
    for (const key of known) {
      try {
        const [type, date] = JSON.parse(key);
        if ((type === "date" || type === "update") && date < today) known.delete(key);
      } catch { known.delete(key); }
    }
    save(scope, known);
  }

  return { read, unread, acknowledge };
}
