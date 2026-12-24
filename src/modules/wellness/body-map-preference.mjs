// A display preference for this viewer and browser, not a player attribute.
const keyFor = id => "fs:body-map:v1:" + id;
const currentId = win => win?.platformAuthStore?.getCurrentUser?.()?.id;

export function bodyMapVariant(win) {
  try {
    const id = currentId(win);
    if (id && win.localStorage.getItem(keyFor(id)) === "neutral") return "neutral";
  } catch { /* Storage may be disabled in private browsing. */ }
  return "female";
}

export function setBodyMapVariant(win, viewerId, variant) {
  try {
    if (!viewerId || currentId(win) !== viewerId) return false;
    const key = keyFor(viewerId);
    if (variant === "female") win.localStorage.removeItem(key);
    else if (variant === "neutral") win.localStorage.setItem(key, variant);
    else return false;
    return bodyMapVariant(win) === variant;
  } catch { return false; }
}
