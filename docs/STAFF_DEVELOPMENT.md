# Staff Development

The designated platform administrator opens **More → SDP** or uses `/?workspace=sdp`. The same account grant as the other More workspaces controls navigation, direct links and in-app reminders. The API separately enforces the record permissions below. The four pages are Overview, Staff, Development Meetings and Competency Library. The interface uses English throughout.

## Getting started

1. A team administrator opens Staff, selects an existing person and chooses **Assign manager**. Coaching, sporting and departmental leads are assigned by responsibility. A professional job title never confers access.
2. In the profile, edit the professional context and identify a primary focus. A second focus is optional. Choose a competency or name a personal focus. Record what to try, what would count as evidence, who can help and when to review it.
3. Use **Prepare Conversation** for a private guide. Edit it and save it privately if useful. An explicit approval includes the text in the formal meeting record. An observation describes behaviour separately from an interpretation.
4. Schedule the conversation or document it afterwards. The questions are prompts. A single notes field is enough. On completion review the proposed follow-up date, add commitments and explicitly approve any proposed focus update. Clearing the follow-up date keeps the next meeting as a suggestion.
5. Use **Requires Attention** to open follow-ups. Complete, reschedule or cancel an action with a note. A completed focus stays in the Development Journey. A human chooses every development status.

## Working through the week

- **Requires Attention** groups overdue and current work under Today and the next seven days under This week. My commitments shows the signed-in person's open promises, including shared responsibilities. The filters can combine these with other dated work. An unbooked first conversation has no deadline. Staff without a plan and first conversations are separate from dated work. Team summary expands to show the eight counts.
- The profile opens with ambition, super strength, the active focuses, the next staff action and the viewer's earliest open responsibility. The full plan and the other commitments remain available below.
- **Prepare Conversation** uses observations for the chosen focus from the previous conversation date through the meeting date or today, whichever comes first. Observations have day precision, so the previous conversation date is inclusive. The brief shows up to five recent observations and three completed outcomes. Period reviews also include a broader recap. An edited draft survives a change of context and must be approved again before inclusion in a formal record.
- **Add observation** requires a person when launched outside a managed profile. Type directly or use the device keyboard. The optional Dictate control requires local speech support, starts only on request and never switches to a remote provider. An unavailable language or microphone leaves typing available. Check the text and save explicitly. No audio is stored by SDP. The observer's interpretation belongs to the formal record. General observations can be linked once to an active focus in Full history.
- **Development Journey** groups dated evidence, changes of status, observed behaviour and completed outcomes by focus and month. The same filters apply to the full record. The summary does not infer progress from a planned action.
- **My leadership** is a private, read-only view of the current author's leadership reflections and their own open and completed commitments across accessible profiles. The season filter uses the meeting date for reflections (otherwise the note date), due dates for open items and completion dates for finished ones. The view is assembled in memory and excludes preparation drafts and formal staff reflections. No summary is sent to AI.

## Experiments and conversations

1. Prepare Conversation starts with the latest completed conversation about this focus, falling back to a general one. Reviews, observations and agreements inform three prompts about change, open questions and alternative perspectives. Individual actions take precedence over library examples.
2. Choose **New experiment** in an active focus. Describe a behaviour, what would count as evidence, support, activity and dates. Add observations to the trial and review what happened, what you learned and what to keep or change. Ending early retains the reason and any reflections. Review or end all active experiments before archiving. Focus status remains a human decision.
3. **What to observe today** pairs current trials with today's training, matches or meetings. Any day works without a booking. Individual actions or a staff commitment can prompt observation on training days. The schedule provides context only and cannot confirm attendance. Saving an observation always requires a person and an explicit action.
4. **Conversation Mode** shows three prompts, prior agreements and one notes field. Back to preparation keeps the notes in memory. Finish conversation opens the review step. Check the meeting date, outcome and next booking before choosing Complete meeting.
5. **Development Passport** groups dated records by focus, including archived work. The season summary covers all focuses in the selected team season or calendar year. Missing baselines stay unknown. Experiment learning uses the actual review date. Full history retains meeting links and authorized evidence downloads.
6. **My leadership** shows gaps in the viewer's own recorded contacts, overdue promises and how often a conversation or observation was linked to an area currently marked as a strength. Recurring topics match English and Swedish keywords across at least two private reflections, excluding standard prompts. A suggested next step stays private. These indicators never rank staff or generate a rating.

## Ownership and privacy

My Team and Platform Identity own staff accounts. A current staff or contractor membership, matching active Auth role, active Platform profile and active team hierarchy are required. Inactive accounts and unprovisioned identities are excluded. SDP never creates people, accounts, memberships or access roles. The optional professional role and department are plan context. A library administrator can extend the vocabulary without modifying the source profile.

| Viewer | Visible information |
| --- | --- |
| Staff member without delegation | Own explicitly shared feedback, team competencies and meeting templates |
| Assigned manager | Assigned plans, formal meeting notes, observations, commitments and history |
| Scoped administrator | Formal records in the team, manager assignments, team library and templates |
| Private note author | Own preparations and leadership reflections while authorized for the subject |

An administrator can manage their own plan. Self assignment and circular reporting lines are rejected. A new manager sees formal history, while previous private notes stay author scoped. A shared commitment records the responsible manager at creation. Reassigning a plan does not silently rewrite historical responsibility.

`GET /api/sdp` returns an authorized snapshot. `POST /api/sdp` accepts a single validated command and the current document version. The API verifies the session and permission matrix. The database repeats scoped authorization and version checks for each write in the same transaction as a content-free audit entry. A stale write returns 409. Review the latest version before retrying. The team library stores overrides to stable starter IDs. Formal documents are versioned per team and person. Private notes are separately versioned per author and person. Browser roles have no direct table or RPC grants.

SDP uses an online, memory-only workspace. It refreshes on reconnect, focus and visible minute intervals. An unsaved form stays in memory on a transient save failure. Account, team, workspace and delegated-access changes clear confidential views. No development records or attachments are placed into shared app-state, the Sessions offline package, local storage or Chat. Preserve the database and private bucket together for recovery. The generic app-state export does not back up SDP.

## Calendar, reminders and evidence

Schedule events are read for date context. Team seasons supply the history filters, with calendar years available when no mapped season exists. SDP retains its own meeting records because shared Schedule events do not have individual development permissions. A saved booking can be exported to a personal calendar with a stable UID, generic title and 30-minute reminder. The file is a snapshot. Later edits require a new export. Times use the device time zone.

Quarterly reviews replace scheduled monthly check-ins in the same calendar month. A completed meeting can book one follow-up. Open commitments carry forward by reference. Overview highlights scheduled meetings and reviews within seven days, overdue items, missing plans, suggested conversations and all open commitments. The Home navigation indicator receives one boolean from an authenticated check, with no names or development text. It refreshes on Home at most once per 15 minutes per active session. The server uses UTC dates for this indicator. Chat and player feedback notification subscriptions remain separate. There is no external push or email delivery of staff development details.

Observation attachments use signed Supabase Storage operations in a private bucket, with 50 MiB maximum size. The server chooses the path and checks the object metadata before linking an observation. An authorized download link is valid for 60 seconds. An upload that succeeds before a failed record save may leave a private orphan. There is no automated deletion of evidence or unused objects. Apply the organisation's retention and disclosure policy before collecting staff information.

## Conversation intelligence

The default guide works with no model credentials. It selects documented context, review evidence, competency questions, open commitments and prompts for reflection. Quarterly and annual summaries use dated records within the configured period. Private leadership notes, files and hypothesis-driven judgements are excluded.

Optional AI is a separate user action. Before enabling it, review the organisation's privacy requirements, provider retention, processing region and staff notice. Configure the following only on the server.

| Variable | Meaning |
| --- | --- |
| `SDP_AI_TEAM_IDS` | Comma-separated exact authorized Platform team UUIDs |
| `SDP_AI_ENDPOINT` | Approved HTTPS Chat Completions endpoint supporting strict JSON schema |
| `SDP_AI_MODEL` | Approved model identifier |
| `SDP_AI_KEY` | Provider bearer credential held in secret storage |

The request uses a bounded selection of authorized formal text and removes common identifiers. Free text can still identify people. The provider can return only questions and follow-up probes. Previous events, evidence, status and the leadership reminder remain grounded in the local guide. Provider failure leaves the guide usable. Adding model output to the draft and approving formal inclusion are separate actions. Disable the integration by removing a team from the allow-list.

## Verification and release

Run `node --test qa/sdp-*.test.mjs` and `npx playwright test --config=qa/playwright.config.mjs qa/sdp-*.smoke.spec.mjs`. Browser fixtures use synthetic data, including the full lifecycle and revocation during editing. Run the project static, contract and browser gates. Validate the additive migration on staging before applying it to production. The normal GitHub Supabase verification workflow only performs a dry run. Check that the private tables, grants, bucket and scoped RPCs exist before publishing the UI. Use read-only checks for live records. Code rollback leaves the additive storage intact.
