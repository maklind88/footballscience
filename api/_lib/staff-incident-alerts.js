const hour = 3600000;
const sameProblem = (a, b) => a.source === b.source && a.diagnosis === b.diagnosis;
const matches = (a, b) => a && b && sameProblem(a, b) && a.id === b.id &&
  a.priority === b.priority && a.at === b.at;

// Reservations are private metadata of the SAME atomic revision as the case.
// Nothing about notification eligibility or delivery goes back to a Staff sender.
function reserveAlert(metadata, incident, now) {
  const history = metadata?.incidentAlerts ?? [];
  if (!Array.isArray(history) || history.some(item => !Number.isSafeInteger(item?.at))) return;
  const recent = history.filter(item => item.at > now - hour);
  if (!incident?.technical || recent.some(item => sameProblem(item, incident) &&
      (item.priority === "critical" || item.priority === incident.priority))) return;
  // Limit bursts across modules, with two slots reserved for urgent escalations.
  const burst = recent.filter(item => item.at > now - hour / 4);
  if (burst.length >= (incident.priority === "critical" ? 5 : 3)) return;
  const { source, diagnosis, id, priority } = incident;
  const stamp = { source, diagnosis, id, priority, at: now };
  return { stamp, metadata: { ...metadata, incidentAlerts: [...recent, stamp] } };
}

function reserved(entry, stamp) {
  const alerts = entry?.metadata?.incidentAlerts;
  return Array.isArray(alerts) && alerts.some(item => matches(item, stamp));
}

async function dispatchAlert({ stamp, ownerId, notifyIncident, ownerActive, readLatest, prioritizeIncidents }) {
  // Recheck at the last possible moment, after the selected device lookup. A
  // delayed local receipt, admin action, permission change or newer escalation
  // can supersede a notification that won the write race.
  const stillCurrent = async () => {
    const [active, latest] = await Promise.all([ownerActive(), readLatest()]);
    if (!active || !latest || !reserved(latest.entry, stamp) || Date.now() - stamp.at > 120000) return false;
    const same = latest.entry.metadata.incidentAlerts.filter(item => sameProblem(item, stamp));
    if (!matches(same.at(-1), stamp)) return false;
    const row = prioritizeIncidents(latest.rows, latest.libraryRejections).find(row => row.id === stamp.id);
    return Boolean(row?.technical && sameProblem(row, stamp) &&
      (row.priority === stamp.priority || row.priority === "critical"));
  };
  try {
    const status = await notifyIncident({ ownerId, alert: { id: stamp.id, priority: stamp.priority }, stillCurrent });
    if (status !== "unavailable") return;
  } catch {}
  // An unconfirmed push must never undo a saved case or trigger a second
  // delivery on client replay. The private bell reads the ledger independently.
  console.warn("Staff incident notification not confirmed.");
}

module.exports = { reserveAlert, reserved, dispatchAlert };
