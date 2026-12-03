const hiddenGroups = new Set(["Phase", "Team Principle", "Mini-game Principle", "Outcome"]);
export const isTagPanelGroup = (group) => !hiddenGroups.has(String(group || "").trim().replace(/\s+/g, " "));

export const reservedCodingHotkeys = new Set([
  "space", "enter", "escape", "tab", "backspace", "delete",
  "arrowleft", "arrowright", "arrowup", "arrowdown",
]);

// Keep browser and existing FS Player commands ahead of configurable tag chords.
const reservedModifiedKeys = new Set([..."acdfghiklnoprstvwxyz0123456789+-="]);
const reservedCommandKeys = new Set(["e", "m", "q", ",", "[", "]", "`"]);
const reservedControlKeys = new Set(["j", "u"]);

export function normalizeCodingHotkey(value = "") {
  if (value === " ") return "space";
  return String(value ?? "").normalize("NFC").trim().toLowerCase().replace(/\s+/g, "")
    .replace(/^(?:command|meta|\u2318)\+/u, "cmd+")
    .replace(/^(?:control|\u2303)\+/u, "ctrl+")
    .slice(0, 40);
}

export const formatCodingHotkey = (value) => normalizeCodingHotkey(value).toUpperCase();

function parseCodingHotkey(value) {
  const hotkey = normalizeCodingHotkey(value);
  const modifier = hotkey.startsWith("cmd+") ? "cmd" : hotkey.startsWith("ctrl+") ? "ctrl" : "";
  return { hotkey, modifier, key: modifier ? hotkey.slice(modifier.length + 1) : hotkey };
}

export function codingHotkeyIssue(value) {
  const { hotkey, modifier, key } = parseCodingHotkey(value);
  if (!hotkey) return "";
  if (reservedCodingHotkeys.has(key) || /^f\d{1,2}$/.test(key)
    || (modifier && (reservedModifiedKeys.has(key)
      || (modifier === "cmd" ? reservedCommandKeys : reservedControlKeys).has(key)))) return "reserved";
  return /^[\p{L}\p{N}\p{P}\p{S}]$/u.test(key) && key.toUpperCase().toLowerCase() === key ? "" : "invalid";
}

export function codingHotkeyFromEvent(event) {
  if (event.isComposing || event.altKey || (event.metaKey && event.ctrlKey)) return "";
  const modifier = event.metaKey ? "cmd" : event.ctrlKey ? "ctrl" : "";
  if (modifier && event.shiftKey) return "";
  const key = normalizeCodingHotkey(event.key);
  if (!/^[\p{L}\p{N}\p{P}\p{S}]$/u.test(key)) return "";
  return modifier ? `${modifier}+${key}` : key;
}

export function ariaCodingHotkey(value) {
  const { hotkey, modifier, key } = parseCodingHotkey(value);
  if (!hotkey || codingHotkeyIssue(hotkey) || key === "+") return "";
  return (modifier === "cmd" ? "Meta+" : modifier === "ctrl" ? "Control+" : "") + key.toUpperCase();
}

export function codingButtonsForHotkey(template, hotkey) {
  const matches = (template.buttons || []).filter(item => normalizeCodingHotkey(item.hotkey) === hotkey);
  const visible = matches.filter(item => isTagPanelGroup(item.group || item.type));
  // Old panels can contain hidden default bindings. Do not let a hidden binding shadow an editable one.
  return visible.length ? visible : matches.filter(item => (item.targetField || item.type) !== "phase");
}

export function momentHotkeysForTemplate(template = {}) {
  const defaults = { mg: "m", unit: "u", Positive: "1", Development: "2" };
  const fallback = "34567890";
  const assigned = new Set();
  return Object.fromEntries(Object.entries(defaults).map(([action, preferred]) => {
    const key = [preferred, ...fallback].find(candidate =>
      !assigned.has(candidate) && !codingButtonsForHotkey(template, candidate).length) || "";
    if (key) assigned.add(key);
    return [action, key];
  }));
}
