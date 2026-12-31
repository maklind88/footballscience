# Staff incident alerts

Open **Admin → Incidents** as the designated platform owner. The Staff bell links to the same view and counts distinct open technical problems. The panel counts individual cases, including those inside a group. Marking one case handled leaves other cases intact.

## How priority is calculated

The source of truth is the private Staff incident ledger. The server and the Admin view use the same pure function in `src/core/staff-incident-priority.mjs`. Each case counts once. Replayed requests have a stable identity. Earlier collection filters can combine repeated signals over 15 minutes, so counts represent recorded cases, not raw failures or people.

For each case, find the largest cluster containing it with matching module, diagnostic code and status in a span shorter than one hour. Use server creation times. An older open cluster stays visible until handled or recovered. A later recovery removes that case from the open count. Different teams can contribute to the same platform-wide pattern. No team or individual is identified in the summary.

| Type | Normal | High | Critical |
| --- | --- | --- | --- |
| Local storage full or unavailable | — | 1–2 | 3 or more |
| Backup or database busy, unconfirmed or runtime error | — | 1–2 | 3 or more |
| Other open technical signals | 1–2 | 3–5 | 6 or more |
| Device offline | Always | — | — |

Handled and automatically recovered cases are low priority. These initial rules guide triage. They do not prove a specific root cause or data loss.

## Notification delivery

Only a new, confirmed high or critical case can reserve a system notification. The reservation shares the case's atomic database revision. A repeat for the same module and code is suppressed for an hour, except for an upgrade to critical. In any 15 minutes there are at most five reservations. Once three slots are used, only critical alerts are eligible.

The configured support Mac must still be opted in. The owner, current case, priority and reservation are checked again before delivery. The push contains a severity and an opaque tag. An offline, disabled or unavailable device does not trigger delivery to other accounts or browsers. Push is best effort. The private bell fetches the current counts separately while visible and on opening. A failed push cannot roll back a case. A notification already delivered can outlive a subsequent resolution.

An owner can use **Send test alert** to test the configured device without creating an incident. Apple acceptance confirms handoff. Visual delivery depends on the device, its notification settings and its installed worker version. Older workers can show a generic reminder until updated.

## Verification

Run against isolated fixtures from the repository root with dependencies installed. Never trigger a production data failure to test an alert.

```sh
npx playwright test -c qa/playwright.config.mjs --project=api-contracts qa/staff-incident*.api.spec.mjs
npx playwright test -c qa/playwright.config.mjs --project=chromium qa/staff-incident*.smoke.spec.mjs qa/support-inbox.smoke.spec.mjs qa/staff-notification-worker.smoke.spec.mjs
```

The worker test injects a synthetic push after closing the test window. The two-profile test substitutes isolated identities, database and transport and exercises the normal HTTP handler. The owner-only summary returns counts, and the ordinary Staff sender receives only a receipt.
