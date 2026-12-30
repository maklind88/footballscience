// Constructed sheets cannot contain @import. Flatten the already-loaded, same-origin
// rules once per source sheet and share that copy across slides and redraws.
const copies = new WeakMap();
function rules(sheet) {
  return Array.from(sheet.cssRules, rule =>
    rule.type === CSSRule.IMPORT_RULE ? rules(rule.styleSheet) : rule.cssText
  ).join("\n");
}

export function sharedSheet(link) {
  const sheet = link.sheet;
  if (!sheet || !CSSStyleSheet.prototype.replaceSync) return null;
  if (!copies.has(sheet)) {
    const copy = new CSSStyleSheet({ baseURL: sheet.href });
    copy.replaceSync(rules(sheet));
    copies.set(sheet, copy);
  }
  return copies.get(sheet);
}

export function stylesFor(doc, type) {
  const sheets = ["styles.css", "presentation-mode.css", "platform-team-logo.css"];
  if (type === "block") sheets.push("session-planner-overrides.css", "session-planner-tacticalboard.css");
  if (type === "set-piece") sheets.push("set-pieces-room.css", "set-pieces-board.css", "presentation-mode-set-pieces.css");
  if (type === "leaderboard") sheets.push("presentation-mode-leaderboard.css");
  if (type === "birthday") sheets.push("presentation-birthday-slide.css");
  return [...doc.querySelectorAll('link[rel="stylesheet"][href]')].filter(link => {
    const url = new URL(link.href);
    return url.origin === doc.location.origin && sheets.includes(url.pathname.split("/").pop());
  });
}
