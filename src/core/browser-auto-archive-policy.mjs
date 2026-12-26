// A browser preference, separate from backup envelopes, recovery markers and server data.
import { digest } from "./snapshot-compact-codec.mjs";

export const maintenanceLock = "footballscience-read-maintenance";
export const minAge = 7 * 86400000;
export const preferenceChanged = "footballscience:auto-archive-setting";
export const validCursor = key => typeof key === "string" && /^\d{13}-[a-zA-Z0-9_-]{0,100}$/.test(key);
export const keyFor = async scope => "football-data-safety-auto-archive-v1:" +
  await digest(new TextEncoder().encode(scope));

export function readSetting(win, key) {
  const source = win.localStorage.getItem(key);
  if (source === null) return null;
  const setting = JSON.parse(source);
  if (setting?.version !== 1 || typeof setting.enabled !== "boolean" ||
      !Number.isSafeInteger(setting.since) || setting.since < 1 ||
      !Number.isSafeInteger(setting.converted) || setting.converted < 0 ||
      !(setting.cursor === "" || validCursor(setting.cursor))) {
    throw new Error("Invalid archive preference");
  }
  return setting;
}

export async function readAutoArchive(win, scope) {
  return scope ? readSetting(win, await keyFor(scope)) : null;
}

export function saveSetting(win, key, value) {
  // Reserve the bounded cursor and status space at opt-in. A later full
  // localStorage must not prevent the next checkpoint or a pause.
  const text = JSON.stringify(value).padEnd(320);
  win.localStorage.setItem(key, text);
  if (win.localStorage.getItem(key) !== text) throw new Error("Could not confirm archive preference");
  win.dispatchEvent(new win.Event(preferenceChanged));
  return value;
}

export async function setAutoArchive({ win, scope, current, enabled }) {
  if (!scope || !current() || typeof enabled !== "boolean" || !win.navigator.locks?.request)
    throw new Error("Automatic archiving unavailable");
  const key = await keyFor(scope);
  return win.navigator.locks.request(maintenanceLock, () => {
    if (!current()) throw new Error("Account changed");
    const previous = readSetting(win, key);
    if (previous?.enabled === enabled || (!previous && !enabled)) return previous;
    // Every activation starts a new period. Never backfill a gap or recompact
    // manually expanded copies when the administrator turns this back on.
    const next = enabled ? { version: 1, enabled, since: Date.now(), cursor: "", converted: 0 }
      : { ...previous, enabled, cursor: "" };
    return saveSetting(win, key, next);
  });
}
