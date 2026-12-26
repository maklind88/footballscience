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

## Further automation

Oura Cloud requires registration and provider terms for data use. This version makes no calls to Oura. For a future phone-based input, evaluate the sleep data exported to Apple Health and Android Health Connect, platform permissions and rules for sharing with a club. These interfaces require native support beyond this web app. Preserve an explicit review before sharing and keep wearable data separate from player ratings. Never pass health data in URLs, push notifications or telemetry.
