const { isUuid } = require("./leaderboard-contract.js");

const timeZone = "America/New_York";
const clock = new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const fields = "nextPageToken,accessRole,timeZone,items(id,status,visibility,privateCopy,eventType,organizer(self,email),attendeesOmitted,attendees(responseStatus),summary,start,end)";
const scope = "https://www.googleapis.com/auth/calendar.events.readonly";

function agendaConfig(env = process.env) {
  if (env.VERCEL_ENV !== "production" || !env.NC_COURAGE_AGENDA) return null;
  const { teamId, organizationId, calendarId, provider, serviceAccount } = JSON.parse(env.NC_COURAGE_AGENDA);
  if (![teamId, organizationId, calendarId, provider, serviceAccount].every(v => typeof v === "string" && v === v.trim())
    || !isUuid(teamId) || !isUuid(organizationId)
    || !/^[a-z0-9_-]+@group\.calendar\.google\.com$/i.test(calendarId)
    || !/^projects\/\d+\/locations\/global\/workloadIdentityPools\/[a-z0-9-]+\/providers\/[a-z0-9-]+$/.test(provider)
    || !/^[a-z0-9-]+@[a-z0-9-]+\.iam\.gserviceaccount\.com$/.test(serviceAccount)) {
    throw new Error("Invalid agenda configuration.");
  }
  return { teamId, organizationId, calendarId, provider, serviceAccount };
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

// Only the short-lived service credential is reused. Never cache calendar responses.
let client;
async function calendarToken(config) {
  client ??= createAgendaClient(config);
  const { token } = await client.getAccessToken();
  if (!token) throw new Error("Calendar authorization unavailable.");
  return token;
}

function localMidnight(utc) {
  // UTC midnight is the previous evening in New York. Resolve each boundary
  // separately so spring/fall clock changes give 23/25 hour days.
  const hour = Number(clock.format(utc).slice(0, 2));
  return utc + (24 - hour) * 3600000;
}

function dayBounds(date) {
  const utc = Date.parse(date + "T00:00:00Z");
  return { date, start: localMidnight(utc), end: localMidnight(utc + 86400000) };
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
  const item = { title, audience: match[1] };
  const { start, end } = event;
  if (start?.date && end?.date) {
    return start.date <= day.date && end.date > day.date
      ? { ...item, start: null, end: null, sort: 0 } : null;
  }
  const timestamp = value => /(?:Z|[+-]\d\d:\d\d)$/.test(value) ? Date.parse(value) : NaN;
  const from = timestamp(start?.dateTime);
  const until = timestamp(end?.dateTime);
  if (!(from < until && from < day.end && until > day.start)) return null;
  return {
    ...item, start: clock.format(Math.max(day.start, from)),
    end: until >= day.end ? "24:00" : clock.format(until), sort: from,
  };
}

async function readAgenda(config, date, { getToken = calendarToken, request = fetch } = {}) {
  const day = dayBounds(date);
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

module.exports = { agendaConfig, createAgendaClient, readAgenda };
