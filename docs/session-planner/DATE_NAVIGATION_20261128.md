# Session date navigation — 2026-11-28

The Live date renderer was identical to the inspected baseline and generated only
21 dates (selected day ±10). The arrows scrolled those existing buttons, so browsing
stopped at either end unless the user selected a different date.

The UI now extends the date window near either edge, for arrow navigation and direct
scrolling. Arrows move seven days using measured pill spacing. Offscreen dates are
trimmed to keep at most 77 rendered buttons. Prepending/trimming preserves the scroll
position captured before DOM changes, including browser scroll snapping. Consecutive
arrow clicks accumulate their intended destination during smooth scrolling.

The browsed window is DOM-only state. It neither changes the selected session nor
writes data. The date controls retain their selected-date identity even when that
button has been trimmed, so an ordinary workspace redraw preserves browsing. Explicit
date selection and Today reset and center the date window. Existing session/event
indicators continue to use the renderer's existing read-only sources.

Scope: Session Planner date-navigation helper, workspace renderer/controller, tests.
No central sync, auth, storage schema, API or production content changes.

Validation: 20 targeted tests passed (16 module/controller/click/calendar contracts
and 4 browser flows). Browser tests cover desktop/mobile, more than a year in both
directions, unchanged saved session data, workspace redraw, Today, direct edge
scrolling, distant date selection and rapid arrows during smooth scrolling. Calendar
contracts cover leap day, year rollover and the March date range. `npm run quick:ui`,
`npm run check`, and `git diff --check` passed.

This candidate was local at the time of verification. For later releases, follow [the current release policy](../../AGENTS.md#direct-production-publication).
