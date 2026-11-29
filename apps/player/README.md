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

Shared backend changes use the official staff Safe Lane. Verify the reviewed
Courage migration `20261127025506` and database backup coverage as part of
launch preparation. Use isolated practice accounts to verify sign-in, own-data
access, account revocation, RPE validation, and denial of staff data.

## Local build and checks

Run from this directory on Node 24.

```sh
npm ci
npm run build
npm test
```

The standalone build used by these tests writes `.vercel/output`. Its browser
code and the Sites app share the Courage player profile.
