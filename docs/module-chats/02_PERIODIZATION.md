# Periodization Module Chat

```text
Vi fortsatter Football Science-projektet.

Project path:
/Users/maklind/Documents/New project

Denna chatt ska bara handla om modulen:
Periodization.

Borja med att lasa:
AGENTS.md
docs/AI_HANDOFF.md
docs/CURRENT_OPERATING_PLAN.md
docs/CODEX_TEAM_ROSTER.md
docs/LIVE_FIRST_WORKFLOW.md
docs/DEPLOYMENT.md
docs/module-chats/COMMON_SPECIALIST_RULES.md
docs/MODULES.md
docs/NEXT_STEPS.md
docs/QA_CHECKLIST.md

Fokus:
- Periodisering som coach board for hela teamet.
- Macrocycle, microcycle och training day ska hanga ihop.
- Veckovyn ska vara ren, symmetrisk och latt att scanna.
- Tomma falt ska vara tomma, inte visa placeholder-text.
- Dagskort ska visa i denna ordning: Day schedule, Pre-Training Video, Match Phase(s) och Sub Phase(s), Physical Load, Pitch Size.
- OFF-dagar ska vara gra och tydligt visa OFF.
- Load ska visas visuellt med barometer/gauge.
- Pitch Size ska visas som gron fotbollsplan med markerad yta for SSG, MSG och BSG.
- Klick pa dag ska oppna centrerad overlay for visning/redigering.
- Admin kan redigera. Ovriga kan se.

Nar du har last dokumenten, bekrafta kort att du jobbar i Periodization-modulen och vanta pa min konkreta instruktion.
```

## Change History

- Only the day view on the Periodization board opens the timeline. The server derives changes from the previous and accepted plan using explicit field timestamps. Schedule defaults, imported seed values and Session Planner content are not history sources.
- Recent changes are private record metadata in database mode, written atomically with the plan. There is no backfill. Retention is up to 50 saves per date within 256 KiB total, newest first. An oversized event cannot displace the entire history. This is operational history, not a permanent audit archive.
- GET /api/app-state?periodizationHistory=YYYY-MM-DD is scoped to the mapped team and current workspace access. POST to the same URL requires edit and restore rights, and accepts only the source revision, field and expected field version. The server owns the old value. A conflicting version or failed database compare-and-set requires a new preview.
- The client refreshes only the Periodization key after a confirmed restore. It never queues an offline restore. Test with qa/periodization-history.api.spec.mjs and qa/periodization-history.smoke.spec.mjs using synthetic data only.

## Reuse plan

- The copy icon is in the Periodization training day editor only. Up to 12 earlier saved training plans with compatible empty fields are offered, same match offset first. Only tactical focus starts checked. GK focus, pitch and load require opt-in. Nutrition, video, blocks, notes and schedule are never reusable.
- POST /api/app-state?periodizationReuse=YYYY-MM-DD requires mapped team membership, Periodization edit/write and Schedule read. The server rebuilds the choices from saved data and checks the preview, plan revision and empty fields before the ordinary version-checked write. There is no offline queue. An unconfirmed save needs a history check.
- Immediate Undo is restricted to the author and exact latest reuse revision. Both operations are recorded in Change History. Exercise the API and browser paths using qa/periodization-history.api.spec.mjs and qa/periodization-reuse.smoke.spec.mjs with synthetic data only.

## Microcycle templates

- The clipboard in a week header opens a seven-day preview. Each Monday-Sunday week needs exactly one match in Schedule. Only training days with a consistent match offset qualify. Travel, recovery, off and match days are excluded.
- Each editor can save up to 24 named snapshots. Only tactical selections, pitch size and physical load are captured. Apply defaults to tactical selections and fills compatible gaps only. Nutrition, videos, notes, sessions and Schedule are never written.
- GET/POST /api/app-state?periodizationTemplates=YYYY-MM-DD uses the Monday date and the same mapped-team permissions as Reuse plan. Snapshots live inside the backed-up plan, not the shared sync projection. Ordinary writes preserve the server-owned collection. The server checks the Schedule revision and reconstructs the week before one versioned Periodization write. There is no offline queue.
- Undo requires the same account, latest apply revision and unchanged Schedule revision. The daily history includes affected fields, never the private template name. Test with qa/periodization-history.api.spec.mjs and qa/periodization-templates.smoke.spec.mjs using synthetic weeks.

## Weekly Review

- Weekly Focus opens on Plan. Review reads the Monday-based Performance week on demand, using the same access scope and paired averages as the day review. Switching metrics or rows does not fetch again. Closing the panel clears the comparison.
- Rows represent Schedule team training activities. GPS and target averages use the same eligible players per activity and metric. When no paired mean exists, a separate plan-only average can be shown without a GPS value or difference. Unverified and sample GPS are excluded.
- Session Planner block reflections belong to the date, not an individual activity. Coaches without Performance access get one collapsed note disclosure per team training date, identifying double sessions. No GPS is requested in this path. Exercise qa/periodization-review.api.spec.mjs and qa/periodization-week-review.smoke.spec.mjs with synthetic data.

## Previous Session Insights

- Only an active Coach with accepted direct membership of the mapped team and read access to both Periodization and Sessions can read block reflections in Periodization. No admin exception. Session Planner itself and the separately authored Periodization sessionNotes field retain their existing policies.
- GET /api/app-state?periodizationInsights=YYYY-MM-DD returns only nonempty saved block notes, labels and titles for that date. No local Sessions fallback, writes, cached copies or inferred links from a note to an individual principle.
- Expand a Team or Mini-Game Principle under Weekly Focus > Coverage and select a planned date. Day view and Weekly Review use the same on-demand read. Check denied access, team mapping, date changes, account changes and stale responses with qa/periodization-history.api.spec.mjs and qa/periodization-insights.smoke.spec.mjs.

## Tactical Coverage

- Weekly Focus starts collapsed and opens on Plan. Coverage is available even before the selected week is planned. It shows the preceding 4 (default), 6 or 8 complete Monday-Sunday weeks, excluding the selected week.
- Count each planned team training date once per distinct sub phase or match phase, not once per session or block. Preserve recorded labels. Show untagged dates separately for the selected level. A row expands to dates and match offsets; a zero row can show the previous plan within the eight-week window.
- Team Principles and Mini-Game Principles show a weekly matrix or, on narrow screens, a list with the last planned date and count out of days planned for that sub phase. Show zero hits first, then least recently planned. Only count a date with the selected sub phase and an exact principle title from its active Game Model options. Keep legacy combined sub phases separate. Previous names are not silently reassigned. Distinguish dates without matching tags from an empty catalog.
- Read only existing Periodization day, Schedule and Game Model views. No Performance requests, storage, editing, or inferred completion. Closing the view clears filters and details. Exercise qa/periodization-coverage.api.spec.mjs and qa/periodization-coverage.smoke.spec.mjs with synthetic dates.

## Tactical Focus Planner

- Weekly Focus > Plan contains a collapsed planner for editors. The matrix and the narrow day list use the same selection and preview. The frequency column uses Coverage's preceding four full weeks. Counts are planned dates, not sessions.
- GET /api/app-state?periodizationFocus=YYYY-MM-DD takes a Monday. It requires mapped-team Periodization edit/write and Schedule read. POST accepts one date, one catalog sub phase and both revisions. The server rechecks eligibility, appends a missing parent phase when needed, and records only the changed fields in the same versioned write. No replacement, offline write or Schedule update.
- Undo is available to the author with restore rights at the exact saved revision; Change History retains per-field changes. Refresh only Periodization after a confirmed save. Test with qa/periodization-history.api.spec.mjs and qa/periodization-focus.smoke.spec.mjs using synthetic data.
