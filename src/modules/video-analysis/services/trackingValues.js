export function deepFreeze(value) {
  if (!value || typeof value !== "object" || Object.isFrozen(value)) return value;
  Object.values(value).forEach(deepFreeze);
  return Object.freeze(value);
}

export function sameRange(first = {}, second = {}) {
  return Number(first.startMs) === Number(second.startMs) && Number(first.endMs) === Number(second.endMs);
}

export function createTrackingKeyValidator(invalid) {
  return function exactKeys(value, allowed, label) {
    if (!value || typeof value !== "object" || Array.isArray(value)) invalid(`${label} must be an object.`);
    const unexpected = Object.keys(value).filter((key) => !allowed.includes(key));
    if (unexpected.length) invalid(`${label} contains unsupported field ${unexpected[0]}.`);
  };
}

function encodeCanonical(value, undefinedAsNull) {
  if (Array.isArray(value)) return `[${value.map((entry) => encodeCanonical(entry, undefinedAsNull)).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${encodeCanonical(value[key], undefinedAsNull)}`).join(",")}}`;
  }
  return JSON.stringify(undefinedAsNull ? (value ?? null) : value);
}

export function canonicalJson(value) {
  return encodeCanonical(value, false);
}

export function canonicalJsonWithNulls(value) {
  return encodeCanonical(value, true);
}

export function trackingIdentityKey(track = {}) {
  return String(track.playerId || track.playerLabel || "").trim().toLowerCase();
}

export function createTrackingFingerprintValidator(invalid) {
  return (value, label) => {
    const text = String(value || "").trim().toLowerCase();
    if (!/^[a-f0-9]{64}$/.test(text)) invalid(`Invalid ${label}.`);
    return text;
  };
}
