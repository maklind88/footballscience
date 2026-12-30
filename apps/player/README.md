# Football Science Player

The player UI uses Football Science's existing player API through its Sites
server. The staff deployment serves the backend at
`https://footballscience.xyz/api/player-app?operation=...`.

| Operation | Method | Request |
| --- | --- | --- |
| `session` | POST | JSON email and password |
| `checkins` | GET | Bearer token and query `view=profile&week=YYYY-MM-DD` |
| `checkins` | POST | Bearer token, same query, and JSON week, activity ID and rating |
| `account` | PATCH | Bearer token and JSON name or password action |
| `photo` | POST | Bearer token and JSON image data URL |

Responses carry `X-Football-Science-Player-Api: 1` and are private with no
caching. Football Science Auth verifies each player's Squad binding. IDP and
Performance remain responsible for published development focus, GPS, Wellness
and RPE.

Publish shared backend changes through the staff application's release path.
For the first production release, verify database backup coverage and deploy the staff
version with the 1–10 RPE scale before applying the reviewed Courage
migration `20261127025506`. The previous staff page still offers 0.

Run **Player Production Login Proof** on that exact live `main` SHA after
the migration. It uses two expiring practice accounts to verify sign-in,
own-data access, RPE validation, and denial of staff data. After this passes,
verify the Sites app with an authorized player account before routing the
custom domain to Sites.

## Local build and checks

Run from this directory on Node 24.

```sh
npm ci
npm run build
npm test
```

The standalone build used by these tests writes `.vercel/output`. Its browser
code and the Sites app share the Courage player profile.

## Nutrition

Use the existing player bearer token. Get the published menu and any private
plan with `GET /api/player-app?operation=nutrition&week=YYYY-MM-DD`. The week
starts on Monday in the club calendar. Send an acknowledgement, question or
adjustment with `POST /api/player-app?operation=nutrition` and a JSON body
containing `week` and `change`. The change has `action` (`ack`, `question` or
`adjustment`), `version` from the published plan, and `date` within that week.
Include `text` for a private message. Both methods return the current week.
Player, organization and team are derived from the active player binding.
Practice accounts are excluded. A week with no personal plan has `plan: null`.
The standalone build exposes the same operations at `/api/nutrition`.

The player UI is a dependency-free ES module and matching stylesheet in
`src/modules/performance/player-nutrition.{mjs,css}`. Call
`mountPlayerNutrition(element, { loadWeek, onUnauthorized })` only after sign-in.
The shell supplies `loadWeek({ week, change, signal })`, returning the parsed
response on success and throwing an error with its HTTP `status` on failure.
Omit the change for a read. The callback `onUnauthorized(error)` lets the shell
end an invalid session. Invoke the returned cleanup function on navigation,
account change or sign-out to abort the request and discard private content.
