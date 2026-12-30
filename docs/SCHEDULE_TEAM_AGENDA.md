# Schedule Week: one read-only calendar per team

**Off by default.** Team onboarding is operator-managed, not a personal calendar preference. Configuration applies to one verified Platform organization/team pair. There is no global default or browser-supplied source selector. Everyone with active, direct staff access for that primary team can see the same agenda in Week. For an approved source only, the explicitly paired publisher can also be an active organization staff admin with matching primary organization, club and team. No player, guest or other team gets access.

## Mixed Google calendars: individual approval by default

NC Courage uses its **existing** Google calendar. No Teamworks access, request, title changes, OAuth connection to Teamworks, public subscription URLs, or changes to the upstream sync. Do not configure a mixed calendar as the direct reader below.

**Owner setup** (one private script, Google owner and platform publisher per team):

1. Create a standalone private Apps Script project using the three files in `scripts/schedule-agenda-google/`. No other editors. In Project Settings, save `CALENDAR_ID` (secondary group calendar owned by this account) and `TIME_ZONE` (matching IANA zone) as Script Properties. Never put them in source. Deploy a web app as the owner, **Only myself**. Do not change access to anyone, even in the club.
2. The owner reviews Google's consent. The [Calendar service](https://developers.google.com/apps-script/guides/services/advanced) uses Calendar events read-only (Google grants this across accessible calendars; the code selects the configured ID only), OpenID for publisher identity, trigger management and external requests to the single allowlisted Football Science endpoint. No calendar write access. Respect Workspace restrictions. There is no service account or cloud administration for this path.
3. Open the owner-only preview. Inactive preview makes no Football Science call. Provide only the connection details shown there to the authorized operator. Never send bearer tokens, calendar links, credentials or event lists. Verify ownership, the publisher's active manager role and team assignment independently.
4. Operator: apply the reviewed migration `20261218181057_schedule_approved_agenda.sql` via the database release workflow. Provision exactly one empty row in `schedule_approved_agendas` from verified platform organization, team, publisher profile and calendar fingerprint. Verify organization/team on platform_teams. RLS deliberately has no client policies: only server access is permitted. The service role may only update entries and captured_ms. Add the following production-only mapping to `SCHEDULE_TEAM_AGENDAS`, replacing placeholders privately:

```json
[{
  "type": "approved",
  "organizationId": "<platform organization UUID>",
  "teamId": "<platform team UUID>",
  "publisherId": "<platform user UUID>",
  "timeZone": "<IANA zone>",
  "clientId": "<dedicated Google script client id>",
  "publisherHash": "<SHA256 of the owner's Google subject>",
  "calendarHash": "<SHA256 of the exact calendar id>"
}]
```

5. After deployment verify the production mapping. The owner runs `connect_` once from the script editor. This checks delivery of an empty snapshot before installing a five-minute [Google trigger](https://developers.google.com/apps-script/guides/triggers/installable). The server verifies the [Google ID token](https://developers.google.com/identity/gsi/web/guides/verify-google-id-token), paired subject, audience and active staff write permission on every POST. No server access to the original Google calendar. No credential in the Week client.
6. In the private view select one occurrence, choose Team, Staff or Club and confirm. All three mean **authorized staff of this team only**. No inferred approval. A later time change follows that same instance; a changed title, private or guest booking, missing occurrence or cancellation removes it on the next successful scan. No participant names, notes, locations, links, Google event IDs or unapproved titles are sent to Week. Choose Not shared and Withdraw to revoke. Approval describes the local decision, not delivery if the request failed.
7. Verify with synthetic approved bookings first, including withdrawal, two staff roles and a different team. Check Month is unchanged. The window covers yesterday through 34 days ahead in the team's zone, up to 45 approvals. Snapshot updates replace the single row only if newer. Week refuses snapshots after 15 minutes without a successful refresh. This is a **display expiry**, not automatic database erasure. Normal visibility delay is up to two five-minute polling cycles plus provider delays.
8. To disconnect, run `disconnect_` in the private editor, verify the empty snapshot, remove the team's server mapping and delete its snapshot via the operator. Revoke the app and disable its deployment. If Google is inaccessible, disconnect server-side and remove the snapshot first; never transfer an old pairing to another team.

### Optional calendar-wide sharing for a paired owner

Only with explicit permission to share confirmed bookings, including individual, invited and private ones, with the team's authorized staff, the owner may run `shareAllBookings_` in the private editor. Update the private web app to the matching version first. This publishes immediately. After acknowledgement the existing five-minute trigger follows additions, edits, time changes and cancellations. No new OAuth scopes or access for other teams. A new pairing starts in manual mode.

By default, the publisher shares titles and times with the Staff label. Attendee lists, descriptions and links are excluded. Unsafe or empty titles become "Calendar event". No manual per-item changes are accepted while automatic sharing is on. The rolling window is unchanged. Automatic sharing accepts the full ten pages of 250 events (2,500 entries, 4 MiB maximum). An incomplete scan or rejected publication never replaces a complete snapshot.

**Delayed display:** Apply the schedule_agenda_display_window migration, release the compatible API and both clients, then update the private owner's Code.gs. Keep the same pairing, scopes and five-minute trigger. Only a successful automatic publication opts its own snapshot into delayed display. Manual and legacy publications clear that flag. Never use a previous snapshot after a successful withdrawal or empty publication.

Home Day Schedule and Schedule Week send X-Agenda-Display: delayed-v1 and recheck staff access on each request. After 15 minutes without a new publication they label the last complete programme with its team-local sync time. It expires 24 hours after capture, not after loading. No persistent browser fallback: missing access, a removed mapping, or an unverifiable response clears the feed. Academy, notifications and older clients retain the 15-minute limit. Disconnect by withdrawing and removing the mapping as above; if an owner cannot publish a withdrawal, remove the server mapping immediately.

Run `resumeApprovals_` in the owner editor to stop automatic sharing and republish only still-valid manually approved items. Verify receipt and the selected date in Week. Never change another calendar's pairing, expose the private editor, or import these entries into Month.

### Academy Hours

Academy uses the approved team training start minus 150 minutes and end plus 60 minutes in team local time. Missing, conflicting or midnight-crossing times require staff review. The publisher keeps elapsed intervals by team and date in the private server record `fs-academy-meals-v3:<teamId>`. The Squad projection retains the `academyMeals` field for compatibility and identifies the rule as `training-offsets`. Previous meal and meeting archives remain separate. Staff corrections and absences take precedence. The current and previous day follow published changes or withdrawals. Older dates retain the last completed interval. Dates that left the feed before capture began require staff review. Current intervals expire with the approved snapshot. Staff can correct times in Academy without editing the published agenda.

### Optional locations in Home

The paired Google owner can enable locations separately for a calendar already using automatic sharing. First confirm the club allows authorized team staff to see locations for standard events marked default or public, including invitations. Check that these events use suitable venue labels. Private, confidential and private-copy events keep their locations hidden. Manual approvals and the dedicated Google group connector keep their existing fields.

1. Release the compatible Football Science API first. Update `Code.gs` and `Review.html` in the existing private owner script and update its owner-only web app deployment. Keep the existing pairing, scopes, permissions and trigger. An application release alone leaves the private script unchanged.
2. Run `shareLocations_` once in the owner editor. A successful delivery enables future location updates for this pairing. Verify a known location, such as “Pitch 1”, and an event without a location on Home after the next refresh.
3. Run `stopSharingLocations_` to republish without locations. Switching to manual sharing or disconnecting also clears the choice. If withdrawal delivery fails, future refreshes omit locations. Verify the next successful snapshot or wait for the existing snapshot to expire before relying on removal.

Only the calendar's explicit location field can supply a venue. The publisher accepts plain labels up to 120 characters and omits blanks, unsupported punctuation, links, email addresses and phone-like strings. Missing or excluded locations leave the activity visible without a venue. Previous snapshots remain compatible.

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

## Direct reader runtime (dedicated calendars only)

Authenticated `GET /api/schedule-agenda?date=YYYY-MM-DD` verifies active membership and Schedule read access. Google uses `calendar.events.readonly`. Week receives the team's display name, time zone and published times, titles and audience labels. No calendar writes, shared event cache, import job or planner persistence. Week refreshes on selection, when returning to the tab and every five minutes while open. Month does not query the source.
