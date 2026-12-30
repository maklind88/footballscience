// Private, single-owner Google Apps Script. Only doGet, reviewDay and setSharing
// are reachable from the browser. Never deploy for other users.
const destination_ = "https://footballscience.xyz/api/schedule-agenda-publish";
const fields_ = "nextPageToken,accessRole,timeZone,items(id,created,recurringEventId,originalStartTime,recurrence,status,visibility,privateCopy,eventType,organizer(self,email),attendeesOmitted,attendees(responseStatus),summary,start,end)";
const calendarFields_ = locations =>
  "nextPageToken,accessRole,timeZone,items(id,created,recurringEventId,originalStartTime,recurrence,status,summary,start,end"
  + (locations ? ",visibility,privateCopy,eventType,location)" : ")");

function doGet() {
  return HtmlService.createHtmlOutputFromFile("Review").setTitle("Schedule | Day programme");
}

function digest_(value) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, value, Utilities.Charset.UTF_8)
    .map(b => (b & 255).toString(16).padStart(2, "0")).join("");
}

function setup_() {
  const settings = PropertiesService.getScriptProperties();
  const calendarId = settings.getProperty("CALENDAR_ID");
  const timeZone = settings.getProperty("TIME_ZONE");
  if (!/^[a-z0-9_-]+@group\.calendar\.google\.com$/i.test(calendarId) || !timeZone) throw new Error("Check setup.");
  const token = ScriptApp.getIdentityToken();
  if (!token) throw new Error("Authorize the owner first.");
  const claims = JSON.parse(Utilities.newBlob(Utilities.base64DecodeWebSafe(token.split(".")[1])).getDataAsString());
  if (!claims.aud || !claims.sub) throw new Error("Missing Google identity.");
  const pairing = { clientId: claims.aud, publisherHash: digest_(claims.sub), calendarHash: digest_(calendarId), timeZone };
  const key = digest_(JSON.stringify(pairing));
  const store = PropertiesService.getUserProperties();
  const automatic = store.getProperty("active") === key && store.getProperty("shareAll") === key;
  const locations = automatic && store.getProperty("shareLocations") === key;
  return { calendarId, timeZone, token, pairing, key, store, automatic, locations };
}

function shift_(date, days) {
  const value = Date.parse(date + "T00:00:00Z") + days * 86400000;
  return new Date(value).toISOString().slice(0, 10);
}

function today_(config) {
  return Utilities.formatDate(new Date(), config.timeZone, "yyyy-MM-dd");
}

function calendarTitle_(summary) {
  const title = String(summary || "").replace(/[\p{Cc}\p{Cf}]/gu, " ").trim().replace(/\s+@(?=\s)/g, " at");
  if (!title || /[<>@]|:\/\/|www\.|\b(?:mailto|tel):|\b[\w-]+\.[a-z]{2,}\b/iu.test(title)) return "Calendar event";
  return title.length > 180 ? title.slice(0, 177).replace(/[\uD800-\uDBFF]$/, "") + "..." : title;
}

// Keep this plain-text venue policy in sync with schedule-agenda-snapshot.js.
function calendarLocation_(event) {
  if (event.eventType !== "default" || event.privateCopy
    || ![undefined, "default", "public"].includes(event.visibility)
    || typeof event.location !== "string") return "";
  const value = event.location.trim();
  return value.length <= 120 && /^[\p{L}\p{M}\p{N}\p{Zs}\p{Pd}.,'’()#&]+$/u.test(value)
    && !/\.[\p{L}\p{N}]{2,}|(?:\p{N}[\p{Zs}\p{Pd}().]*){7}/u.test(value) ? value : "";
}

function candidate_(event, config) {
  if (!event || !event.id || !event.created || event.status !== "confirmed" || event.recurrence) return null;
  if (!config.automatic && (event.eventType !== "default" || event.privateCopy
    || ![undefined, "default", "public"].includes(event.visibility)
    || !event.organizer || event.organizer.self !== true || event.organizer.email !== config.calendarId
    || event.attendeesOmitted || (event.attendees && event.attendees.length !== 0))) return null;
  const title = config.automatic ? calendarTitle_(event.summary) : typeof event.summary === "string" && event.summary.trim();
  if (!title || title.length > 180 || /[\p{Cc}\p{Cf}<>@]|:\/\/|www\./iu.test(title)) return null;
  function stamp(time) {
    if (!time) return "";
    if (/^20\d\d-\d\d-\d\d$/.test(time.date)) return time.date;
    if (!/(Z|[+-]\d\d:\d\d)$/.test(time.dateTime) || !Number.isFinite(Date.parse(time.dateTime))) return "";
    return new Date(time.dateTime).toISOString();
  }
  const start = stamp(event.start);
  const end = stamp(event.end);
  const original = stamp(event.originalStartTime);
  if (!start || start.length !== end.length || start >= end || (event.recurringEventId && !original)) return null;
  // Never identify an occurrence by title or iCalUID. Times may move; content may not.
  const id = digest_(JSON.stringify([config.key, event.id]));
  const fingerprint = digest_(JSON.stringify([id, event.created, event.recurringEventId, original,
    title, event.visibility || "default", start.length]));
  const row = { id, fingerprint, title, start, end };
  const location = config.locations && calendarLocation_(event);
  if (location) row.location = location;
  return row;
}

function candidates_(config, from, until) {
  const midnight = day => Utilities.parseDate(day, config.timeZone, "yyyy-MM-dd").toISOString();
  const options = { timeMin: midnight(from), timeMax: midnight(until), singleEvents: true,
    showDeleted: false, orderBy: "startTime", timeZone: config.timeZone,
    fields: config.automatic ? calendarFields_(config.locations) : fields_, maxResults: 250 };
  const rows = new Map();
  for (let page = 0; page < 10; page++) {
    const result = Calendar.Events.list(config.calendarId, options);
    if (result.accessRole !== "owner" || result.timeZone !== config.timeZone) throw new Error("Verify calendar.");
    for (const event of result.items || []) {
      const row = candidate_(event, config);
      if (row) rows.set(row.id, row);
    }
    if (!result.nextPageToken) return rows;
    options.pageToken = result.nextPageToken;
  }
  throw new Error("Incomplete results.");
}

function approvals_(config) {
  return JSON.parse(config.store.getProperty("approvals:" + config.key) || "{}");
}

function range_(config, date) {
  const today = today_(config);
  const min = shift_(today, -1);
  const max = shift_(today, 34);
  if (!date || date < min || date > max || !/^20\d\d-\d\d-\d\d$/.test(date) || shift_(date, 0) !== date) date = today;
  return { date, min, max };
}

function reviewDay(date) {
  const config = setup_();
  const range = range_(config, date);
  const list = candidates_(config, range.date, shift_(range.date, 1));
  const approved = approvals_(config);
  const rows = Array.from(list.values(), row => ({
    fingerprint: row.fingerprint, title: row.title, start: row.start, end: row.end,
    ...(row.location ? { location: row.location } : {}),
    audience: config.automatic ? "STAFF" : approved[row.id]?.fingerprint === row.fingerprint ? approved[row.id].audience : "",
  }));
  return { ...range, timeZone: config.timeZone, rows, pairing: config.pairing,
    active: config.store.getProperty("active") === config.key, automatic: config.automatic, locations: config.locations };
}

function setSharing(date, fingerprint, audience) {
  if (!["", "TEAM", "STAFF", "ORG"].includes(audience)) throw new Error("Invalid choice.");
  sync_(function(config, events, approved) {
    const row = Array.from(events.values()).find(item => item.fingerprint === fingerprint);
    if (!row || range_(config, date).date !== date) throw new Error("Reload before sharing.");
    if (audience) approved[row.id] = { fingerprint, audience };
    else delete approved[row.id];
  });
  return reviewDay(date);
}

function sync_(change, mode) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const config = setup_();
    if (config.store.getProperty("active") !== config.key) throw new Error("Not connected.");
    if (mode === "locations") {
      if (!config.automatic) throw new Error("Location sharing requires automatic sharing.");
      config.locations = true;
    }
    if (mode === "manual" || mode === "stopLocations") {
      // Disable locally before any network call, including a failed withdrawal.
      config.store.deleteProperty("shareLocations");
      config.locations = false;
    }
    if (mode === "manual") {
      config.store.deleteProperty("shareAll");
      config.automatic = false;
    }
    if (mode === "all") config.automatic = true;
    if (change && config.automatic) throw new Error("Calendar sharing is enabled.");
    const capturedMs = Date.now();
    const range = range_(config);
    const approved = approvals_(config);
    const events = candidates_(config, range.min, shift_(range.max, 1));
    if (change) change(config, events, approved);
    const entries = [];
    if (config.automatic) {
      for (const { start, end, title, location } of events.values()) {
        entries.push({ start, end, title, audience: "STAFF", ...(location ? { location } : {}) });
      }
      if (entries.length > 2500) throw new Error("Calendar exceeds the Week limit.");
    } else {
      for (const [id, approval] of Object.entries(approved)) {
        const event = events.get(id);
        if (!event || event.fingerprint !== approval.fingerprint) {
          delete approved[id];
          continue;
        }
        entries.push({ start: event.start, end: event.end, title: event.title, audience: approval.audience });
      }
      // Stay within the single-property quota. Revocations survive a failed delivery.
      if (entries.length > 45) throw new Error("Approval limit reached.");
      config.store.setProperty("approvals:" + config.key, JSON.stringify(approved));
    }
    const payload = JSON.stringify({ calendarHash: config.pairing.calendarHash, timeZone: config.timeZone, capturedMs, entries, allowDelayedDisplay: config.automatic });
    const response = UrlFetchApp.fetch(destination_, {
      method: "post", contentType: "application/json", payload,
      headers: { Authorization: "Bearer " + config.token }, followRedirects: false, muteHttpExceptions: true,
    });
    if (response.getResponseCode() !== 200 || JSON.parse(response.getContentText()).ok !== true) {
      throw new Error("Delivery not confirmed.");
    }
    if (mode === "all") config.store.setProperty("shareAll", config.key);
    if (mode === "locations") config.store.setProperty("shareLocations", config.key);
  } finally {
    lock.releaseLock();
  }
}

function refresh_() {
  sync_();
}

// Owner-only editor actions, scoped to the active calendar and Google identity.
function shareAllBookings_() {
  sync_(null, "all");
}

function shareLocations_() {
  sync_(null, "locations");
}

function stopSharingLocations_() {
  sync_(null, "stopLocations");
}

function resumeApprovals_() {
  sync_(null, "manual");
}

// Run manually in the private editor only AFTER pairing the matching team.
function connect_() {
  const config = setup_();
  if (config.store.getProperty("active")) throw new Error("Already connected.");
  config.store.deleteProperty("shareAll");
  config.store.deleteProperty("shareLocations");
  config.store.deleteProperty("approvals:" + config.key);
  config.store.setProperty("active", config.key);
  try {
    refresh_();
    ScriptApp.newTrigger("refresh_").timeBased().everyMinutes(5).create();
  } catch {
    config.store.deleteProperty("active");
    throw new Error("Connection failed. Verify pairing.");
  }
}

function disconnect_() {
  const config = setup_();
  if (config.store.getProperty("active") !== config.key) throw new Error("Check original pairing.");
  try {
    sync_((_, events, approved) => Object.keys(approved).forEach(id => delete approved[id]), "manual");
  } finally {
    config.store.deleteProperty("shareAll");
    config.store.deleteProperty("shareLocations");
    config.store.deleteProperty("active");
    config.store.deleteProperty("approvals:" + config.key);
    for (const trigger of ScriptApp.getProjectTriggers()) {
      if (trigger.getHandlerFunction() === "refresh_") ScriptApp.deleteTrigger(trigger);
    }
  }
}
