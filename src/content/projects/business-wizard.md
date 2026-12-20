---
title: business_wizard
tagline: Automating a business with AI
status: Active
stack: [Go, Claude, Claude Code, Telegram, PostgreSQL]
posts:
  - { title: "Driving Claude Code on my laptop from Claude: sessions, worktrees and gated flows", url: /blog/claude-code-sessions-and-flows/ }
order: 3
---

## The problem

Small businesses run on repetitive conversations and checklists. AI agents can take much of that work, but only if the software around them is built carefully: clear requirements, tests that actually check the rules, and no surprises in production.

## The approach

business_wizard is a hands-on project on automating business processes with AI agents. It is also where I try out how to build software with agents:

- **A chain of Claude Code commands** walks each feature from a specification with numbered business rules, through architecture, test cases and a plan, to tests traced back to those rules.
- **Gated flows.** Each stage has a Definition of Ready and a Definition of Done. Checks are mechanical (a build, `make test`), done by a separate reviewer agent that didn't write the artifact, or a human approval.
- **One task, one branch.** Every task gets an issue, its own worktree and branch, and a pull request; merging waits for my yes.

## Results

- The first gate run on an existing feature found untestable rules and test cases with no test behind them, all of which had passed the old process.
- A comparison with about a dozen spec-driven tools showed where a gate layer adds something new, and where it would only duplicate them.
