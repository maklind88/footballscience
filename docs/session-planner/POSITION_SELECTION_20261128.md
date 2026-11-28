# Player Board position-aware selection

Owner: this Sessions / Player Board task. Scouting owns My Team and is consumed read-only; no Scouting writes, API changes, medical rules or save-contract changes.

## Change

Auto Select previously filled broad DEF/MID/FWD slots even when candidates did not play the specific position. It selected team one before considering all other teams and the legacy Best XI shortcut used generic priority. The side-mismatch penalty also had the wrong sign.

- Formation slots now carry specific positions. Minimum-cost matching protects specialists, respects recorded secondary positions and never places a goalkeeper in an outfield slot.
- The shared Scouting My Team slot definitions and pitch-position service provide Best XI's formation/layout. Ordered squad-player IDs in `myTeam.slots` are the priority per position. Sessions uses the linked profile ID when available; unavailable players are absent from the existing medical-filtered candidate list.
- Best XI chooses the first team before alternatives, using each position's saved depth order before generic ratings. Further teams use remaining players. Extra players are reserves rather than additional starters in team one.
- Balanced matches teams together and balances team size before strength, using only compatible moves and swaps. Keep relations uses compatible swaps with the existing relationship signal. Rotation prefers lower-priority eligible alternatives within positions.
- Missing positions and reserve counts appear in the result message. Best XI stops without changing the board if My Team is not configured.
- My Team is read from the existing Scouting cache at action time with the existing Scouting view check, without normalizing, writing, seeding or requiring the Scouting workspace to be open. Existing central cache/sync remains responsible for freshness and scope.
- Auto Select keeps staff tokens in place. Place and Prioritize retain the manual placement behavior. The existing save and Undo paths handle the generated lineup.

## Verification

41 focused contract tests and one end-to-end Chromium test passed. Coverage includes depth order over ratings, unavailable starters, keeper shortage, specialist/secondary-role allocation, missing roles, balanced teams, relations, rotation, missing My Team and source immutability. Browser coverage verifies real runtime wiring, saved positions/colors and Undo without opening Scouting.

`npm run check`, `git diff --check` and architecture budgets passed. Existing architecture-size warnings remain. The new matching module is below the 500-line target.

## Limits and release

Explicit player roles and saved My Team order remain the evidence; unknown positions are not inferred from a player's name. Relation and rotation quality still depends on the existing relationship/priority data. A missing suitable player leaves a gap instead of forcing an unrelated position.

Local candidate only. Production release has not been authorized for this task. Run the appropriate guarded release and production verification after the user's command; the change includes the runtime shell and saved-board selection behavior, beyond the Fast UI-only path.
