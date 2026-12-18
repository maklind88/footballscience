# NC Courage: Schedule Week calendar setup

For the club's Google administrator and the Football Science operator. **Off by default.** No Google password, service-account key, private calendar link, or user access token should be sent to anyone.

## Publication rule to approve first

NC Courage contains both shared and individual events. Do not treat calendar membership, a public event, a coach's name, or a word such as "training" as consent to share.

Only use these exact prefixes at the beginning of the Google event title to publish to the team's authorized **staff** in Week:

| Example (fictional) | Display |
| --- | --- |
| `[TEAM] Video review` | Video review, Team |
| `[STAFF] Staff briefing` | Staff briefing, Staff |
| `[ORG] Club meeting` | Club meeting, Club |

The labels describe who an event concerns. They do not grant access to players or other teams. Check that calendar editors understand the convention, that existing matching titles are safe and that no personal information is in a published title. Existing unmarked events stay hidden. Do not mass-label events.

Only confirmed, standard events organized by this calendar, without a guest list, qualify. Private, confidential, copied, invited, tentative, cancelled, unmarked or ambiguous events are excluded. Removing the prefix withdraws a publication. A title alone cannot detect a mistakenly labelled personal appointment.

The server reads a limited set of fields from **the selected day of the mixed calendar** to filter these records. Google reader access is calendar-wide; an ordinary, unmarked appointment may be readable by the integration account even though it is not returned to the app. If this is unacceptable, leave the integration disabled and use a dedicated shared-only calendar instead.

## Google administrator

1. In an approved Google Cloud project enable Calendar API, IAM Service Account Credentials API and Security Token Service. Use a dedicated service account with no project-wide roles, no keys and no domain-wide delegation.
2. With club approval, share only the correct **NC Courage** Google group calendar with that account as **See all event details** (reader), never editor or owner. Do not make the calendar public. Verify its time zone is America/New_York. If external sharing is restricted, do not weaken domain rules.
3. Configure a dedicated Workload Identity Federation pool and OIDC provider for the canonical Vercel team issuer with the provider's default audience. Map `google.subject` to `assertion.sub`; restrict to the verified production project and environment. Bind **Workload Identity User** on this service account only to the exact production subject `owner:TEAM_SLUG:project:footballscience:environment:production`. Do not allow a whole pool, previews or staging. Confirm the issuer, subject and project with the operator before granting access.
4. Provide the operator the calendar ID (Google Calendar settings > Integrate calendar), provider resource name and service account email through an approved private channel. No credential file is needed.

References: [Google Calendar access](https://developers.google.com/workspace/calendar/api/concepts/sharing), [Calendar events list](https://developers.google.com/workspace/calendar/api/v3/reference/events/list), [Vercel OIDC for Google Cloud](https://vercel.com/docs/oidc/gcp), [Google Workload Identity Federation](https://cloud.google.com/iam/docs/workload-identity-federation-with-other-providers).

## Football Science operator

1. Verify the active Platform organization and team UUIDs for NC Courage against Platform Identity (not legacy Squad IDs). Confirm the read audience and Google setup with the club. Verify OIDC on the canonical production project.
2. Only after approval, set the server-only sensitive production variable `NC_COURAGE_AGENDA` to JSON with these five fields, replacing placeholders. Do not commit the real values.

```json
{
  "organizationId": "<platform organization UUID>",
  "teamId": "<platform team UUID>",
  "calendarId": "<calendar id>@group.calendar.google.com",
  "serviceAccount": "<dedicated account>@<project>.iam.gserviceaccount.com",
  "provider": "projects/<number>/locations/global/workloadIdentityPools/<pool>/providers/<provider>"
}
```

3. Apply through the normal production release. Verify against a club-approved marked entry and an unmarked control. Check Week on a staff account, deny guest/player and unrelated teams, and confirm Month, notes and Session Planner are unchanged. Test a time change and withdrawal with authorized test data only. Do not log events, tokens or IDs.
4. To disconnect, remove calendar sharing immediately, remove the workload identity grant and production variable, and redeploy. Open clients clear on date, account or view change, a failed refresh, or reload.

## Runtime

Authenticated `GET /api/schedule-agenda?date=YYYY-MM-DD` checks the active primary organization, team and direct staff membership with Schedule read permission. The Google access scope is `calendar.events.readonly`. Only the time span in Eastern time, clean display title and audience of each accepted event reach Week. There is no calendar write path, server-side event cache, background import, or local or central planner persistence. Week checks on selection, when returning to the tab, and every five minutes while open. Other views never need the feed. With no configuration, Week stays unchanged.
