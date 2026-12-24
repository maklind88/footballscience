# Module Contracts

Every module should eventually be extracted behind a stable contract. This file defines the contract before extraction so refactors stay boring and safe.

The coded extraction standard lives in `src/core/module-standard.mjs`, with the operating guide in `docs/MODULE_STANDARD.md` and the guard test in `qa/module-standard.api.spec.mjs`.

## Contract Template

Each module owns:

- `id`: stable module id used by routes, permissions, and tests.
- `purpose`: what user workflow it supports.
- `data`: storage keys now and future database tables later.
- `permissions`: view and edit role expectations.
- `permissionMatrix`: backend-owned `read`, `write`, `delete`, `export`, `restore`, `admin`, and `observe` rules in `src/core/permission-matrix.cjs`.
- `events`: cross-module signals it emits or consumes.
- `qa`: smoke tests that must remain green.
- `migration`: how it moves from current app-state to future tables.
- `dataSafety`: central save contract: `key`, `scope`, `mergePolicy`, `requiredFields`, and server-owned `revision`.

## Data Safety Contract

Every protected module key must also exist in `src/core/data-safety-contracts.cjs`.

Non-negotiable rules:

- Modules save through the central pipeline at `/api/app-state`; browser storage is cache only.
- Modules expose protected API work only through routes registered in the Permission Matrix and guarded by `api/_lib/platform-security.js`.
- Every saved entry is stamped server-side with `updatedAt`, `updatedBy`, `revision`, and `organizationId`.
- Stale versioned writes are rejected unless the module has an explicit server merge policy.
- The server owns merge behavior. Current protected merges include Session Planner field timestamps, Squad player record timestamps, and append/preserve behavior for library-style data.
- Audit entries and snapshots are part of the contract, with sensitive values summarized/redacted rather than blindly storing clinical or secret text.
- A module is not considered safe until `qa/data-safety-contracts.api.spec.mjs` passes for its storage keys.
- A module is not considered secure until `npm run security:platform` proves API guard coverage, permission matrix coverage, tenant scope, RLS, and observability.

## Permission Matrix Contract

The central permission model lives in `src/core/permission-matrix.cjs` and is seeded into `public.platform_permission_matrix`.

Rules:

- UI can only mirror permissions; backend routes and RLS policies are the source of truth.
- Every public `api/*.js` route must be registered in `apiRouteSecurity` with module id, method-to-action mapping, rate limits, and enforcement mode.
- Every tenant-owned database row needs `organization_id`; team-scoped records need `team_id`.
- Security events use `platform_security_events` and structured API logs so incident monitoring can detect spikes in 401/403/429/500 and slow saves.

## Platform Shell

- `id`: `platform-shell`
- `purpose`: navigation, account menu, active workspace, data safety surface.
- `data`: `football-workspace-hub-v3`, `football-platform-structure-v1`
- `permissions`: visible to signed-in users; platform controls require Platform Admin, while Club Admin and Team Admin are scoped to their own club/team surfaces.
- `events`: workspace open, profile open, sign out, data safety status.
- `qa`: localhost boots through dev auth and keeps Supabase config off the local path.
- `migration`: keep shell state small and cache-friendly; move clubs, teams, and memberships from `football-platform-structure-v1` into database tables before multi-club production use.

## Platform Readiness

- `id`: `platform-readiness`
- `purpose`: admin-only health map for GitHub, Vercel, Supabase, staging, release, module ownership, data safety, design system, and observability readiness.
- `data`: no user content; generated from contracts, environment presence checks, package scripts, and release signals.
- `permissions`: Platform Admin only.
- `events`: readiness viewed, readiness refreshed.
- `qa`: `qa/platform-readiness.api.spec.mjs` and `npm run platform:readiness` must prove the readiness contract remains wired.
- `migration`: keep as a core contract/dashboard first; if history is needed later, write snapshots to `platform_release_checks` and `platform_observability_signals` with organization scope and no secret values.

### Platform Health Operating Model

The platform hardening order is now code-owned in `src/core/platform-readiness-contracts.mjs` and can be checked with `npm run platform:health`.

Current long-term priorities:

- Keep the performance ratchet green while extracting `app.js`, `styles.css`, and `index.html` into smaller module-owned surfaces.
- Use Platform Health as the source for a future admin dashboard covering release, staging, backup, API, egress, module, QA, and performance health.
- Move high-risk modules to database-primary storage through staged, audited, tenant-scoped migrations.
- Treat Scouting as a high-priority speed and pagination surface because it is data-heavy and click-sensitive.
- Harden staging into a real mirror before risky Live releases.
- Feed incident signals for deploys, egress, API errors, auth/permission spikes, saves, backups, and restore readiness into the health surface.

Database-primary migration priority: Schedule, Squad, Scouting, Medical Team, Exercise Library, Sessions, Periodization, Gameplan, Transfer Room, and Game Simulator. Chat is tracked as an already database-backed module and should remain under its dedicated ownership path.

## Platform Appearance

- `id`: `platform-appearance`
- `purpose`: Platform Admin-owned visual governance for safe Home layout, density, tone, and section labels so same-type UI changes apply consistently without one-off edits.
- `data`: `football-platform-appearance-v1`
- `permissions`: Platform Admin only for read/write/delete/export/restore/admin/observe; UI can expose controls only after backend permission checks allow the actor.
- `events`: appearance published, appearance reset to defaults, Home layout rerendered.
- `qa`: `qa/platform-appearance-governance.api.spec.mjs` and `qa/home-dashboard-renderer.api.spec.mjs` must prove same-type rules are sanitized, centrally saved, and applied by the Home renderer.
- `migration`: keep as a central app-state contract first. If appearance history or multi-surface theming grows, move revisions into `platform_appearance_versions` with organization scope and audit snapshots.
- `dataSafety`: saved through `/api/app-state` only; localStorage is cache. Server sanitizes text and enum values, stamps revision metadata, blocks non-admin writes, and records audit summaries.

## Platform Identity

- `id`: `platform-identity`
- `purpose`: canonical multi-tenant identity spine for organizations, clubs, teams, users, memberships, tenant links, and module migration checkpoints.
- `data`: no browser storage key; database tables are `platform_organizations`, `platform_clubs`, `platform_teams`, `platform_user_profiles`, `platform_memberships`, `platform_tenant_links`, `platform_module_migration_checkpoints`, and `platform_membership_events`.
- `api`: `/api/platform-identity` returns the signed-in actor's server-owned platform profile, memberships, manageable scopes, and app-state fallback checkpoints. `/api/platform-tenant-bootstrap` is admin-only and idempotently creates/reuses canonical organization, club, team, profile, membership, and tenant-link rows without changing UI/app-state paths. `npm run platform:identity:backfill` is the dry-run-first operational runner for seeding existing Auth users through the same bootstrap pipeline.
- `permissions`: signed-in users can read their own active tenant scope; Platform Admin manages global structure, Club Admin manages their club scope, Team Admin manages their team scope. Writes must go through guarded server APIs/service-role paths.
- `permissionMatrix`: `platform-identity` must remain present in `src/core/permission-matrix.cjs` and `public.platform_permission_matrix`.
- `events`: tenant created, membership changed, scope changed.
- `qa`: `qa/platform-identity-schema.api.spec.mjs` locks RLS, app-metadata authorization, server-write-first access, soft-delete, membership events, and migration checkpoints. `qa/platform-identity-api.api.spec.mjs` locks the read-only Actor Scope API and prevents user metadata from becoming an authorization source. `qa/platform-tenant-bootstrap.api.spec.mjs` locks the admin-only bootstrap path, dry-run behavior, write ordering, and tenant-link conflict protection. `qa/platform-identity-backfill.api.spec.mjs` locks dry-run by default, explicit apply confirmation, and role derivation from server-owned `app_metadata`.
- `migration`: current `football-platform-structure-v1`, chat tenant tables, and squad tenant tables remain active until each module is linked through `platform_tenant_links` and proven through shadow/dual-read checks.
- `dataSafety`: the identity foundation is database-owned and does not add a browser storage key. App-state modules continue using their Data Safety Contracts until database-primary migration is explicit.

## Home

- `id`: `home`
- `purpose`: staff workspace for personal tasks, delegated work, alerts, tutorial/news, and daily operational entry points.
- `data`: `football-dashboard-tasks-v1`, `football-dashboard-notification-seen-v1`, `football-dashboard-tutorial-prefs-v1`, `football-dashboard-news-seen-v1`, `football-dashboard-presentation-mode-v1`
- `permissions`: signed-in staff can manage their own tasks and participate in chat; admin can clear/delete broader records where allowed.
- `events`: task created, task completed, profile opened.
- `qa`: dashboard data remains protected by app-state and backups.
- `migration`: tasks should move before deeper planning modules. Home Tasks now has an inert read-only adapter boundary in `src/modules/home/tasks-adapter.mjs`; it must stay read-only until migration is explicit.

## Team Chat

- `id`: `chat`
- `purpose`: staff room and direct colleague messaging.
- `data`: database-primary records in `chat_threads`, `chat_thread_participants`, `chat_messages`, `chat_message_mentions`, `chat_reactions`, `chat_read_receipts`, `chat_attachments`, `chat_audit_events`, and `chat_retention_policies`; `football-dashboard-chat-v1` is compatibility/cache state only.
- `permissions`: signed-in staff can send/read; guest access is excluded; manager/admin destructive and participant actions stay explicit.
- `events`: message sent, message read, reaction changed, direct thread opened.
- `qa`: `npm run qa:chat` covers API contracts, database adapter/schema, widget behavior, legacy compatibility, and focused browser flows.
- `migration`: `/api/chat` is database-first by default, with `CHAT_STORAGE_MODE=legacy` as the explicit rollback/compatibility override. The inert Chat adapter must keep matching the legacy widget payload while the compatibility bridge exists, but new chat work must not reintroduce generic app-state as a canonical source.

## Exercise Library

- `id`: `exercise-library`
- `purpose`: reusable exercise catalog shared with the Session Planner.
- `data`: `football-session-exercise-library-v1`, `football-session-exercise-library-backup-v1`, `football-session-exercise-library-folders-v1`, `football-session-exercise-library-folders-backup-v1`
- `permissions`: platform/club/team admin and coach edit; planning roles view.
- `events`: exercise saved, exercise archived, exercise restored, folder created, exercise assigned to folder.
- `qa`: existing library entries must stay protected and restorable; folder changes must never delete exercise records; `qa/exercise-library-module-contract.api.spec.mjs` locks state normalization, archive/folder safety, action behavior, renderer output, and app delegation.
- `migration`: state normalization, archive/folder normalization, version snapshots, storage constants, overlay rendering, and save/edit/archive/restore/folder actions now live in `src/modules/exercise-library`; migrate before Session Planner blocks where possible; use soft archive, folder membership tables, and versioning instead of hard deletes.

## Schedule

- `id`: `schedule`
- `purpose`: season calendar and event source for planned training/matches/off days.
- `data`: `football-schedule-v1`
- `permissions`: platform/club/team admin and coach edit; broader staff view according to workspace access.
- `events`: date selected, event created, event updated, event removed.
- `qa`: schedule edits persist after refresh; `qa/schedule-module-contract.api.spec.mjs` locks the extracted state/actions/renderer boundary.
- `migration`: current app-state remains active while the database foundation is staged in `schedule_events`, `schedule_event_versions`, `schedule_state_sync_events`, and `schedule_audit_events`. Schedule now owns state, actions, controller wiring, and rendering in `src/modules/schedule`, while `app.js` remains the integration shell for storage and cross-module Session/Periodization callbacks. Writes stay server-owned, row-version checked, RLS protected, and blocked from direct authenticated client writes until migration is explicit.

## Leaderboard

- `id`: `leaderboard`
- `purpose`: one team-scoped points competition per calendar month, with dated training awards, SQL-derived standings, tie ranks using `rank()` semantics, point distribution, and auditable corrections.
- `data`: database-primary records in `leaderboard_competitions`, `leaderboard_participants`, `leaderboard_scoring_events`, `leaderboard_point_transactions`, and `leaderboard_audit_events`. Totals and rank are derived from the append-only point ledger; there is no mutable total column and no browser storage source of truth.
- `api`: `GET /api/leaderboard?month=YYYY-MM&teamId=<platform-team-uuid>` reads a server-derived monthly snapshot. Its `roster: [{playerId, displayName, number, position, availabilityStatus, availabilityByDate}]` is rebuilt from the exact team's active `squad_roster_memberships` and `squad_players`; while Squad's migration checkpoint keeps app-state fallback enabled, an exact-tenant, revision/hash-idempotent server projection refreshes those canonical rows from `football-player-profiles-v1`. Zero-point rows and award selection never use browser-cached Player Profiles identity. `availabilityByDate` consumes Medical's coach-safe contract and contains only status, participation percentage, eligibility, and provenance—never diagnosis, body area, comments, notes, clearance detail, or injury-plan content. Award and reversal POST bodies carry the same optional `teamId`. Each event includes its safe staff display name and immutable participant snapshots in `awards: [{playerId, playerName, points, placement}]`, so Activity and player history use the same ledger truth. Award batches are atomic and idempotent; unavailable players are rejected for the award date; reversal idempotency binds the key to the normalized event/reason hash, writes compensating negative transactions, and never edits or deletes an existing point transaction. Completed months are read-only in UI, API actions, and SQL.
- `identity`: platform organization/team scope comes only from fresh active `platform_memberships`; an explicit `teamId` selects the active workspace team but grants no authority and is freshly checked against direct, club, or organization membership. Omission falls back only when exactly one active direct team membership is unambiguous. Every read and write RPC rechecks the actor, tenant, team, and allowed membership role at execution time. Bootstrap/user metadata and display names cannot elevate or select that role. A legacy Squad player id is accepted only when the server uniquely maps it to an active `squad_players.metadata.legacyId` and active team roster membership. Missing or ambiguous team/player links fail closed.
- `permissions`: active staff team members can read according to the permission matrix; Guest is excluded. Platform Admin, Club Admin, Team Admin, and Coach can award or reverse points. There is no public hard-delete operation.
- `permissionMatrix`: `leaderboard` and `/api/leaderboard` must remain registered in `src/core/permission-matrix.cjs` and seeded into `public.platform_permission_matrix`.
- `surface`: Leaderboard has no standalone workspace/navigation entry. Home mounts the current-month summary and the module-owned full-screen dialog through `mountLeaderboardHome`; Session Planner can request the same surface only through `openLeaderboardAward({ occurredOn, title }, opener)`. Scope changes force-dispose the previous runtime and abort stale reads, while ordinary Home navigation cannot tear down a pending reversal.
- `rankingVisibility`: displayed standings, podiums, search, and presentation snapshots include only players in the snapshot's current active server roster. Removed, archived, and non-squad players are excluded before recalculating competition ranks (`1, 1, 3` for ties), including when viewing an older month. Training unavailability alone does not remove a squad member. The original monthly ledger, award events, and Activity history remain unchanged; this is a read-only display filter, not deletion or point reversal.
- `qa`: schema contracts must prove composite tenant foreign keys, RLS, revoked client grants, service-role-only RPC execution, append-only transaction/audit guards, SQL `rank()`, and idempotency. API contracts must prove server-owned actor scope, cross-team denial, fail-closed Squad mapping, request validation, and stable response shape.
- `dataSafety`: this is a dedicated database-first module. It must not be added to generic `/api/app-state` persistence or workspace-access normalization; Home visibility comes from the immutable platform module contract and owns no Leaderboard data. The temporary Squad projection is one-way and server-owned: it never writes to Player Profiles or Medical state, is locked to the verified legacy tenant, soft-deactivates only projection-owned memberships, records an import batch and audit event, and stops being needed when Squad becomes database-primary.

## Gameplan

- `id`: `gameplan`
- `purpose`: compact, read-first match command room for staff alignment, starting XI/bench selection, week-focus principles synced from Periodization/Session Planner, player-assigned mini-game focus, role-specific staff views, top decision triggers, evidence chips linked to Analysis Room/Scouting/match media sources, matchday observations, checklist readiness, post-match learning, and a separate Player Brief for selected squad players.
- `data`: `football-gameplan-v1`
- `api`: `/api/gameplan-player-brief` signs expiring Player Brief links for staff and serves public, token-gated player payloads without staff/opponent-plan fields.
- `permissions`: platform/club/team admin, coach, scout, and analyst edit; performance and medical can read staff-safe preparation context.
- `events`: gameplan updated, player brief published.
- `qa`: protected by central state, Data Safety Contracts, permission matrix, Supabase permission seed, signed-link API contracts, and browser proof that Player Brief publishing does not leak staff responsibility text. `qa/gameplan-player-brief-api.api.spec.mjs` verifies token signing, expiry, sanitization, audience gates, individual Player Brief payloads, player-scoped mini-game focus, receipt mutation, linked evidence-source fields, lineup/bench normalization, week-focus principles, and elite workflow state normalization. `qa/gameplan-player-brief.smoke.spec.mjs` verifies the read-first Plan mode, Edit toggle, lineup/bench editing, Periodization/Session Planner week-focus sync, assigned mini-game focus in the player portal, linked evidence source panel, Staff role lens, selected-player portal access, blocked non-audience access, and read receipts.
- `migration`: move later into `gameplan_match_plans`, `gameplan_staff_roles`, `gameplan_player_briefs`, `gameplan_scenarios`, `gameplan_evidence`, and `gameplan_observations` with team scope, revision checks, soft archive, and explicit audience membership.

## FS Player

- `id`: `video-analysis`
- `purpose`: FS Player tab inside Analysis Room for local video coding, own-team match analysis, timestamped clip metadata, principle-based code buttons, descriptors, matrix search, timeline lanes, player connections, notes, saved searches, and coach review sections.
- `data`: database-primary metadata in `video_matches`, `video_videos`, `video_sources`, `video_clip_instances`, `video_clip_players`, `video_clip_tags`, `video_clip_notes`, `video_coding_schemas`, `video_playlists`, `video_playlist_items`, `video_coding_templates`, `video_coding_buttons`, `video_coding_button_links`, `video_clip_labels`, `video_clip_descriptors`, `video_timeline_lanes`, `video_saved_clip_searches`, `video_playlist_sections`, `video_review_sessions`, `video_clip_revisions`, `video_object_tracks`, `video_track_corrections`, `video_dynamic_graphics`, `video_pitch_calibrations`, `video_pitch_calibration_frames`, `video_media_angles`, and `video_export_manifests`; dense tracking samples, locked ground truth, raw provider runs, and pending metadata-only correction audits use bounded, exact-scope IndexedDB workspaces. Benchmark evaluation is bounded and local, while its checksum-bound evidence set leaves memory only through explicit device download. Raw media, rendered media, device paths, and artifact URLs remain local, with no protected browser storage key and no implicit cloud video uploads.
- `api`: `/api/video-analysis` is the only frontend data path. UI components must not call Supabase directly.
- `permissions`: platform/club/team admin, coach, and analyst can code clips; scouting/performance can read where workspace access allows; admin-only module administration remains explicit.
- `events`: local source linked, camera angle linked, angle synchronization changed, code button selected, clip saved, search saved, review section updated, local export completed.
- `qa`: schema, API payload safety, module boundary, workstation UX, permission matrix, tracking review/correction, atomic sample-preserving split and identity-swap undo, idempotent client-track creation, secure local provider and benchmark jobs, atomic hash-bound benchmark-candidate installation with explicit licence acceptance and native sandbox preflight, immutable five-case candidate screening with independent raw-evidence reproduction, strict SoccerNet/MOT ground-truth import with rights provenance and temporal scene coverage, unique non-overlapping evidence duration, exact suite/report checksums, pinned TrackEval identity and internal/reference cross-validation, pitch calibration, metre confidence gates, multi-angle clock conversion, bounded local compositing, rendered-pixel proof, and Analysis Room loader contracts must prove metadata-only central storage, millisecond precision, no component database access, keyboard-ready coding, no fabricated movement continuity, and no local video path or artifact URL leakage.
- `migration`: Analysis Room now loads `src/modules/video-analysis/index.js`; Scouting remains isolated in its own workspace. Desktop bridge code stays under `desktop/local-video-app/` and must never expose video paths or raw video bytes to Supabase.

## IDP

- `id`: `idp`
- `purpose`: daily player development system for current focus, curated evidence, clip-bank review, lightweight reviews, next actions, staff ownership, and development timeline.
- `data`: database-primary records in `idp_profiles`, `idp_development_areas`, `idp_focuses`, `idp_development_interventions`, `idp_clip_bank_items`, `idp_evidence`, `idp_reviews`, `idp_next_actions`, `idp_milestones`, `idp_staff_ownership`, and `idp_audit_events`; no protected browser storage key.
- `api`: `/api/idp` is the frontend data path. UI components must not call Supabase directly.
- `permissions`: platform/club/team admin, coach, analyst, scout, performance, and medical can read according to workspace access; platform/club/team admin, coach, and analyst can write; destructive actions remain admin/coach scoped and soft-delete only.
- `events`: focus updated, individual intervention created/updated/archived, clip bank reviewed, evidence added, review completed, next action updated, milestone created.
- `qa`: schema, API payload safety, module boundary, permission matrix, no direct component database access, clip-bank idempotency, and MVP renderer contracts must stay green before release.
- `migration`: IDP references Squad player identity and Video Analysis clips. Existing lightweight Squad IDP fields remain compatibility context until database reads and rollback are proven.

## Periodization

- `id`: `periodization`
- `purpose`: shared macrocycle, microcycle, and training day planning board.
- `data`: `football-periodization-v2`
- `permissions`: platform/club/team admin, coach, and performance edit; other planning roles view as configured.
- `events`: day updated, selected date changed, periodization opened from sessions.
- `qa`: periodization day notes persist after refresh; `qa/periodization-module-contract.api.spec.mjs` locks the extracted state, renderer, controller bindings, Session Planner bridge, and merge boundary.
- `migration`: current app-state remains active while state normalization, stale-tab merge helpers, rendering, workspace controller bindings, and the Session Planner overlay bridge live in `src/modules/periodization`. Move to `periodization_days` after schedule and session foundations are stable; `app.js` remains the integration shell.

## Sessions

- `id`: `session-planner`
- `purpose`: build, edit, print, and review training sessions for one date at a time.
- `data`: `football-session-planner-v3`, `football-session-exercise-library-v1`, `football-session-exercise-library-backup-v1`, `football-session-exercise-library-folders-v1`, `football-session-exercise-library-folders-backup-v1`
- `permissions`: platform/club/team admin and coach edit; analyst/performance/medical view where configured.
- `events`: block updated, exercise saved, exercise archived, tactical image changed, medical availability read.
- `qa`: session planner block edits persist after refresh; `qa/session-planner-module-contract.api.spec.mjs` locks the autosave boundary, block/form renderer selectors, tactical visual renderer markup, Player Board renderer markup, and print renderer markup so autosave status only belongs to active Session Planner writes and UI extraction keeps the same controls.
- `migration`: autosave policy, block/form rendering, tactical visual rendering, Player Board rendering, and print rendering now live in `src/modules/session-planner`; tactical board event handling, print runtime, and save flows remain in `app.js` for later passes. Migrate exercise library before session blocks if possible; preserve library entries with soft archive, never destructive seed overwrite.

## Performance Room

- `id`: `performance-room`
- `purpose`: staff overview of the selected day and calendar week, with physical load baselines and individual plans.
- `navigation`: Today, Team week, Players, Monitoring and Data share the selected calendar date. Coach view is a read-only briefing within existing permissions. It does not request private check-ins. Data flags missing or suspect values. Unconfirmed HSR and sprint remain visible as source values in GPS History only.
- `data`: Schedule supplies activities. Periodization supplies match-day context, saved load focus, and report links. Session Planner supplies date-level blocks and exercise references. Squad supplies the roster. Medical supplies the dated participation recommendation for linked Squad IDs.
- `permissions`: the Courage launch path requires an active membership in the exact mapped platform team before it reads the legacy Squad and Schedule snapshots. Coaches and Medical can read. Performance staff and platform, club, or team admins can save within their membership scope. The server and database enforce the roles independently of the workspace controls.
- `refresh`: follows the platform's existing central state reload. Clears the rendered workspace on exit and waits for central readiness when the authenticated scope changes.
- `coverage`: published GPS summaries support comparison and GPS History. Physical tests and official match minutes await connected sources. A stored GPS report link opens the report directly.
- `qa`: `qa/performance-room.smoke.spec.mjs` covers the platform entry point, two-match week, session and player details, source navigation, and background source refresh.
- `load planning`: Squad's Performance tab and Performance Room open the same individual plan. Performance owns `/api/performance-load-plan` and the append-only `performance_load_records` store. Plans use stable Squad player and Schedule activity IDs. Individual views resolve saved player values first, followed by the same eligible 28-day GPS baseline as Squad, then saved position and team values. History is requested only on selection and never written to the plan. The team week shows per-player averages and coverage. Weekly averages use each player’s subtotal. The training goal is stored as metres per player, keyed by Monday, independent of roster changes. The API requires goalBasis=per-player and basis=per-player on weekly goal writes. Older readers skip those goals. Staff can bulk fill and edit the roster by activity or edit a full seven-day grid by player. The grid previews player totals while typing and shares pending activity inputs. Both views save only changed targets atomically to the same records as the individual editor. Training and match estimates are shown separately. Zero is a planned value and blank is an unset target. All saves require the revision originally read.
- `session review`: Team week opens a selected Schedule activity, links to the prior match and next training, and reads dated Medical recommendations for the confirmed roster. Team proposals fill empty values. Group edits apply to explicitly selected rows. Draft labels show how values were entered before they are saved as individual player targets. The session and weekly comparison averages pair the same players and activities for each measure.
- `weekly GPS comparison`: the load-plan GET may return `gpsActuals` with `status`, `sample` and `rows`. A weekly reader supplies one published summary per Squad player ID and Schedule activity ID. Each row has `playerId`, `activityId`, `metrics` in canonical metres, and `comparable` metric keys where the measurement and plan use the same definition. Optional `sessionDurationMinutes` is the reviewed GPS device session duration. Official playing minutes require their own source. The API scopes rows to the authenticated team, roster and week, withholds ambiguous duplicates, and leaves planning available if GPS reads fail. Measured zero is valid. Squad GPS averages show player and activity coverage separately from the plan. Individual GPS totals show their own coverage. HSR and sprint are summed only for matching definitions.
- `season GPS monitoring`: `GET /api/performance-load-plan?view=gps-range&from=YYYY-MM-DD&through=YYYY-MM-DD` returns aggregate coverage and per-player averages for a maximum of 366 inclusive days. It uses the current published import and the same verified Squad and Schedule projection as Team week. The browser requests one range when Season Monitoring opens. Each metric averages the measured players' period totals and peak speed averages their individual maxima. Unlinked archive rows remain in GPS History.
- `player check-ins`: Performance staff and scoped admins review weekly Wellness and session RPE through `/api/performance-load-plan?view=checkins`. Squad supplies player IDs and Schedule supplies activity IDs. Wellness is a private versioned import with source hashes and IDs. Use `scripts/prepare-performance-wellness.py` with a reviewed private Squad snapshot and keep the workbook and generated data outside Git and the web root. Import publication is transactional and validates the exact Courage tenant and current Squad revision.
- `Player Profile`: the Courage pilot opens at `/player`. In Performance Room > Check-ins, a team admin links a verified Football Science Guest account to an active Squad player. Admin/Auth provisions the account. A linked or previously linked player account is limited to self-service Profile and the player endpoint. Revocation removes access to player data immediately on the next read or submission, and preserves previous answers.
- `Player account requests`: the Sites app submits a name and email to `POST /api/player-app?operation=account-registration`. The service-only request store resolves the active Courage tenant and deduplicates pending emails. Admin/Auth creates a portal-only identity and sends its owner an email-verification and password-setup link. My Profile shows requests to the club's active Club Admins and the organization's active Platform Admins. They choose an existing Squad profile and link and approve the request in one transaction through the Performance account binding. The existing Guest linking flow continues to serve independently provisioned accounts, and older requests may be completed by submitting the updated form.
- `player account email`: live registration uses Supabase Auth email delivery with the exact callback `https://player.footballscience.xyz/?setup=1`. Verify SMTP delivery and that callback before publishing the Sites flow. Preview registration does not send setup links to the live portal.
- `Sites player API`: `/api/player-app` dispatches the player session, check-ins, account and photo operations through Football Science. Its JSON responses carry `X-Football-Science-Player-Api: 1`. Football Science retains Supabase credentials and verifies the player binding.
- `My Development`: IDP coaching staff explicitly publish or withdraw one player-facing focus, next step and optional feedback from the player's Development view. The revision-checked publication stores only those fields. The player endpoint derives the club, team and player IDs from the verified binding and returns only the published copy. Staff drafts and source notes are not included.
- `My Performance`: the player sees their own published GPS and imported Wellness by week. GPS requires a unique reviewed player/activity match. Performance staff open RPE for selected linked participants after a saved session. New responses are whole numbers from 1 to 10, one per activity. Identical retries are idempotent. Earlier responses of 0 remain readable. The SQL tables and RPCs are server-only.
- `player profile release dependency`: apply the check-ins, GPS and Courage player profile migrations, review database backup coverage for IDP publications, then verify two linked players, a revoked account, and Coach publishing before launching.
- `release dependency`: apply the player check-ins migration and verify the official backup and recovery path before importing private Wellness or linking production accounts. Use separate test player accounts to verify own-data access and denied access to another profile.
- `release dependency`: apply the Performance load-record and team-week migrations and verify the exact Courage membership mapping and the existing central Squad and Schedule snapshots before enabling real use. Confirm database backup and recovery coverage for the new table. The separate local prototype remains an in-memory example.

## Medical Team

- `id`: `medical-team`
- `purpose`: player availability, participation guidance, injury plans, and coach-safe summaries.
- `data`: `football-medical-team-v1`, `football-player-profiles-v1`
- `permissions`: medical/performance/platform/club/team admin edit medical details; coaches see coach-safe fields.
- `events`: availability updated, player selected, coach-safe note changed, session planner reads selected-date availability.
- `qa`: medical recommendation edits persist after refresh.
- `migration`: current app-state remains active while the database foundation is staged in `medical_*` tables. Clinical writes are server-owned; direct authenticated reads are limited to coach-safe availability columns/views, with private governance, consent, cases, internal notes, sign-offs, load gates, review tasks, and audit events protected by RLS for medical/performance/admin service workflows.

## Squad

- `id`: `player-profiles`
- `purpose`: roster identity, team/season squad context, player profile data, and profile-linked planning context.
- `data`: `football-player-profiles-v1`
- `permissions`: platform/club/team admin, coach, and scout edit; medical/performance access to relevant fields.
- `events`: player updated, profile image changed, roster imported.
- `qa`: protected by central state and backup contracts.
- `migration`: move through the read-only Squad adapter first, then dual-read / dual-write into `squad_organizations`, `squad_clubs`, `squad_teams`, `squad_seasons`, `squad_players`, `squad_roster_memberships`, and supporting `squad_*` history/import/media tables. Preserve `football-player-profiles-v1` until database reads, backups, and rollback drills are verified. Leaderboard may consume the temporary exact-tenant `sync_squad_roster_projection` contract, but does not own Player Profiles writes; the projection is revision/hash-idempotent, audited, and limited to ordinary active roster players.

## Scouting

- `id`: `scouting`
- `purpose`: Shadow XI planning, player database scouting, favorites/lists, reports, and opposition scouting.
- `data`: decision/workflow state remains protected in `football-scouting-v1`; player data is versioned in `scouting_source_artifacts`, `scouting_dataset_versions`, `scouting_import_stage_metrics`, `scouting_import_stage_records`, `scouting_import_validations`, `scouting_player_identity_links`, `scouting_players`, `scouting_player_seasons`, and `scouting_metrics`.
- `api`: `/api/scouting` owns capability detection, paginated reads, immutable source registration, staged dataset writes, validation, atomic publication, version history, and rollback. Scouting UI code must not write import tables or Storage directly except through a short-lived signed upload created by this API.
- `permissions`: platform/club/team admin, coach, scout, and analyst view/edit the scouting workflow; only Platform Admin can upload, validate, publish, or restore player database versions. Backend authorization and RLS remain authoritative.
- `import`: Excel parsing runs in `scouting-import-parser-worker.js`. A source file is checksum-verified and stored privately before normalized rows enter a staged version. Publication is explicit, fail-closed, and atomic; a failed or blocked import cannot replace the active dataset. `scouting-import-data.js` remains a lazy legacy read fallback during migration, while Squad/IDP continue using the compact generated `scouting-import-nwsl-profile-data.js` projection until their server read adapters are proven.
- `identity`: imported rows require stable source player and source record keys. `scouting_player_identity_links` and FSDB crosswalks preserve identity across seasons and provider aliases; row numbers and display order are never canonical identity.
- `events`: scouting favorite toggled, scouting list updated, Shadow XI slot assigned, scouting report created.
- `qa`: protected by central state, permission matrix, migration contracts, dataset versioning contracts, parser/cancellation contracts, targeted browser interaction audits, performance budgets, and production postdeploy verification before activation.
- `migration`: enable the versioned server path behind capability detection, publish one validated dataset, prove server-first reads with the generated file as fallback, then migrate Squad/IDP projections. Retire `scouting-import-data.js` only after dual-read comparison and rollback drills are green. Favorites, lists, reports, and Shadow XI are separate workflow sources of truth and must never be overwritten by statistical player imports.

## Football Science DB

- `id`: `football-science-db`
- `purpose`: global player identity, source links, rosters, teams, competitions, and season stat foundations for both women's and men's football.
- `data`: server-first Supabase tables with `fsdb_*` prefix; no browser storage key.
- `permissions`: staff roles can read through the guarded API; import/write is limited to platform/club/team admin, scout, and analyst roles; destructive actions are admin-only and schema-protected against hard deletes.
- `source direction`: start with open identity/crosswalk data such as Reep, then connect licensed/API/provider and user-owned imports for current rosters and performance data.
- `api`: `/api/football-science-db` owns status, paginated player search, player profile hydration, and chunked server imports.
- `qa`: `qa/football-science-db-schema.api.spec.mjs` and `qa/football-science-db-api.api.spec.mjs` protect RLS, grants, scale indexes, max page size, cursor pagination, and importer normalization.
- `migration`: Scouting should consume this server-first database instead of shipping huge player blobs to the browser. Keep the existing Scouting app-state/import paths active until the FSDB read path is proven live.

## Game Simulator

- `id`: `game-simulator`
- `purpose`: tactical sequence creation, sequence library, and replay.
- `data`: `football-simulator-sequence-v1`, `football-simulator-sequence-library-v2`
- `permissions`: platform/club/team admin, coach, scout, and analyst edit; performance view as configured.
- `events`: sequence saved, sequence loaded, library item archived/restored.
- `qa`: protected by central state and backup contracts.
- `migration`: move large sequence payloads last, after export/import and restore drills are proven.
