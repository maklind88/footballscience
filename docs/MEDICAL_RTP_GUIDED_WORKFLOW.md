# Medical RTP Guided Workflow

Date: 2026-12-02
Owner: Medical Room
Scope: player-specific RTP program UI, exercise catalogue and progress review.

## Product Flow

The existing Medical injury plan remains the source of truth. Open a squad
player's active program, then use the four explicit actions:

1. Injury & plan: edit the existing case and restrictions.
2. Choose exercises: browse the catalogue with that player and injury selected.
3. Review progress: open the existing tracker and review fields.
4. Field board: open the existing player-specific drawing editor.

Generic Exercise Bank browsing does not implicitly select a player. Choosing an
exercise only prepares the existing form. Staff must enter a dose and explicitly
add it to the program. Catalogue dose/progression text is reference material, not
an automatically applied prescription. The original 72 catalogue exercises are
retained. No clinical content is claimed to have received a new full review.

Editing retains the exercise ID, creation time, other exercises and board marks.
Existing legacy exercise-reference lines are updated only when they exactly match
the edited structured exercise. Unrelated reference notes are preserved.

## Demonstrations

Ten exercises have manually mapped public demonstration links and video posters.
The registry is `src/modules/medical/medical-rtp-exercise-media.mjs`. Sources:

- https://sportsrehab.ucsf.edu/knee
- https://sportsrehab.ucsf.edu/footankle
- https://sportsrehab.ucsf.edu/hamstring
- https://www.ucalgary.ca/shred-injuries/all-sports/football/nordic-hamstring-curl

Some demonstrations show a named variation or base movement, not every loading
progression in the catalogue. The displayed source title makes that distinction.
An exercise without a verified mapping says "No demonstration linked" rather than
showing an unrelated illustration. Additional mappings require checking the
publisher's exercise link and movement, not a guessed video ID.

Video opens externally on YouTube. No video files are copied, no autoplay or
iframe is used, and CSP is unchanged. Posters use YouTube's public thumbnail
endpoint with no referrer; links use noopener/noreferrer. Player names, plan IDs
and clinical notes are never included in those URLs. External availability and
third-party licensing remain constraints; this is not a licensed media library.

## Preservation And Permissions

- Assignment and editing use the existing Medical edit permission.
- Only rendered eligible program targets are offered in the picker.
- No recommendation, squad sort, availability percentage or clearance calculation
  is changed by choosing or editing exercises.
- Saves retain the existing Medical plan update and canonical sync path.
- A populated exercise form requires confirmation before another exercise replaces it.
- Synchronous workspace refresh preserves inline exercise fields for the same
  principal scope and plan/editor. This is not durable storage and does not promise
  recovery after closing the browser or leaving the program.
- A changed account scope or unavailable authenticated scope prevents draft restoration.
- Successful local acceptance clears the submitted form; existing Medical sync
  feedback/recovery still owns server acknowledgement and pending writes.

## Verification

Automated fixtures are synthetic, local-only players. Never modify real player
recommendations or injury plans to verify this UI in production.

Relevant tests:

- `qa/medical-rtp-workflow-contract.api.spec.mjs`: target escaping, all 72 items,
  media provenance, read-only controls, edit preservation and scoped draft retention.
- Medical runtime, operations and plan-form contract suites.
- `qa/medical-clinical-design.smoke.spec.mjs`: desktop/mobile catalogue, exercise
  selection/add/edit/reload, drawings retained, explicit target, draft replacement,
  dialog focus, light/dark surfaces and overflow checks.

Release must remain blocked if required checks fail. Passing local synthetic
tests does not establish authenticated production write reliability.

## Candidate Status

Local verification on 2026-12-02:

- 361 Medical API/contract tests passed.
- 14 Medical clinical-design browser tests passed (320, 390, 820 and desktop widths).
- Three focused workflow tests passed again after the explicit focus-area and
  same-view draft-refresh checks were added.
- `quick:ui`, `architecture:budgets` and `git diff --check` passed.

The wider API run was stopped after unrelated failures. Targeted reproduction
confirmed two failures outside this change:

- `qa/central-sync-status-timestamps.api.spec.mjs:64`: profile refresh harness
  throws `ReferenceError: profileReverificationNeeded is not defined`.
- `qa/leaderboard-production-code-release.api.spec.mjs:71`: frozen package
  comparison rejects the existing `pdfjs-dist` dependency and `qa:theme` command.

The separately retried frozen Git-object manifest test passed. No baseline test,
package, shared sync code or release guard was altered to make these checks pass.
Publication is held; this document does not claim a production deployment.
