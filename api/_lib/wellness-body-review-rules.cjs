const { isWellnessDay } = require("./wellness-body-report.cjs");

const defaultRules = Object.freeze({
  new: false,
  increasingBy: null,
  persistentFor: null,
  recurring: false,
  functionalLimits: [],
  linkedInjury: false,
});
const impactValues = new Set(["significant", "unable"]);
const object = value => value && typeof value === "object" && !Array.isArray(value);
const bounded = (value, low, high) => value === null || Number.isInteger(value) && value >= low && value <= high;
const keyFor = item => `${item.region}:${item.type}`;
const dayNumber = date => Date.parse(`${date}T00:00:00Z`) / 86_400_000;

function normalizeWellnessReviewRules(value = {}) {
  if (!object(value) || Object.keys(value).some(key => !Object.hasOwn(defaultRules, key))) return null;
  const rules = { ...defaultRules, ...value };
  if (![rules.new, rules.recurring, rules.linkedInjury].every(setting => typeof setting === "boolean") ||
      !bounded(rules.increasingBy, 1, 10) || !bounded(rules.persistentFor, 2, 30) ||
      !Array.isArray(rules.functionalLimits) || rules.functionalLimits.length > impactValues.size ||
      new Set(rules.functionalLimits).size !== rules.functionalLimits.length ||
      !rules.functionalLimits.every(value => impactValues.has(value))) return null;
  return { ...rules, functionalLimits: [...rules.functionalLimits].sort() };
}

function addReason(output, enabled, rule) {
  if (enabled) output.push(rule);
}

// A report is self-reported information. These configurable review reasons never
// classify an injury, choose a plan, or modify a participant's status.
function evaluateWellnessReviewRules(history, settings, { linkedInjuries = new Set() } = {}) {
  const rules = normalizeWellnessReviewRules(settings);
  if (!rules || !Array.isArray(history)) return [];
  const alerts = [];
  const latest = new Map();
  const streaks = new Map();
  const ordered = history.filter(report => isWellnessDay(report?.date) && Array.isArray(report.bodyReport?.sensations))
    .sort((left, right) => left.date.localeCompare(right.date));
  for (const { date, bodyReport } of ordered) {
    const day = dayNumber(date);
    const nextDayItems = new Map();
    for (const item of bodyReport.sensations) {
      const key = keyFor(item);
      const prior = latest.get(key);
      const linked = item.previousId && prior?.item.id === item.previousId;
      const active = item.status !== "resolved";
      const lastStreak = streaks.get(key);
      const consecutive = active && lastStreak?.day === day - 1 ? lastStreak.count + 1 : active ? 1 : 0;
      if (active) {
        const reasons = [];
        const recurrent = item.status === "recurrent" || linked && prior.item.status === "resolved";
        addReason(reasons, rules.new && (item.status ?? "new") === "new" && !linked, "new");
        addReason(reasons, rules.increasingBy !== null && linked && prior.item.status !== "resolved"
          && item.intensity - prior.item.intensity >= rules.increasingBy, "increasing");
        addReason(reasons, rules.persistentFor !== null && consecutive === rules.persistentFor, "persistent");
        addReason(reasons, rules.recurring && recurrent, "recurrent");
        addReason(reasons, rules.functionalLimits.includes(item.impact), "functional-limitation");
        addReason(reasons, rules.linkedInjury && linkedInjuries.has(item.id), "linked-injury");
        if (reasons.length) alerts.push({ id: item.id, date, reasons });
      }
      const duplicate = nextDayItems.get(key);
      if (!duplicate || item.status !== "resolved" && duplicate.status === "resolved") nextDayItems.set(key, item);
    }
    for (const [key, item] of nextDayItems) {
      const prior = streaks.get(key);
      const count = item.status === "resolved" ? 0 : prior?.day === day - 1 ? prior.count + 1 : 1;
      latest.set(key, { item, day });
      streaks.set(key, { count, day });
    }
  }
  const byId = new Map(alerts.map(alert => [alert.id, alert]));
  return [...byId.values()].reverse();
}

module.exports = { normalizeWellnessReviewRules, evaluateWellnessReviewRules };
