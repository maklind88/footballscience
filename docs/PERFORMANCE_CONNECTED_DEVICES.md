# Connected Devices in FS Player

Performance Room owns the load and Wellness integration. The player app owns the private input preference. The shared player service binds the signed-in account to the active Squad profile and team. Medical and Coach view gain no new device access.

## Oura sleep

1. In FS Player, open Profile → Connected Devices and enable Oura Ring. Only this input preference is stored per profile on this browser. No credentials or ongoing sharing are requested.
2. Under Wellness, enter a single duration such as 742, 7:42 or 7h 42m. Alternatively, use a compatible sleep CSV. Check the displayed total for the night. The sleep ruler remains available for an estimate without device attribution.
3. Send the daily check-in. The four ratings still determine the Wellness score. Performance staff see the selected duration and player-declared source under Wellness & RPE, alongside the player’s subjective answers. Disabling the preference leaves past submissions intact.

The Sites client reads the CSV on the device. Supported input is a UTF-8 comma or semicolon delimited file up to 8 MiB with an ISO day or date column and total_sleep_duration in **seconds**. With a type column only long_sleep is eligible. The parser requires a single matching row on the check-in date. It rejects ambiguous input and performs no history import. Verify additional exporter layouts against a redacted fixture before adding mappings.

Only sleepMinutes and optional sleepSource accompany a complete Wellness report. The allowed source codes are oura_manual and oura_csv. Both are self-reported, with no provider verification. Absence means unspecified. Never infer a device from a profile preference. The same write-once transaction reserves ratings, duration and source. Replaying the original payload is safe. An old response cannot gain an attribution.

## Deployment and verification

Apply player_connected_sleep first. Existing clients use the same endpoint. Publish the shared backend and Performance Room, then the FS Player Site. A client rollback can leave the additive column in place. Do not delete historical reports.

Exercise the PostgreSQL contract in qa/player-wellness-sleep.native.test.mjs, the player and staff API contracts, and the Wellness & RPE browser flow. In the FS Player Site run npm test, npm run build and npm run validate. Check account switching, optional duration, wrong dates, duplicate days, unchanged RPE and rejection of client-supplied profiles.

## Separately shared sleep

FS Player has a separate phone flow for Oura via Apple Health or Health Connect. The website and installed PWA can display and revoke a grant. Reading sleep requires a native host from apps/player/mobile. No Oura developer credentials are used.

1. Enable Sleep export from the Oura app to the phone’s health store. Sync the ring.
2. In the native player app, sign in to the player’s own account. Open Profile → Connected Devices. Review and select the separate consent for sharing with Performance staff. Connect and approve read-only Sleep access. Manual Wellness entry remains independent.
3. The app checks on launch, resume, reconnect and at 15 minute intervals while visible. A closed app does not upload. Review today’s shared duration here. Stop sharing here or on the web. Revoking OS access alone prevents new reads but does not withdraw server sharing.
4. In Performance Room → Wellness & RPE, refresh responses. The separate sleep table shows the selected day or the selected player’s week when values exist. An open staff view must refresh to see changes. No device values enter ratings, medical clearance, availability, response counts or risk models.

The same signed-in player contract handles status, grant, sync and revoke. Authorization uses the verified account and current link. Version is an optimistic concurrency check, never a credential. One active grant is bound to its club, team, player, user and link time. Stop sharing hides this grant’s totals from future staff reads, including after re-enabling. Records remain stored for the club’s retention process. Player deletion cascades via the existing account. Resolve retention, notices and applicable platform health-data sharing requirements before real-device rollout. Never include health data in URLs, notifications, analytics or logs.

The phone returns only elapsed minutes of Oura asleep stages for one eligible episode ending on the check-in morning. It merges overlaps, ignores gaps and splits after 90 minutes awake. The local noon-to-noon window ends at the current instant or noon. Device and team date must agree. Two hours is a conservative data-selection heuristic, not a recommendation. Missing stages, ambiguous nights, unsupported sources or permission denial can leave the total missing. Treat the source as player-provided, never an attestation. Corrections upsert the current day only.

Apply player_phone_sleep before publishing the API, then the Player Site. A web rollback must keep a way for players to revoke active grants. The mobile build workflow compiles unsigned simulator and debug builds. For device tests use XcodeGen in ios with a HealthKit-capable Apple team, or Gradle 8.13 and SDK 36 in android on Android 14+. Both hosts restrict the bridge to the first-party HTTPS player origin. Verify permission denial, Oura stage export, date changes, duplicate readings, revocation from another browser and account switches with test accounts on each OS before distributing. No store publication or background permission is part of these builds.
