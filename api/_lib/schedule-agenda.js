const { isUuid } = require("./leaderboard-contract.js");
const { DateTime, IANAZone } = require("luxon");

const fields = "nextPageToken,accessRole,timeZone,items(id,status,visibility,privateCopy,eventType,organizer(self,email),attendeesOmitted,attendees(responseStatus),summary,start,end)";
const scope = "https://www.googleapis.com/auth/calendar.events.readonly";

function googleSource({ teamId, organizationId, calendarId, provider, serviceAccount, timeZone }) {
  if (![teamId, organizationId, calendarId, provider, serviceAccount, timeZone].every(v => typeof v === "string" && v === v.trim())
    || !isUuid(teamId) || !isUuid(organizationId)
    || !IANAZone.isValidZone(timeZone)
    || !/^[a-z0-9_-]+@group\.calendar\.google\.com$/i.test(calendarId)
    || !/^projects\/\d+\/locations\/global\/workloadIdentityPools\/[a-z0-9-]+\/providers\/[a-z0-9-]+$/.test(provider)
    || !/^[a-z0-9-]+@[a-z0-9-]+\.iam\.gserviceaccount\.com$/.test(serviceAccount)) {
    throw new Error("Invalid agenda configuration.");
  }
  return { teamId, organizationId, calendarId, provider, serviceAccount, timeZone };
}

function approvedSource({ organizationId, teamId, timeZone, publisherId, clientId, publisherHash, calendarHash }) {
  if (![organizationId, teamId, publisherId].every(v => typeof v === "string" && isUuid(v))
    || typeof timeZone !== "string" || !IANAZone.isValidZone(timeZone)
    || typeof clientId !== "string" || !/^[a-z0-9-]+\.apps\.googleusercontent\.com$/.test(clientId)
    || ![publisherHash, calendarHash].every(v => typeof v === "string" && /^[a-f0-9]{64}$/.test(v))) {
    throw new Error("Invalid approved agenda configuration.");
  }
  return { type: "approved", organizationId, teamId, timeZone, publisherId, clientId, publisherHash, calendarHash };
}

function agendaConfig(env = process.env) {
  if (env.VERCEL_ENV !== "production" || !env.SCHEDULE_TEAM_AGENDAS) return [];
  const sources = JSON.parse(env.SCHEDULE_TEAM_AGENDAS).map(source => {
    if (source.type === "approved") return approvedSource(source);
    if (source.type !== undefined) throw new Error("Unsupported agenda source.");
    return googleSource(source);
  });
  // A calendar and its credential are both exclusive to one Platform team.
  for (const field of ["teamId", "calendarId", "serviceAccount", "clientId", "calendarHash", "publisherHash"]) {
    const values = sources.filter(s => s[field]).map(source => source[field].toLowerCase());
    if (new Set(values).size !== values.length) {
      throw new Error("Ambiguous team calendar configuration.");
    }
  }
  return sources;
}

function createAgendaClient({ provider, serviceAccount }) {
  const { IdentityPoolClient } = require("google-auth-library");
  const { getVercelOidcToken } = require("@vercel/oidc");
  const audience = "//iam.googleapis.com/" + provider;
  return new IdentityPoolClient({
    type: "external_account",
    audience,
    subject_token_type: "urn:ietf:params:oauth:token-type:jwt",
    token_url: "https://sts.googleapis.com/v1/token",
    service_account_impersonation_url: "https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/" + serviceAccount + ":generateAccessToken",
    subject_token_supplier: { getSubjectToken: () => getVercelOidcToken({ audience: "https:" + audience }) },
    scopes: [scope],
  });
}

// A warm function can alternate between clubs. Reuse only the matching
// short-lived credential, never appointments or a global authenticated client.
function createTokenReader(createClient = createAgendaClient) {
  const clients = new Map();
  return async config => {
    const { organizationId, teamId, calendarId, provider, serviceAccount } = config;
    const key = JSON.stringify([organizationId, teamId, calendarId, provider, serviceAccount]);
    if (!clients.has(key)) clients.set(key, createClient(config));
    const { token } = await clients.get(key).getAccessToken();
    if (!token) throw new Error("Calendar authorization unavailable.");
    return token;
  };
}

const calendarToken = createTokenReader();

function dayBounds(date, zone) {
  const start = DateTime.fromISO(date, { zone }).startOf("day");
  if (start.toISODate() !== date) throw new Error("Invalid calendar day.");
  return {
    date, start: start.toMillis(), end: start.plus({ days: 1 }).startOf("day").toMillis(),
    clock: new Intl.DateTimeFormat("en-GB", { timeZone: zone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }),
  };
}

function projectEntry(event, calendarId, day) {
  if (event?.status !== "confirmed" || event.eventType !== "default" || event.privateCopy
    || ![undefined, "default", "public"].includes(event.visibility)
    || event.organizer?.self !== true || event.organizer.email !== calendarId
    || event.attendeesOmitted || (event.attendees && event.attendees.length !== 0)
    || typeof event.summary !== "string") return null;

  const match = /^\[(TEAM|STAFF|ORG)\] +(.+)$/.exec(event.summary);
  const title = match?.[2].trim();
  if (!title || title.length > 180 || /[\p{Cc}\p{Cf}<>@]|:\/\/|www\.|^\[/iu.test(title)) return null;
  return projectTime({ title, audience: match[1] }, event.start, event.end, day);
}

function projectTime(item, start, end, day) {
  if (start?.date && end?.date) {
    return start.date <= day.date && end.date > day.date
      ? { ...item, start: null, end: null, sort: 0 } : null;
  }
  const timestamp = value => /(?:Z|[+-]\d\d:\d\d)$/.test(value) ? Date.parse(value) : NaN;
  const from = timestamp(start?.dateTime);
  const until = timestamp(end?.dateTime);
  if (!(from < until && from < day.end && until > day.start)) return null;
  return {
    ...item, start: day.clock.format(Math.max(day.start, from)),
    end: until >= day.end ? "24:00" : day.clock.format(until), sort: from,
  };
}

async function readAgenda(config, date, { getToken = calendarToken, request = fetch } = {}) {
  const { timeZone } = config;
  const day = dayBounds(date, timeZone);
  const token = await getToken(config);
  const url = new URL("https://www.googleapis.com/calendar/v3/calendars/" + encodeURIComponent(config.calendarId) + "/events");
  url.search = new URLSearchParams({
    timeMin: new Date(day.start).toISOString(), timeMax: new Date(day.end).toISOString(), timeZone,
    fields, singleEvents: "true", showDeleted: "false", orderBy: "startTime", eventTypes: "default",
  });
  const signal = AbortSignal.timeout(7000);
  const entries = new Map();
  for (let page = 0; page < 5; page++) {
    const response = await request(url, {
      headers: { Authorization: "Bearer " + token }, signal, redirect: "error", cache: "no-store",
    });
    if (!response.ok) throw new Error("Calendar unavailable.");
    const result = await response.json();
    if (result.accessRole !== "reader" || result.timeZone !== timeZone || !Array.isArray(result.items)) {
      throw new Error("Calendar access could not be verified.");
    }
    for (const event of result.items) {
      if (!event?.id) continue;
      const entry = projectEntry(event, config.calendarId, day);
      if (entry) entries.set(event.id, entry);
      else entries.delete(event.id);
    }
    if (!result.nextPageToken) {
      return [...entries.values()].sort((a, b) => a.sort - b.sort).map(({ sort, ...entry }) => entry);
    }
    url.searchParams.set("pageToken", result.nextPageToken);
  }
  throw new Error("Incomplete calendar response.");
}

module.exports = { agendaConfig, createAgendaClient, createTokenReader, readAgenda, dayBounds, projectTime };
