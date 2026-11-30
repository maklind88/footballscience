# Working Agreement

Operating model version: `distributed-specialist-v4` (2026-08-25). `AGENTS.md` and `docs/CURRENT_OPERATING_PLAN.md` are the canonical governance sources if older historical wording conflicts.

## Direct Production Publication

An implementation request includes publication to Live when the change is ready. Follow explicit local-only or no-deploy instructions. The owning chat chooses the official release command, then verifies and reports the live result. See [AGENTS.md](../AGENTS.md).

## How We Work

- Live-first product ownership: the user describes the desired live experience; Codex owns the technical path, implementation plan, QA, GitHub, deployment, and verification.
- Treat `https://footballscience.xyz` as the product truth the user evaluates. Local files, previews, branches, and staging are engineering tools, not what the user should need to reason about.
- Do not ask the user to choose technical details when a safe engineering decision can be made from project context.
- Build one thing properly before moving to the next.
- Keep the platform flexible and modular.
- Avoid clutter and unnecessary copy.
- Do not invent real coaching content unless explicitly asked. Use structure and sample placeholders only where useful.
- Verify changes before saying they are done.
- Production monitoring must stay automated. The scheduled `Production Monitor` workflow should keep postdeploy and authenticated live smoke running even on days with no feature work.
- Rollbacks must use the `Production Rollback` workflow, require explicit `ROLLBACK` confirmation, and pass postdeploy/live smoke before the rollback is considered complete.
- `npm run release:rules` is part of QA and protects the release train itself. Do not weaken it to make a deploy easier.
- If work becomes slow because context is huge, start a new thread and read `docs/AI_HANDOFF.md`.
- For the full non-technical product-owner workflow, read `docs/LIVE_FIRST_WORKFLOW.md`.

## Parallel Chats

- Multiple chats are allowed only when they own different modules or responsibilities.
- Good split: one chat for Team Chat, one for Session Planner/Tacticalboard, one for Profile/Account, one for platform/backend safety.
- Avoid two chats editing or deploying the same module at the same time.
- If parallel work exists, use branches or worktrees and do not deploy a bundle that accidentally includes another chat's unfinished changes.
- If production deploy would include unrelated work, stop and explain the coordination needed instead of forcing the deploy.
- Each owning chat releases its own work. Exact-SHA guards protect publication, and GitHub release workflows share their production-edge queue.

## What Good Looks Like

- The UI is clean enough that coaches understand it without explanation.
- Admin tools are powerful but not visually noisy.
- Every module can grow without turning the code into chaos.
- The user can test locally and see the same thing that was claimed.
- Future Codex sessions can continue from docs, not memory.

## When To Update Docs

Update these docs when:

- Navigation changes.
- A module changes behavior.
- Storage keys change.
- Deployment process changes.
- A new major decision is made.
- The user gives a durable preference.
