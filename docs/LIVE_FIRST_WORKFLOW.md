# Live-First Workflow

Current operating model: `distributed-specialist-v4` (2026-08-25).

This is the operating model for building Football Science with a non-technical product owner.

## Core Rule

Publish requested product changes directly to production as soon as they are ready.

The user describes the product outcome. The specialist chat responsible for that area implements it, runs the relevant checks, publishes it, and verifies the result. A request to keep work local takes precedence. See [AGENTS.md](../AGENTS.md).

## Source Of Truth

- `https://footballscience.xyz` is the product truth the user judges.
- Local files, branches, previews, and staging are engineering tools only.
- If local and live disagree, Codex must verify live before assuming the user is mistaken.
- Do not ask the user to decide technical implementation details when the platform context gives a safe answer.

## Product Requests

The user can write naturally. The best request shape is:

- What page or module they are looking at.
- What feels wrong or missing.
- What they want it to feel like instead.
- Whether it is urgent or can wait.

Examples:

- "Live Home feels too busy. Make it calmer and more premium."
- "In Sessions, I want to drag Block 3 above Block 2."
- "The Medical view should help coaches understand who can train today without seeing private details."

The user does not need to specify branches, commits, frameworks, database design, or deployment commands.

## Codex Responsibilities

- Start from the live behavior and latest Git base.
- Implement and verify the assigned change in an isolated worktree when other work is active.
- Deploy the checked commit and verify the changed behavior on Live.
- Resolve test failures, conflicting releases, or release dependencies within the task scope. Explain unresolved blockers in plain Swedish.
- Treat reviews, diagnosis, planning, and local-only prototypes as local work.

## Parallel Chat Rules

Multiple chats are allowed, but they should be separated by module or responsibility.

Good parallel split:

- One chat for Team Chat.
- One chat for Session Planner / Tacticalboard.
- One chat for Profile / Account.
- One chat for platform safety / backend foundations.

Avoid:

- Two chats editing the same module at the same time.
- One chat asking for UI polish while another deploys the same files.
- Asking one chat to deploy while another has unmerged local changes.

If multiple chats are active, each chat should say which module it owns and avoid touching anything else. Codex should use branches/worktrees for isolation when needed.

The owning chat handles its own release. Cross-chat handoffs carry status only. GitHub staging, production, and rollback workflows share an automatic release queue.

## Release Discipline

- Use the official release commands for a clean, exact commit.
- For ordinary changes, publish directly after focused verification. Follow specialized workflows when the change requires them.
- Verify the live behavior and share the production result.

## User Guidance

The user should not need to know how to build the platform.

The most useful way to write is:

- "Jag är på Live."
- "Jag tittar på [module/page]."
- "Jag vill att det ska kännas/fungera så här."
- "Det här stör mig."
- "Det här är viktigast."

Codex should handle the rest.
