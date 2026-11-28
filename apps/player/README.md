# Football Science Player

`apps/player` builds a separate Vercel application for `player.footballscience.xyz`.
The HTML, style and browser code reuse the Courage player profile. The output
contains four same-origin player endpoints and no staff pages or public staff
assets. The app uses the same Supabase Auth, Squad binding, IDP, Wellness, GPS
and RPE sources as Football Science.

## Build and check

Run from this directory on Node 24.

```sh
npm ci
npm run build
npm test
```

The Vercel Build Output API artifact is `.vercel/output`. The staff
deployment does not use it.

## First Launch

1. Confirm the staff baseline is safe to release. Publish the Courage staff
   integration with Safe Deploy so linked accounts are blocked from staff data
   and staff can link players, share IDP focus and open RPE. Apply the reviewed
   Courage profile migration `20261127025506` in the intended Supabase
   environments before relying on these actions. Check database backups first.
2. Create the CLI-managed Vercel project `footballscience-player` on the same
   Vercel team. Keep automatic Git deployments disconnected. Add just the
   `player.footballscience.xyz` domain to this project and verify its DNS. Keep
   the existing apex and staff aliases on the staff project.
3. Enable Vercel system environment variables. Set `SUPABASE_URL`,
   `SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY` server-side for the
   player project. Production uses Courage production. Privately configured
   previews use staging. The player API rejects any other mapping.
4. Set the GitHub `player-production` environment for `main`. Add environment
   variables `VERCEL_ORG_ID` and `VERCEL_PLAYER_PROJECT_ID`, and a project
   deployment credential in `VERCEL_TOKEN`. Configure `PLAYER_QA_EMAIL` and
   `PLAYER_QA_PASSWORD` for the isolated, active Courage practice account.
   If Vercel protection covers the staged URL, provide its project-specific
   bypass secret in `PLAYER_AUTOMATION_BYPASS`.
5. After the user's release instruction, run `npm run release:traffic` from
   the repository root and dispatch **Player Production Deploy** on `main`.
   It builds and tests only the player artifact. The job stages an
   exact production build without assigning the custom domain, confirms the
   staff boundary and player login on that build, and promotes the same
   deployment. It repeats the checks on the custom domain.
6. For initial acceptance, use two expiring and isolated Courage practice
   accounts with separate RPE assignments. Confirm 1 and 10 persist in
   Supabase, 0 and 11 are rejected, and the two accounts cannot read each
   other's data. Remove test answers and accounts. Link real players through
   the existing admin workflow after verification.

On subsequent releases, run the Player workflow independently for player UI
changes. Auth, database or other shared contract changes still need Safe Lane
verification against both applications. Roll back only the player deployment
for a player UI problem.
