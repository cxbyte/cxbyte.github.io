---
title: "Flow gates: Definition of Ready and Done for code written by agents"
description: How I stopped AI agents from starting a stage before the previous one was really done, with stage gates in YAML, three kinds of check and enforcement in hooks and CI instead of in the model's memory.
pubDate: 2026-12-23T16:00:00-08:00 # Pacific time
role: Solo project, built with Claude Code
stack: [Claude Code, hooks, subagents, YAML, CI]
links:
  - { title: "Driving Claude Code on my laptop from Claude: sessions, worktrees and gated flows", url: /blog/claude-code-sessions-and-flows/ }
  - { title: "Review is the bottleneck", url: /blog/agent-review-bottleneck/ }
  - { title: "Agents that act for you: where the confirmation should live", url: /blog/agents-that-act-for-you/ }
  - { title: "All projects", url: /projects/ }
order: 3
draft: false
---

## Problem

Code in my projects is written by Claude Code through a chain of slash commands: a specification with numbered business rules, the architecture, a test plan, the implementation, tests traced back to the rules, a review, and a sync that checks the documents still match the code. The chain had one weakness. Nothing stopped a stage from starting before the previous one was really done.

The checks existed, but they were advisory. Each command looked at its Definition of Ready at the start and marked its Definition of Done at the end, if the model remembered to. And once a few agents work at once, their output arrives faster than I can read it, so "I'll look at it at the end" stops being a plan.

## How it works

![Diagram: eight stages from intent to merge with a gate between each pair; checks are auto, reviewer or human; an ordinary pull request merges after green CI and review, anything public waits for my approval; a hook before each stage command checks the Definition of Ready, a hook when the session tries to stop checks the Definition of Done, and a CI check runs on every pull request](./flow-gates/diagram.svg)

Every stage is a YAML file: the command, its inputs and outputs, a Definition of Ready and a Definition of Done. A task type picks the chain: a feature goes through every stage, a bug fix or a chore takes a short path. Between two stages sits a gate, and a stage can start only when the gate is green.

The gates don't rely on the model. One generic hook checks the Definition of Ready before a stage command runs, another checks the Definition of Done when the session tries to stop, with a guard so it can't loop forever, and a `/flow check` step runs in CI on every pull request. The state of each feature lives in its own `flow.yaml`, and a `/flow` command shows the status, checks a gate, moves the feature on and records approvals.

## Approach

- **Gates as data, not as prompts.** The difference between stages lives in their YAML, not in the hooks: the architecture stage asks a reviewer, the code stage runs the build and the tests. Adding a stage is a new file, not new enforcement code.
- **Intent before the spec.** A new first stage writes a one-page `intent.md`: what we're building and why. The spec stage can't start until I approve it.
- **The cheapest check first.** Checks come in three kinds. *auto* is a mechanical check that blocks on failure, like a file that must exist, a build or `make test`. *reviewer* is a separate subagent. *human* is an approval from a named person. I prefer an automatic check when one is possible, then a reviewer, and only then my own attention, which is the scarcest thing in the system.
- **Reviewers that didn't write the work.** A reviewer is a fresh subagent that gets its prompt, the items to check and the paths of the files. It never sees the conversation that wrote the artifact, so it can't inherit the author's assumptions.
- **Short paths for small changes.** A bug fix or a chore takes a short path instead of the whole chain, so small changes don't drown in paperwork.
- **A record instead of my memory.** The state of each feature, approvals included, lives in its `flow.yaml`. When I come back a day later, I read which checks passed and what still waits for me, not the whole work again.
- **Not another framework.** Before building more, I compared the idea with about a dozen spec-driven tools, among them GitHub Spec Kit, Kiro and the BMAD Method. The narrow gap they leave is the gate layer itself: hard Definition of Ready and Done checks and a trace from business rules to test cases. So the gates started as a pilot in one project, to become a separate tool only after three to five features have gone through them.

## Result

- **The first run was humbling.** On an existing feature, the gates found business rules that no test could ever check, about twenty test cases with no test behind them, and a rule missing from the test plan. Every one of those had passed the old chain without a word.
- **It works beyond code.** My blog posts go through the same kind of flow. On its first real run, a fresh source-checker went through the 24 claims a post planned to make before any prose was written and found none overstated, and a second reviewer then read the finished draft for facts, tone and length. Each run keeps a `state.yaml` with every check result and one line of evidence.
- **My attention goes where it matters.** My approval is needed only for the intent and for anything public, like publishing a post. An ordinary pull request merges after a green CI and a review; everything else is checked by scripts and reviewers.
- **The lesson.** The code wasn't the problem. The review was. Gates turn review from something I hope happens at the end into a step that has to pass before the work moves on.
