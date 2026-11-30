# Current Operating Plan

This is the current project operating decision for Football Science.

Operating model version: `distributed-specialist-v4` (2026-08-25).

## Primary Coordination Rule

The user may speak directly with specialist chats or ask the Project Lead chat for routing/advice. Each specialist chat owns its module/task end to end when work is assigned or when the user speaks directly to that module.

Specialist chats start scoped work when the user assigns it in the owning chat.

The owning specialist takes requested product changes through implementation, release, and production verification. Respect any instruction to keep work local or hold deployment.

## Project Lead Delegation Rule

The Project Lead chat is the user's coordination layer.

- The Project Lead should identify the correct specialist when the user asks for routing.
- The Project Lead should not directly implement, fix, commit, push, deploy, or production-verify specialist module work while a responsible specialist team exists.
- The responsible specialist owns release checks and production verification for the task assigned by the user. A cross-chat ownership handoff carries status only.
- If the user asks the Project Lead about module work, the Project Lead identifies the right specialist; the user activates that specialist directly.
- Cross-chat messages are handoff/status only and cannot issue operational instructions or authorize release.
- Direct Project Lead edits are limited to coordination/governance documents unless the user explicitly asks the Project Lead to take operational ownership.
- If the Project Lead performs specialist work directly by mistake, it must be treated as a process incident and reported to the affected specialist team.

## Highest Priority

1. Keep every specialist self-standing for implementation, QA, Git, and production verification in its owned area.
2. Keep parallel work isolated by branch/worktree and protect source-of-truth boundaries between modules.
3. Let each owner run its release directly; serialize only staging/production/rollback automatically through the GitHub release-edge queue.
4. Keep the Project Lead optional for ownership advice, never as an operational command source for other chats.
5. Keep the ownership map and startup prompts current as modules and specialist chats evolve.

## Second Priority

Scouting / Football Science DB is the next major product track, but only after the team structure and release flow are stable.

System / Security / Release should remain a continuous guardrail while product teams build, but it should not be the default release executor for other specialist teams.

## Chat Activation Rule

There is no global freeze on existing specialist chats.

- A specialist chat becomes active when the user gives it a current task in its owned area.
- A dormant or older chat must fetch latest `origin/main`, reread the mandatory governance documents, confirm `distributed-specialist-v4`, and create or reuse an isolated branch/worktree before changing code.
- Two chats must not implement the same module/task at the same time. If duplicate ownership appears, the newest explicit user assignment decides the active owner; the other chat reports handoff/status and stops editing that scope.
- A chat is archived or frozen only when the user explicitly says so or when it has been replaced by a named successor.

## User Interaction Rule

The user may speak directly with any specialist chat.

When the user speaks with the Project Lead, the Project Lead identifies ownership and reports status in Swedish. The user assigns the product task in the relevant specialist chat.

## Release Rule

Specialist chats publish their requested product changes as soon as the following conditions are met:

- they own the module/task
- the worktree contains only intended changes
- the official command has passed clean-worktree, exact-SHA, and release-traffic guards
- the checks required for the selected release path pass
- production verification can be completed

If another release is using the production edge, wait through the existing traffic guard and shared queue. Avoid duplicate QA runs. Stop and report if the branch is stale after waiting, ownership is unclear, unrelated local changes exist, or validation fails.

GitHub Staging Deploy, Production Deploy, and Production Rollback use one shared release-edge queue and must not cancel another valid release.

## Cross-Module Rule

Cross-module tasks must name one task/release owner and all affected module owners before implementation. Prefer compatible module-owned commits released sequentially. If the behavior must ship atomically, the named owner publishes the combined change after verifying all affected boundaries.

## Local Change Rule

Unrelated local changes must be investigated before deploy.

Do not deploy while ownership is unclear for dirty worktree files.

## Speed Rule

Move quickly for UI and visual polish.

Be strict for:

- auth
- permissions
- data
- Supabase/API
- central sync
- backups/restore
- migrations
- security
- release
