import { sameSnapshotContents } from "./distinct-snapshot-store.mjs";
import { digest, maxPlainBytes } from "./snapshot-compact-codec.mjs";
import { isArchived } from "./browser-archive-codec.mjs";

const encoder = new TextEncoder();
const automaticId = /^(\d{13})-[0-9a-f]+$/;
const passive = row => row.reason === "startup" || row.reason === "pagehide";

export function withinRange(row, before) {
  const time = Date.parse(row.createdAt);
  const key = automaticId.exec(row.id);
  return Number.isFinite(time) && time < before && (!key || Number(key[1]) < before);
}

// A later save can replace the latest pointer. Preserve the newest in-scope
// original at the boundary as well as all live pins. Passive saves sometimes
// reconnect an earlier version of the same generation. Preserve the alternatives
// too, without treating any of them as permission to change other rows.
async function protectBoundary(ids, read, scope, current, pins) {
  let boundary;
  for (let i = ids.length - 1; i >= 0; i--) {
    const id = ids[i];
    if (!automaticId.test(id)) continue;
    if (!current()) throw new Error("Closed history");
    const row = await read(id);
    if (isArchived(row) ? row.scope !== scope : row.saveContext?.scope !== scope) continue;
    if (isArchived(row)) break;
    if (!boundary) {
      boundary = row;
      pins.add(id);
      if (!passive(row)) break;
    } else if (passive(row) && sameSnapshotContents({ ...row, recoverySeparations: boundary.recoverySeparations,
      recoveryState: boundary.recoveryState }, boundary)) {
      pins.add(id);
    } else break;
  }
}

// Only the ordered selection fingerprint and full-envelope digests are passed
// back to the calling dialog. They have no persistence or cross-account use.
export async function selectRange({ all, before, scope, current, read, pins, verifyOnly, plan, references }) {
  if (!Number.isSafeInteger(before) || before <= 0 || before > Date.now()) throw new Error("Invalid cutoff");
  const ids = [];
  for (const id of all) {
    const key = automaticId.exec(id);
    if (key) {
      if (Number(key[1]) < before) ids.push(id);
    } else {
      if (!current()) throw new Error("Closed history");
      if (withinRange(await read(id), before)) ids.push(id);
    }
  }
  await protectBoundary(ids, read, scope, current, pins);
  const fingerprint = await digest(encoder.encode(JSON.stringify([scope, before, references, ids, ids.filter(id => pins.has(id))])));
  if (!verifyOnly && (plan?.fingerprint !== fingerprint || !Array.isArray(plan?.values) ||
      plan.values.length !== ids.length)) throw new Error("Test this selection again");
  return { ids, fingerprint, values: verifyOnly ? Array(ids.length).fill(null) : plan.values };
}

// Legacy automatic retention stops above 100 MiB of UTF-16 JSON. Only offer
// concurrent conversion if unconvertible originals alone keep it stopped.
// These oversized envelopes stay raw and their individual digests stay local.
export const exceedsLegacyBudget = retained => retained > 100 * 1024 * 1024;
export const retainedSize = (text, bytes) => bytes > maxPlainBytes ? text.length * 2 : 0;

// Authenticate the complete ordered test result again before starting. Candidates
// are additionally compared to the tested digest and actual source at each swap.
export async function confirmRetained(range, plan, read, current, before) {
  const hashes = range.values.slice();
  let retained = 0;
  for (let i = 0; i < hashes.length; i++) {
    if (hashes[i] !== null) continue;
    if (!current()) return false;
    const row = await read(range.ids[i]);
    if (!row || row.id !== range.ids[i] || !withinRange(row, before)) return false;
    if (isArchived(row)) hashes[i] = row.originalDigest;
    else {
      const text = JSON.stringify(row), bytes = encoder.encode(text);
      retained += retainedSize(text, bytes.length);
      hashes[i] = await digest(bytes);
    }
  }
  return exceedsLegacyBudget(retained) && await digest(encoder.encode(JSON.stringify(hashes))) === plan.recoveryDigest;
}
