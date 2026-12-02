# Medical Reports

Reports is a read-only presentation of the existing Medical selectors. The renderer
is `src/modules/medical/medical-reports-renderer.mjs`; its scoped stylesheet is
`src/modules/medical/medical-reports.css`.

## Periods and units

- Availability uses the selected Medical date. Coverage is the sum of full,
  modified and unavailable recommendations, out of all four daily status counts.
  Not set is separate from a recorded zero.
- Month average uses the existing current-month-to-date selector, not the selected
  historical month. Its period is labelled explicitly. Entries are player-session
  records, not the number of team sessions.
- The recent average uses the existing planned-session window through the selected
  date. It can contain fewer than five sessions. Both averages retain the existing
  actual participation and legacy fallback rules; unrecorded actuals are excluded.
- Medical plans use the existing clinical-date, year-to-date summary. An ended
  plan window is not labelled as return-to-play clearance.
- Plan days are elapsed calendar days summed across plans. They are not missed
  sessions or deduplicated absence days. The player list contains the existing
  five highest totals. Archived plans are excluded by the source selector.
- Classification is the existing duration/restriction heuristic. Its labels and
  thresholds are shown under an optional disclosure, not presented as diagnosis.

## Boundaries

No data model, persistence, recommendation colour, squad order, selector formula,
permission or clinical clearance rule is changed. The date input and player rows
reuse existing Medical event handlers. No new state or network requests are added.

## Verification

- `qa/medical-reports-renderer.api.spec.mjs`: period separation, source values,
  missing versus zero, escaping and input immutability.
- Reports tests in `qa/medical-clinical-design.smoke.spec.mjs`: 1418, 820, 390 and
  320px; light/dark, date changes, keyboard disclosure, player navigation and
  unchanged clinical records.
- Existing Medical operations and current-month/planned-session browser tests
  continue to cover numerical results and cross-tab navigation.
