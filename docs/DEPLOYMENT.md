# Deployment

Current operating model: `distributed-specialist-v4` (2026-08-25).

Football Science is deployed to Vercel and aliased to `footballscience.xyz`.

## Direct Production Publication

Publish requested product changes directly to production as soon as they are ready.

The task owner validates the changed behavior, commits the intended files, deploys, and verifies the result on the live domain. Implementation includes publication by default. Follow explicit local-only or no-deploy instructions. Cross-chat handoffs carry status only.

From a clean, committed checkout of the intended change:

- Use `npm run deploy:ui` when the UI-path checks accept the change.
- Use `npm run deploy` for ordinary product changes. It runs the project's isolation, syntax, release-rule, storage, and security checks. It aligns the exact SHA with `main`, verifies the Vercel build before promotion, and confirms the production domain serves that deployment.
- Use a specialized workflow only where the change depends on it. The staged release command is `npm run deploy:safe`. Its GitHub workflow verifies the exact staged SHA before promotion. The lower-level `npm run release:ship` defaults to direct publication when called with `--deploy`.
- Verify the changed behavior at `https://footballscience.xyz` after the deploy.

The release commands use the canonical Vercel project and check for active release workflows. Staging, production, and rollback jobs dispatched through GitHub share one production-edge concurrency group. Use isolated branches to avoid publishing unfinished work from other chats.

Full QA, staging deploy, and GitHub production deploy install dependencies through `node scripts/ci-install.mjs`. It runs unmodified `npm ci`, with at most two additional attempts (after 15 and 30 seconds) only when the FFmpeg GitHub release download returns HTTP 429, 502, 503, or 504. Other errors, cancellation, or a third failed attempt stop the job.

### Manual Flow

Use the manual flow only when you need direct control over a safe release step:

```bash
npm run release:gate
```

`release:gate` runs the release preflight, the production safety gate, and then the full QA deploy gate. It blocks normal releases when:

- the working tree has uncommitted changes
- the branch is behind its upstream
- local commits have not been pushed to GitHub
- the release is not running from `main`
- the `staging` branch does not contain the exact same code tree as the production candidate
- staging and production URLs or Supabase refs are missing or point to the same backend
- authenticated staging/live QA credentials are missing

Emergency overrides exist for hotfixes only:

```bash
RELEASE_ALLOW_DIRTY=1 RELEASE_ALLOW_UNPUSHED=1 RELEASE_ACK_EMERGENCY=1 npm run release:gate
```

Only deploy after the gate passes:

```bash
npx --yes vercel@53.2.0 deploy --prod --yes
```

Copy the deployment URL returned by Vercel.

After Vercel reports `READY`, run:

```bash
npm run release:postdeploy
```

This verifies the live domain, `app.js`, `/api/client-config`, and that `/api/app-state-backup` plus `/api/app-state-backup-status` are not anonymously accessible.

## Production Monitoring

[Production Monitor](https://github.com/maklind88/footballscience/actions/workflows/production-smoke.yml) is scheduled every six hours. It checks Live availability, authentication, backup/restore readiness, and selected authenticated flows. Failed monitor runs feed [Production Incident Alert](https://github.com/maklind88/footballscience/actions/workflows/production-incident-alert.yml), which opens or updates an issue. Use the monitor to detect regressions after publication and targeted verification to prove the changed behavior.

## CI Gate

GitHub Actions runs the complete `npm run qa` coverage on pushes to `main`, pull requests, staging deploys, and staged production deploys through the reusable `.github/workflows/full-qa.yml` workflow. Static/security gates and API contracts run in dedicated jobs while the complete browser suite is split test-by-test across four isolated shards. Every job is required; this changes wall-clock time, not test coverage.

The reusable workflow also runs:

- `npm run release:preflight`
- `npm run security:audit`

`npm run qa` also runs `npm run qa:supabase`, a static migration safety gate that checks ordering, destructive SQL, RLS, default grants, and `security definer` guardrails for every file in `supabase/migrations`.

CodeQL runs through `.github/workflows/codeql.yml`, and Dependabot is configured in `.github/dependabot.yml` for npm and GitHub Actions updates.

Staged production deploys run through `.github/workflows/production-deploy.yml`. The workflow is manual-only so a push to `main` can run QA without automatically deploying live. `npm run deploy:safe` dispatches this workflow after staging verification, and the workflow requires the staging and production safety configuration, verifies staging smoke, deploys through Vercel CLI, runs `npm run release:postdeploy`, and then runs authenticated live QA.

Staged production deploys must fail closed when required secrets or staging isolation are missing. Do not bypass the project deploy commands or CI workflow with ad hoc production deploys.

`staging.footballscience.xyz` is a protected Preview domain bound to the `staging` Git branch in Vercel. The active Firewall rule `Deny staging hostname on Production` denies requests for that hostname on Production deployments. Release tooling verifies the domain binding before changing production traffic. Staging QA uses the linked project's short-lived Vercel identity for the staging origin and verifies the expected database before authenticated requests.

Automatic Vercel Git production builds are blocked by `vercel.json` through `scripts/vercel-ignore-build.mjs`. Preview/staging builds continue, but production should go through `npm run deploy`, `npm run deploy:safe`, the staged GitHub workflow, or an explicitly acknowledged emergency path.

Required GitHub repository secrets for CI deploy:

```bash
VERCEL_TOKEN
VERCEL_ORG_ID
VERCEL_PROJECT_ID
LIVE_QA_USERNAME
LIVE_QA_PASSWORD
STAGING_QA_USERNAME
STAGING_QA_PASSWORD
```

`VERCEL_TOKEN` must be a long-lived Vercel account token stored only in GitHub Secrets. Do not use a temporary local Vercel CLI session token for normal releases. Staging, production deploy, and rollback all run:

```bash
npm run release:vercel-token
```

This calls the Vercel API, proves the token is valid, and proves it can access the configured `VERCEL_PROJECT_ID` under `VERCEL_ORG_ID` before any Vercel deploy or rollback command can run.

Required GitHub repository variables:

```bash
LIVE_QA_BASE_URL  # defaults to https://footballscience.xyz
STAGING_QA_BASE_URL
SUPABASE_PROJECT_REF
STAGING_SUPABASE_PROJECT_REF
```

Remote Supabase migration verification lives in `.github/workflows/supabase-migrations.yml`. It runs automatically when migration files are pushed to `main`, and it can be started manually from GitHub Actions. Required secure configuration:

If the remote Supabase credentials are not configured yet, the workflow still runs the local migration safety gate and then exits successfully with a clear notice that remote verification was skipped.

```bash
SUPABASE_ACCESS_TOKEN  # GitHub secret
SUPABASE_DB_PASSWORD   # GitHub secret
SUPABASE_PROJECT_REF   # GitHub repository variable
```

The remote gate runs:

```bash
npm run qa:supabase
npm run qa:supabase:remote
```

`qa:supabase:remote` links the CI runner to the target Supabase project, lists local vs remote migrations, runs linked database linting, and runs `supabase db push --dry-run`. Do not put these values in source files.

### Automated Supabase database health

`Supabase Database Health` is a separate read-only GitHub Actions workflow. It runs a light production inspection Monday through Saturday and a deeper inspection on Sunday. It can also be started manually in `daily` or `weekly` mode.

The workflow uses the existing `platform-production` environment with `SUPABASE_DB_PASSWORD`, `SUPABASE_PROJECT_REF`, and the non-secret `SUPABASE_DB_POOLER_HOST`. It connects through Supabase's session pooler on port 5432 so GitHub Actions can use the IPv4-compatible path. Only aggregate status and signal counts are written to the GitHub run; raw query text, credentials, connection strings, and detailed database metadata are not stored.

The health workflow only runs `supabase inspect db` commands. It never changes the database automatically: it does not execute SQL, migrations, deploys, index changes, query cancellation, vacuum commands, or repair operations. Codex reports whether the result is green, yellow, or red and proposes a separate investigation plan when needed. Any fix requires explicit user approval and a reviewed branch/migration flow.

When a daily report is red because of a long-running query or an exclusive lock, run the workflow manually with `investigate` enabled. That mode adds one fixed read-only query under `default_transaction_read_only=on` and stores only privacy-safe categories, age buckets, booleans, and short one-way fingerprints so repeated signals can be correlated. It intentionally omits raw SQL, relation names, process IDs, transaction IDs, application names, user names, and database values, and it still makes no database changes.

Authenticated live smoke requires a dedicated test account and these CI/local environment variables:

```bash
LIVE_QA_USERNAME
LIVE_QA_PASSWORD
LIVE_QA_BASE_URL
```

`LIVE_QA_BASE_URL` defaults to `https://footballscience.xyz`.

The workspaces in the More menu require a single preview owner. Before releasing the owner gate, set `PLATFORM_PREVIEW_OWNER_USER_ID` in the Vercel runtime environment to the active owner's Supabase Auth UUID for that environment. The account also needs its server-owned platform admin role. A missing or invalid UUID leaves the menu unavailable. Use a separate account for shared release QA so the smoke test can verify denied access. The gate applies to workspace navigation. Shared APIs and signed recipient views keep their existing authorization.

Two-account chat smoke is mandatory in production deploy, production monitor, and rollback workflows. It can run in either of two safe modes:

```bash
# Optional permanent peer account
LIVE_QA_PEER_USERNAME
LIVE_QA_PEER_PASSWORD

# Or dynamic peer setup through the admin QA account
LIVE_QA_EXPECT_ADMIN=1
LIVE_QA_REQUIRE_PEER_CHAT=1
```

When peer credentials are absent and `LIVE_QA_EXPECT_ADMIN=1`, the live smoke creates or refreshes the dedicated `live-chat-peer@footballscience.qa` account through `/api/admin-users`, sets a fresh temporary password for that run, proves DM unread state and read receipt end to end, and cleans up the test message.

Production monitoring runs through `.github/workflows/production-smoke.yml` under the GitHub Actions name `Production Monitor`. It runs every six hours and can also be started manually. The monitor runs `npm run release:monitor`, which verifies the live domain/API without requiring the current `main` checkout to match the live `app.js` hash, checks that the latest app-state backup pointer matches a real Supabase Storage backup, verifies sanitized restore-readiness metadata for every protected module key, runs a read-only restore drill against the latest backup entries, and then runs authenticated live smoke. It fails clearly if the live QA or cron secrets are missing.

Production incident alerting runs through `.github/workflows/production-incident-alert.yml` under the GitHub Actions name `Production Incident Alert`. It opens or updates a GitHub issue when `main` QA, Supabase migrations, production deploy, production monitor, or rollback fails. The workflow has `issues: write` only so it can create an incident record; it must not include secrets, raw backup entries, auth tokens, or user content.

Run the incident guard locally with:

```bash
npm run release:incident-readiness
```

The release process is protected by `npm run release:rules`. This rule check is part of `npm run qa` and fails if the staging deploy, production deploy, production monitor, rollback workflow, or Vercel production-build blocker are removed or weakened.

## Rollback

Use rollback only when live production is broken and the safest action is to restore a known-good Vercel deployment.

Preferred rollback path:

1. Open GitHub Actions.
2. Start `Production Rollback`.
3. Paste the known-good Vercel deployment URL or deployment id.
4. Type `ROLLBACK` in the confirmation field.
5. Wait for rollback, postdeploy verification, and authenticated live smoke to pass.

The rollback workflow uses:

```bash
npx --yes vercel@53.2.0 rollback <deployment-url-or-id> --yes --timeout=5m
npm run release:postdeploy
npm run qa:live:required
```

If a rollback follows a data migration, restore data only after code rollback is verified and only from a known-good Supabase backup/snapshot. Code rollback first; data restore second.

## Alias To Domain

```bash
npx vercel alias set <deployment-url>.vercel.app footballscience.xyz
```

## Verify

Use a cache-busting URL:

```bash
curl -I "https://footballscience.xyz?verify=YYYYMMDD-HHMM"
```

```bash
curl https://footballscience.xyz/api/client-config
```
should now also return:

```json
{"ok":true,"url":"...","anonKey":"...","hasServiceRoleKey":true}
```

`hasServiceRoleKey` must be `true` for user creation, role lookup, and password reset to work.
If it is `false`, add `SUPABASE_SERVICE_ROLE_KEY` in Vercel and redeploy.

To compare live JavaScript with local:

```bash
curl --http1.1 -L "https://footballscience.xyz/app.js?verify=YYYYMMDD-HHMM" -o /private/tmp/live_app.js -w "%{http_code} %{size_download}\n"
shasum -a 256 /private/tmp/live_app.js app.js
```

If hashes match but the browser still shows old behavior, the cause is probably browser cache or localStorage data. Session Planner currently uses `football-session-planner-v3`.

The backup endpoint must be protected anonymously:

```bash
curl -i https://footballscience.xyz/api/app-state-backup
curl -i https://footballscience.xyz/api/app-state-backup-status
```

Expected without auth:

```json
{"ok":false,"reason":"Admin sign-in or Vercel cron secret required."}
```

## Daily App-State Backups

`vercel.json` schedules a daily production cron:

```json
{
  "path": "/api/app-state-backup",
  "schedule": "0 8 * * *"
}
```

Required production environment variable:

```bash
CRON_SECRET
```

When the cron runs, `/api/app-state-backup` writes timestamped Supabase Storage objects under `backups/app-state/` and updates `backups/app-state/latest.json`.

`/api/app-state-backup-status` is read-only and returns only metadata about the latest pointer and backup object. Vercel rewrites it to `/api/app-state-backup?mode=status`, so the check does not add another serverless function. Production monitor calls it with `CRON_SECRET` and fails if the backup is stale, missing, or does not match the pointer hash.

## Current Hosting Notes

- Domain: `footballscience.xyz`
- Vercel project name has been `footballscience`.
- Previous deployment/alias flow worked with Vercel CLI.

## Supabase central setup (för inloggning från alla datorer)

### 1) Lägg in miljövariabler i Vercel (obligatoriskt)

**Viktigt:** `postgresql://...`-strängen som står under *Connection string* används för SQL-klienter (psql) och går inte i frontend/JS-API:t.

Din app läser **bara** dessa variabler:
- `SUPABASE_URL`
- `SUPABASE_ANON_KEY`
- `SUPABASE_SERVICE_ROLE_KEY`

I Vercel-projektet `footballscience`, lägg till dessa miljövariabler för **Production**, **Preview** och **Development**:

```bash
SUPABASE_URL
SUPABASE_ANON_KEY
SUPABASE_SERVICE_ROLE_KEY
```

Värden:
- `SUPABASE_URL` = `https://<DITT_SUPABASE_PROJECT_REF>.supabase.co`
- `SUPABASE_ANON_KEY` = `anon`-nyckeln från Supabase → **Settings → API** → **Project URL** och **anon public**
- `SUPABASE_SERVICE_ROLE_KEY` = `service_role`-nyckeln från samma vy

`SUPABASE_SERVICE_ROLE_KEY` behövs för admin-funktioner (`admin-users`, användaruppslag för username-login, skicka lösenord osv.). Om den saknas kommer inloggning med användarnamn ofta att missa.

### 2) Lägg in rätt URL:er i Supabase

I Supabase → **Authentication** → **URL Configuration**:
- **Site URL**: `https://footballscience.xyz`
- **Redirect URLs**:
  - `https://footballscience.xyz`
  - `https://footballscience.xyz/*`
  - `https://footballscience-one.vercel.app`
  - `https://footballscience-one.vercel.app/*`

(Lägg gärna även `https://footballscience-one.vercel.app` under redirect om du använder preview/test-länkar också.)

### 3) Verifiera från server-sidan

```bash
curl https://footballscience.xyz/api/client-config
```

Skall svara:

```json
{"ok":true,"url":"...","anonKey":"..."}
```

Om du fortfarande får `Missing SUPABASE_URL or SUPABASE_ANON_KEY` är miljövariablerna inte rätt inlagda eller så har deployment inte uppdaterats.

### 4) Ny deployment efter ändring

Varje ändring i kod måste deployas:

```bash
npx vercel --prod --yes
```

### 5) Testa inloggning från annan dator

1. Öppna exakt samma URL som kollegan använder.
2. Logga in med `Email or Username` + lösenord (säg helst e-post först om de inte får första gången).
3. Om det fortfarande misslyckas, testa att öppna `/api/client-config` i samma webbläsare och se att det svarar `ok:true`.
