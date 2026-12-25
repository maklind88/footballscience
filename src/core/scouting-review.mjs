// Review one owned Scouting generation. Never normalise the input through the
// workspace renderer: it fills defaults and may drop older or unknown fields.
const key = "football-scouting-v1";
const labels = new Map(Object.entries({
  lists: "Lists", reports: "Reports", targets: "Targets", roleModels: "Role models",
  contactLog: "Contact log", savedViews: "Saved views", favoriteRecordIds: "Favourites",
  compareRecordIds: "Compared players", comparisonLab: "Comparison settings",
  playerSnapshots: "Player snapshots", marketIntel: "Market intelligence",
  myTeam: "My Team", shadowXi: "Shadow XI", databaseFilters: "Database filters",
  activeTab: "Open tab", selectedRecordId: "Selected player", profileTab: "Profile tab",
  profileRoleProfileId: "Role selection", databaseExpandedRecordId: "Expanded player",
  profileSpiderSeasonMode: "Chart mode", profileSpiderSeasonValue: "Chart season",
}));
const isObject = value => value && typeof value === "object" && !Array.isArray(value);
function parse(value) {
  const state = JSON.parse(value);
  if (!isObject(state) || !Object.keys(state).length) throw new Error("Invalid Scouting copy");
  return state;
}
const fields = (a, b) => [...new Set([...Object.keys(a), ...Object.keys(b)])];
const get = (data, name) => Object.hasOwn(data, name) ? data[name] : undefined;
function same(a, b) {
  if (a === b) return true;
  if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((item, i) => same(item, b[i]));
  return !!(isObject(a) && isObject(b)) && Object.keys(a).length === Object.keys(b).length &&
    Object.keys(a).every(k => Object.hasOwn(b, k) && same(a[k], b[k]));
}
const properties = new Set([
  "recordId", "name", "club", "position", "age", "minutes", "birthCountry", "passportCountry", "imageUrl",
  "league", "season", "fit", "signalLabel", "signalPercentile", "updatedAt", "createdAt", "metricId",
  "height", "weight", "dateOfBirth", "facts", "metrics", "summary", "nationalityCode", "nationalityLabel", "bestRole",
  "activeBoardId", "boards", "selectedSlotId", "formation", "positions", "slots", "meta", "ownerName", "visibility",
  "id", "slotId", "playerIds", "metricIds", "team", "query", "offset", "country", "countries", "search", "sort",
  "minMinutes", "maxMinutes", "signalMode", "marketStatus", "benchmarkMode", "minMinutesIntentional", "sortMetricId",
]);
// Aggregate paths without displaying player identifiers, names or free text in the health report.
function recordChanges(first, second) {
  const changes = new Map();
  for (const k of fields(first,second)) {
    const a = get(first,k), b = get(second,k);
    if (same(a,b)) continue;
    if (!isObject(a) || !isObject(b)) continue;
    for (const p of fields(a,b)) {
      if (same(get(a,p), get(b,p))) continue;
      const kind = !Object.hasOwn(a,p) ? "second only" : !Object.hasOwn(b,p) ? "first only" : "changed";
      const name = (properties.has(p) ? p : "other field") + " " + kind;
      changes.set(name, (changes.get(name) || 0) + 1);
    }
  }
  return Array.from(changes, ([p,n]) => p + " × " + n).join(", ");
}
function describe(name, a, b) {
  const label = labels.get(name) || "Other stored field";
  if (a === undefined) return label + " (second copy only)";
  if (b === undefined) return label + " (first copy only)";
  if (Array.isArray(a) && Array.isArray(b)) return label + " (" + a.length + " vs " + b.length + " entries)";
  if (!isObject(a) || !isObject(b)) return label;
  const different = fields(a, b).filter(k => !same(get(a,k), get(b,k)));
  if (name === "playerSnapshots") {
    const onlyFirst = different.filter(k => !Object.hasOwn(b,k)).length;
    const onlySecond = different.filter(k => !Object.hasOwn(a,k)).length;
    return label + " (" + onlyFirst + " first only, " + onlySecond + " second only, " +
      (different.length - onlyFirst - onlySecond) + " changed). Fields: " + recordChanges(a,b);
  }
  return label + " (" + different.map(k => {
    if (name === "comparisonLab" && k === "playerIds" && Array.isArray(a[k]) && Array.isArray(b[k])) {
      const ids = items => new Set(items.filter(id => typeof id === "string" && id));
      const first = ids(a[k]), second = ids(b[k]);
      const common = [...first].filter(id => second.has(id)).length;
      return "playerIds · " + (first.size - common) + " first only, " + (second.size - common) +
        " second only, " + common + " in both";
    }
    if (name === "shadowXi" && k === "boards" && Array.isArray(a[k]) && Array.isArray(b[k])) {
      return "boards " + a[k].length + " vs " + b[k].length + " · " + recordChanges(a[k], b[k]);
    }
    return properties.has(k) ? k : "other property";
  }).join(", ") + ")";
}
export function compareFields(a, b) {
  return fields(a,b).filter(k => !same(get(a,k), get(b,k))).map(k => describe(k, get(a,k), get(b,k)));
}

export async function compareScoutingCopies({ options, scope, scouting, current, review }) {
  const doc = review.ownerDocument;
  const { storage, storageKey, snapshotPolicy: { hashString } } = options;
  const readEntry = () => JSON.parse(storage.getItem(storageKey))?.entries?.[key];
  const entry = readEntry();
  const { base, latest } = scouting;
  if (!current() || entry?.principalScope !== scope || entry.pendingCentralSync !== true ||
      entry.localWritePrepared || entry.deletedAt || (entry.pendingBaseRevision ?? entry.serverRevision) !== base ||
      entry.serverRevision > latest || !Number.isSafeInteger(base) || !Number.isSafeInteger(latest) || latest <= base) {
    throw new Error("Review unavailable");
  }
  const raw = storage.getItem(key);
  const stamp = JSON.stringify(entry);
  const unchanged = () => {
    if (!current()) return false;
    try {
      const info = options.getScoutingConflict();
      return info?.base === base && info.latest === latest && JSON.stringify(readEntry()) === stamp && storage.getItem(key) === raw;
    } catch { return false; }
  };
  const response = await options.readScoutingForReview();
  if (!unchanged() || response?.revision !== latest) throw new Error("Copies changed");
  const local = parse(raw), team = parse(response.value);
  const matches = text => text.length === entry.size && hashString(text) === entry.hash;
  const verified = matches(raw);
  const copy = { raw, team: response.value, entry, base, latest };
  const element = (tag, text) => {
    const el = doc.createElement(tag);
    el.textContent = text;
    review.append(el);
    return el;
  };
  const describePair = (title, a, b) => {
    const diff = compareFields(a,b);
    element("p", title + (diff.length ? " differ in " + diff.join(", ") + "." : " have identical content."));
  };
  review.replaceChildren();
  element("p", "Draft based on version " + base + " · Team version " + latest + ". " +
    (verified ? "Draft matches its saved marker." : "Draft marker could not be verified. Keep both copies."));
  describePair("Draft and team", local, team);
  if (!verified) {
    element("p", "Draft length " + raw.length + " · Recorded length " + (Number(entry.size) || 0) +
      " · Team length " + response.value.length + ". " +
      (matches(response.value) ? "Team copy matches the recorded length and checksum." : "Team copy does not match the recorded marker."));
  }
  const save = element("button", "Archive both Scouting copies");
  save.type = "button";
  const saved = element("p", "Saves only Scouting on this device. Nothing is sent to the team.");
  const search = element("button", "Find saved base version");
  search.type = "button";
  const status = element("p", "The draft may differ from its original version. Both copies remain unchanged.");
  const active = () => search.isConnected && unchanged();
  const actions = element("div", "");
  let searching = false;
  save.onclick = async () => {
    if (save.disabled || searching) return;
    save.disabled = true;
    const archived = { ...copy };
    try {
      const { saveScoutingArchive } = await import("./scouting-review-archive.mjs");
      if (!active()) throw new Error();
      const { id } = await saveScoutingArchive({ indexedDB: options.indexedDB, scope, isCurrent: active, copy: archived });
      if (!active() || !id) throw new Error();
      saved.textContent = "Scouting copies saved and verified on this device. No changes sent to the team.";
      review.dispatchEvent(new doc.defaultView.Event("scouting-copy-saved", { bubbles: true }));
      if (options.applyReviewedScouting && (verified || archived.pendingValue)) {
        const { teamCoversScoutingDraft } = await import("./scouting-review-coverage.mjs");
        if (!active() || searching || JSON.stringify(copy) !== JSON.stringify(archived)) return;
        if (teamCoversScoutingDraft(archived, hashString)) {
          showTeamChoice({ actions, current, active, scope, options, id, archived, search });
        } else {
          actions.textContent = "Could not confirm that the team copy includes all draft decisions. Keep both copies for review.";
        }
      }
    } catch {
      saved.textContent = "Could not verify the archive. The draft remains pending.";
      save.disabled = false;
    }
  };
  search.onclick = async () => {
    if (search.disabled) return;
    searching = true;
    actions.replaceChildren();
    search.disabled = true;
    try {
      if (!active()) throw new Error("Review changed");
      const { findScoutingBase } = await import("./scouting-review-history.mjs");
      const history = await findScoutingBase({
        indexedDB: options.indexedDB, databaseName: options.databaseName, storeName: options.snapshotStoreName,
        scope, base, hashString, pendingEntry: entry, isCurrent: () => search.isConnected && current(), onProgress: (count, total) => {
          if (count % 10 === 0) status.textContent = "Checking browser history… " + count + " of " + total;
        }
      });
      if (!active()) throw new Error("Review changed");
      if (history.status === "found") {
        const original = parse(history.value);
        copy.original = history.value;
        status.textContent = "Found a matching saved copy for version " + base + ".";
        describePair("Original and draft", original, local);
        describePair("Original and team", original, team);
      } else {
        status.textContent = "No unique confirmed browser copy for version " + base + " (" + history.status + "). " +
          (history.unverified || 0) + " unverified candidates.";
      }
      if (history.pendingValue) {
        const recorded = parse(history.pendingValue);
        if (!matches(history.pendingValue)) throw new Error("Draft changed");
        copy.pendingValue = history.pendingValue;
        element("p", "Recovered the recorded draft from browser history. Its size, checksum and save details match.");
        describePair("Recorded draft and current draft", recorded, local);
        describePair("Recorded draft and team", recorded, team);
      }
      if (history.baseCandidate) {
        const candidate = parse(history.baseCandidate);
        copy.baseCandidate = history.baseCandidate;
        element("p", "Possible earlier local copy for version " + base + ". Not a verified server original.");
        describePair("Earlier copy and recorded draft", candidate, parse(copy.pendingValue || copy.raw));
        describePair("Earlier copy and team", candidate, team);
      }
      if (history.stats) {
        const { scanned, total, unreadable, verifiedBases, matchingDrafts, sameScope, sameBase, cause } = history.stats;
        element("p", "History checked " + scanned + "/" + total + " · In scope " + sameScope +
          " · Same base " + sameBase + " · Verified bases " + verifiedBases + " · Matching drafts " + matchingDrafts +
          " · Unreadable " + unreadable + " · Base marker mismatches " + history.stats.baseReceiptMismatches +
          " · Earlier matches " + history.stats.candidateMatches + (cause ? " · " + cause : ""));
      }
      if (copy.original || copy.pendingValue || copy.baseCandidate) {
        save.textContent = "Archive Scouting with verified history";
        save.disabled = false;
      }
    } catch {
      status.textContent = "Could not complete the comparison. Reopen Storage health.";
    } finally { searching = false; }
  };
}

function showTeamChoice({ actions, current, active, scope, options, id, archived, search }) {
  const doc = actions.ownerDocument;
  const explanation = doc.createElement("p"), apply = doc.createElement("button"), result = doc.createElement("p");
  explanation.textContent = "The team copy includes the draft’s scouting decisions. This replaces the working copy and filters on this device, " +
    "keeps the archive and stops retrying this draft. Nothing will be sent to the team. Use Home with just one Football Science tab open.";
  apply.type = "button";
  apply.textContent = "Use team version " + archived.latest + " on this device";
  actions.replaceChildren(explanation, apply, result);
  apply.onclick = async () => {
    if (apply.disabled) return;
    apply.disabled = true;
    search.disabled = true;
    result.textContent = "Verifying the archive and team version…";
    let state;
    try {
      state = await options.applyReviewedScouting({ id, copy: archived, scope, current: active });
    } catch { state = "check"; }
    if (!current() || !apply.isConnected) return;
    if (state === "applied") {
      const dialog = actions.closest("dialog");
      dialog?.dispatchEvent(new doc.defaultView.CustomEvent("scouting-review-applied", { detail: archived.latest }));
      return;
    }
    if (state?.windows > 0) {
      const hint = state.windows === 1 && state.label ?
        " Look for " + state.label + (state.background ? " in a background tab or window." : " in another window.") : "";
      result.textContent = "One Football Science tab is required. Other windows detected: " + (state.windows - state.embedded) +
        ". Embedded pages: " + state.embedded + "." + hint + " Finish any edits in other windows before closing them, then try again.";
      apply.disabled = false;
    } else if (state === "unverified" || state === "unavailable" || state === "locked") {
      result.textContent = state === "locked" ? "Browser storage is busy. Let the current operation finish and try again." :
        state === "unavailable" ? "This browser does not support the required storage or window checks. Your draft remains pending." :
        "The browser could not verify the number of open windows. Reopen Storage health after the app finishes updating.";
      apply.disabled = false;
    } else if (state === "storage") {
      result.textContent = "The new copy did not fit or could not be verified. The previous draft is still pending.";
    } else {
      result.textContent = "Could not verify the switch. Keep the archive and reopen Storage health from Home to check the latest status.";
    }
  };
}

export async function showScoutingArchives({ options, scope, current, host }) {
  const { listScoutingArchives, readScoutingArchive } = await import("./scouting-review-archive.mjs");
  const access = { indexedDB: options.indexedDB, scope, isCurrent: current };
  const archives = await listScoutingArchives(access);
  if (!current() || !archives.length) return;
  const doc = host.ownerDocument;
  const heading = doc.createElement("p");
  heading.textContent = "Scouting copies on this device · Keep downloaded files private.";
  host.replaceChildren(heading);
  for (const { id, createdAt, base, latest } of archives) {
    const button = doc.createElement("button");
    button.type = "button";
    button.textContent = "Download Scouting copies · " + base + " / " + latest + " · " + new Date(createdAt).toLocaleString();
    host.append(button);
    button.onclick = async () => {
      if (!current() || button.disabled) return;
      button.disabled = true;
      try {
        const copy = await readScoutingArchive({ ...access, id });
        if (!current() || !copy || !button.isConnected) throw new Error();
        const url = URL.createObjectURL(new Blob([JSON.stringify({ schema: "scouting-review-v1", createdAt, ...copy })],
          { type: "application/json" }));
        const link = doc.createElement("a");
        link.download = "scouting-review-" + base + "-" + latest + ".json";
        link.href = url;
        try { link.click(); } finally { setTimeout(() => URL.revokeObjectURL(url), 1500); }
      } catch {
        heading.textContent = "Could not verify this Scouting archive. No file was downloaded.";
      } finally { button.disabled = false; }
    };
  }
}
