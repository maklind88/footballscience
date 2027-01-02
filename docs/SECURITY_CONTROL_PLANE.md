# Security Control Plane

Football Science treats live data as tenant-owned production data. UI state can make the product feel fast, but backend policy must decide what is allowed.

## Contracts

- Permission Matrix: `src/core/permission-matrix.cjs` defines the allowed roles for `read`, `write`, `delete`, `export`, `restore`, `admin`, and `observe` per module.
- API Guard: every public `api/*.js` route must call `guardApiRequest` from `api/_lib/platform-security.js` before doing route work that can read, write, export, restore, or administer data.
- Database Control Plane: `supabase/migrations/20260510030705_platform_security_control_plane.sql` creates `platform_permission_matrix` and `platform_security_events`.
- Release Gate: `npm run security:platform` verifies the matrix, API guard coverage, migration RLS, and tenant-isolation contract.

## Tenant Isolation

Time corrections use the Academy schedule permissions and revision checks. The approved Schedule publisher records elapsed intervals in a private organization and team record after a successful publication. It stores the day, estimated arrival and departure calculated from training times, and a publication timestamp. Calendar titles, locations and player details stay out of this record. Only staff who pass both Academy and Schedule checks receive these computed times. The server discards client copies of the projection on Squad writes.

Academy is a protected section of the existing Squad record. The API checks the verified staff membership of the record's owning team, the authenticated role and workspace access before exposing availability or accepting a revision-matched change. Restricted reads omit Academy history and dates. Older clients that omit the section preserve it on save.

Academy uses versioned role defaults and per-account overrides in the existing workspace hub. Coach and Scout are the only initial roles. Platform administrators manage the settings independently of their own access to Academy. A personal Hidden, View or Edit choice takes precedence over the role within the source permissions. The API checks new exceptions against the owning team's active staff directory. Other staff receive only their own exception. Legacy broad role lists and editable job titles grant no extra access.

Every tenant-owned table must include `organization_id`. Team-scoped records must also include `team_id` unless the table itself is a root tenant/team table. RLS policies must prove one organization cannot read another organization through direct authenticated database access.

Canonical tenant identity starts in `public.platform_organizations`, `public.platform_clubs`, `public.platform_teams`, `public.platform_user_profiles`, `public.platform_memberships`, and `public.platform_tenant_links`. Existing `squad_*`, `chat_*`, and app-state paths remain active until linked and migrated one module at a time.

The platform verifier fails when a new public table is added without tenant scope, RLS, revocation from `anon`/`authenticated`, and an explicit module contract.

## Backend Permission Rule

The browser can hide buttons, but it cannot be trusted to enforce security. Backend routes must check the central permission matrix, and database policies must keep rows scoped to the authenticated user's organization/team.

`/api/team-seasons` verifies active staff membership for the current Platform team before resolving that team's Squad catalogue. Schedule's write permission controls creation. The server validates inclusive dates and inserts new seasons as `planned`. Selecting a season on Home filters calendar and match views. The operational season used by Squad and Medical is managed independently.

Leaderboard is a stricter server-only data path. `/api/leaderboard` resolves fresh active `platform_memberships`, validates an optional active Platform team UUID against those rows, derives the effective role from memberships covering that exact team, and then applies the API permission guard. A missing selector is accepted only for one unambiguous active direct team membership. Every Leaderboard RPC repeats the active membership, role, organization, and team check inside its database transaction, closing the authorization race between API lookup and SQL execution. It never authorizes from editable profile/bootstrap metadata, display names, or an unvalidated client team selector. Player ids and the GET roster read model are rebuilt from the selected team's active server-side Squad roster; browser-cached Player Profiles cannot inject a player into zero-point rows or award selection. Ambiguous or missing Platform-to-Squad/player links fail closed.

Its public tables have RLS enabled but no direct browser policies. `public`, `anon`, and `authenticated` have no table or RPC privileges; only `service_role` receives the minimum table grants and execution rights for `security invoker` RPCs. Point and audit rows are append-only, corrections are compensating transactions, and all write batches are atomic and idempotent. Reversal replay also compares a normalized event/reason request hash, and historical months are denied writes at SQL execution. Event activity exposes only the staff member's server-owned display name plus immutable player name/id snapshots and award values; it does not expose staff email, auth metadata, or roster metadata.

### Presentation access

The versioned Home presentation record holds a separate policy for each date and meeting type. Default access lets active staff of the owning team view and edit. The server checks team scope, active staff membership, profile and player links on open, sync, seeding and writes. A role alone grants no access. Nonmembers get no presentation data or revision metadata, including for dates without a saved deck.

Only the configured platform owner with verified admin and active staff membership for the owning team can change a policy. The dedicated app-state action validates the current revision, team directory, and selected staff memberships before a conditional write. An empty restricted list grants access to the owner alone. Default access restores staff access for that meeting only.

Normal sync only returns restricted content to the verified owner and explicitly granted editors. Viewers, including legacy invitations without a permission field, open a read-only, in-memory snapshot through the authenticated single-meeting endpoint. Other staff receive only an access marker during sync. The server verifies each restricted write against the current policy, membership and version and retains the stored policy. Editing, seeding and undo cannot change access. Older clients cannot replace a policy that includes editors.

Access is rechecked on focus, visibility and at intervals while the meeting is open. Changing the membership stamp invalidates an invitation. The editor retains pending text in scoped drafts when the check fails. Access changes cannot recall earlier copies, screenshots, or backups. Media stored on another device stays local.

## Staff accounts presence

Only the active, server-configured platform owner with the trusted admin role can read the Staff directory activity details at `GET /api/presence?directory=1`. Authorization is refreshed for every read, including after a role change. Sign-in times for other Staff accounts in the user directory require the same owner. Chat only receives coarse status for staff with an active shared team and organization membership, with the response time for cache expiry.

The server updates one revision-checked record per authenticated Staff identity in the private `staff-presence:v2` namespace. It holds the latest activity and verified sign-in times, and up to eight expiring tab signals. Fresh foreground activity expires after two minutes. Old clients cannot assert a current view. New signals prune stale tab state. No navigation history, URLs, field values, targets, messages or player names are submitted. View labels come from a fixed vocabulary. The current module is hidden as soon as its signal expires. Staff can read the notice in Settings.

Staff accounts refreshes its private snapshot every 30 seconds while visible and discards it on exit, loss of authorization or loss of connectivity. Presence is an estimate of interaction, unsuitable as an attendance record. It is separate from the Staff save and sync paths.

## Abuse Protection

The API guard applies per-route, per-action rate limits and returns stable `X-RateLimit-*` headers. Login, chat, uploads, central app-state, backup, and restore endpoints have stricter limits than normal reads.

Vercel Firewall/WAF remains the outer layer for volumetric abuse and bot filtering; the in-app API guard is the application layer for identity-aware limits and permission logging.

Active edge controls:

- `Rate limit chat presence APIs`: Vercel Firewall custom rule on `^/api/(chat|presence|push-subscriptions)$`, fixed window `80` requests per `60s` per `ip`, deny on exceed.
- AI bot managed rule: enabled with `deny`.

Backend route budgets mirror the same intent but stay identity-aware:

- `/api/chat`: `read 60/min`, `write 60/min`.
- `/api/push-subscriptions`: `read 30/min`, `write 20/min`, `delete 12/min`.
- `/api/presence`: `read 30/min`, `write 20/min`, `admin 12/min`.
- `/api/leaderboard`: `read 90/min`, `write 30/min`.
- `/api/team-seasons` allows 60 reads and 12 writes per minute.

## Observability

API requests emit structured JSON logs with schema `footballscience-api-security-event-v1`. The logs include route, action, module, actor role, status, duration, and reason for failed requests.

Production incident rules should watch these signals:

- rising `401`, `403`, `429`, and `500` counts
- slow API duration
- failed central saves
- stale backup pointer or failed restore-readiness
- repeated permission denials from the same actor/IP

`Production Incident Alert` opens or updates a GitHub issue when QA on `main`, Supabase migrations, production deploy, production monitor, or rollback fails. This makes failed release and live-health signals visible without exposing secrets or backup content in the alert.

## Required Checks

Run before release:

```bash
npm run security:platform
npm run qa:contracts
npm run qa
```

The release rules intentionally fail if future edits remove the platform security gate from QA.
