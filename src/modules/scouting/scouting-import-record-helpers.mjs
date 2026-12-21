export function defaultYieldWork() {
  if (typeof globalThis.scheduler?.yield === "function") return globalThis.scheduler.yield();
  return new Promise((resolve) => globalThis.setTimeout(resolve, 0));
}

export function getRecordMergeKey(deps, record) {
  const personIdentityKey =
    deps.getRecordStrongPersonKey(record) ||
    deps.getRecordCanonicalPersonKey(record) ||
    deps.getRecordPlayerIdentityId(record);
  return deps.getImportMergeKey(
    deps.normalizeText(record?.[deps.recordIndex.sourceSystem], 40) || "file-import",
    personIdentityKey,
    deps.getRecordSeason(record),
    deps.getRecordLeague(record),
    deps.getRecordTeam(record)
  );
}
