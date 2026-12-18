# Schedule Week: one read-only calendar per team

**Off by default.** Team onboarding is operator-managed, not a personal calendar preference. Configuration applies to one verified Platform organization/team pair. There is no global default or browser-supplied source selector. Everyone with active, direct staff access for that primary team can see the same agenda in Week. No player, guest or other team gets access.

## NC Courage: Teamworks first

The candidate is **Courage Master** in Teamworks Hub, not the personal Teamworks calendar, its mixed NC Courage Google sync, NCFC Master, or U23 Master. A master calendar name is not evidence that every event is shared. Do not stop, replace, or reuse an individual's calendar sync. Do not export personal calendars to the service.

The [Hub API](https://teamworks.com/en-gb/hub) supports calendar integration. [Personal calendar sync](https://help.teamworks.com/hub/s/article/sync-an-external-calendar-with-teamworks) is a different feature. A Hub source is **not connected or implemented** until a supported, club-approved read path is verified. Never use browser login sessions or private web endpoints as service credentials.

Request for the Teamworks contact (no secrets or live data):

> Can NC Courage enable read-only Hub calendar access scoped to Courage Master only? We need stable calendar and event IDs, event title, start/end, time zone, audience group IDs, visibility, cancellations and changes to recurring events. Can you confirm the minimum permissions, authentication method, availability under our plan, and provide documentation and a redacted example? We do not need individual calendars, attendee names, notes, messages, profiles or write access.

Before activation: verify source ownership, exact IDs for team-wide, staff-wide and organization-wide events and exclusion of private/individual entries. If the API cannot prove these, request a dedicated publication-only calendar or keep this team disconnected. Do not guess audience from titles, activity types or number of attendees. Validate changes, revocations and cancellations with approved fixtures before going live.

## Optional Google group calendar connector

Only use a dedicated, approved publication calendar for a team that chooses Google. The Google connector does not retrieve Teamworks directly. A different connection requires a verified provider contract. Google reader permission covers the whole source, so do not use a personal calendar.

Only use these exact prefixes at the beginning of the Google event title to publish to the team's authorized **staff** in Week:

| Example (fictional) | Display |
| --- | --- |
| `[TEAM] Video review` | Video review, Team |
| `[STAFF] Staff briefing` | Staff briefing, Staff |
| `[ORG] Club meeting` | Club meeting, Club |

The labels describe who an event concerns. They do not grant access to players or other teams. Check that calendar editors understand the convention, that existing matching titles are safe and that no personal information is in a published title. Existing unmarked events stay hidden. Do not mass-label events.

Only confirmed, standard events organized by this calendar, without a guest list, qualify. Private, confidential, copied, invited, tentative, cancelled, unmarked or ambiguous events are excluded. Removing the prefix withdraws a publication. A title alone cannot detect a mistakenly labelled personal appointment.

## Google administrator

1. In an approved Google Cloud project enable Calendar API, IAM Service Account Credentials API and Security Token Service. Use a dedicated service account with no project-wide roles, no keys and no domain-wide delegation.
2. With club approval, share only the correct team's publication calendar with that account as **See all event details** (reader), never editor or owner. Do not make the calendar public. Verify its time zone matches the team's configured IANA zone. If external sharing is restricted, do not weaken domain rules.
3. Configure a dedicated Workload Identity Federation pool and OIDC provider for the canonical Vercel team issuer with the provider's default audience. Map `google.subject` to `assertion.sub`; restrict to the verified production project and environment. Bind **Workload Identity User** on this service account only to the exact production subject `owner:TEAM_SLUG:project:footballscience:environment:production`. Do not allow a whole pool, previews or staging. Confirm the issuer, subject and project with the operator before granting access.
4. Provide the operator the calendar ID (Google Calendar settings > Integrate calendar), provider resource name and service account email through an approved private channel. No credential file is needed.

References: [Google Calendar access](https://developers.google.com/workspace/calendar/api/concepts/sharing), [Calendar events list](https://developers.google.com/workspace/calendar/api/v3/reference/events/list), [Vercel OIDC for Google Cloud](https://vercel.com/docs/oidc/gcp), [Google Workload Identity Federation](https://cloud.google.com/iam/docs/workload-identity-federation-with-other-providers).

## Football Science operator

1. Verify each active Platform organization/team pair against Platform Identity, not legacy Squad IDs. Confirm the audience and provider with the club. Verify OIDC on the canonical production project.
2. After approval only, provision the server-only sensitive production variable `SCHEDULE_TEAM_AGENDAS` as a JSON array. Each team needs a unique calendar and service account. Reject duplicate assignments, invalid time zones and malformed settings before rollout. Never commit real values.

```json
[{
  "organizationId": "<platform organization UUID>",
  "teamId": "<platform team UUID>",
  "timeZone": "<IANA zone, e.g. Europe/Stockholm>",
  "calendarId": "<dedicated calendar id>@group.calendar.google.com",
  "serviceAccount": "<dedicated account>@<project>.iam.gserviceaccount.com",
  "provider": "projects/<number>/locations/global/workloadIdentityPools/<pool>/providers/<provider>"
}]
```

3. Use the supported release command. Check Week with two accounts from the same team and one from another team against approved test events. Deny guests and players. Check time changes, withdrawal, account changes and Month isolation. Never log private events, tokens or IDs.
4. To disconnect one team, revoke its calendar share and workload grant, remove only its mapping, and redeploy. Reload any open clients to clear displayed entries immediately.

## Runtime

Authenticated `GET /api/schedule-agenda?date=YYYY-MM-DD` verifies active membership and Schedule read access. Google uses `calendar.events.readonly`. Week receives the team's display name, time zone and published times, titles and audience labels. No calendar writes, shared event cache, import job or planner persistence. Week refreshes on selection, when returning to the tab and every five minutes while open. Month does not query the source.
