---
title: "Driving Claude Code on my laptop from Claude: sessions, worktrees and gated flows"
description: "Claude Code sessions run on my MacBook around the clock, and I hand them tasks from a chat on my phone. Here is how they start, what keeps them from doing damage, how tasks reach them, and the gated SDLC flow they write code by."
pubDate: 2026-12-19T16:26:19-08:00
tags: [claude, claude-code, ai-agents, sdlc, automation]
draft: false
---

In the [previous post](/blog/private-mcp-hub/) I described a small hub on my Mac that lets Claude read my Telegram and Apple Notes. That half only reads. This post is about the other half, the one that writes: Claude Code sessions on the same laptop that take tasks from a chat on my phone, write code in their own branches and open pull requests.

Reading can at worst show the model something it shouldn't see. Writing can break things, so these sessions have their own set of limits. Below is how they start, how a task reaches them, and the flow they follow inside a task.

## The big picture

![A request goes from me to a chat thread, then to a Claude Code session on the Mac, which works in its own worktree and opens a PR; only I merge to main](/blog/claude-code-flows/control-path.svg)

I talk to Claude in Claude Duet, mostly from my phone. Each subject has its own channel, and each bigger task gets its own thread with its own instance of Claude. The thread hands the coding part to a Claude Code session on my MacBook. The session works in a separate git worktree, pushes a branch and opens a pull request. Merging to main stays with me.

## Sessions on the laptop

The coding work is done by Claude Code sessions in Remote Control mode. They show up in the Claude apps, and other Claude sessions can send them tasks.

They start the same way as the MCP hub:

- **A LaunchAgent runs a script at login.** Nothing has to be started by hand after a reboot.
- **The script reads two files.** `projects.yaml` lists projects: a name, a folder, a short description and the working rules (issue tracker, branch prefix, a worktree per task, whether merging to main needs the owner's yes). `services.yaml` lists background services such as the hub and the tunnel.
- **Every project and service gets a window** in one tmux session. Adding a project is one more entry in `projects.yaml` and a restart of the tmux session.

Each project window runs one command:

```sh
while true; do claude remote-control --spawn=worktree --permission-mode auto; sleep 10; done
```

- `--spawn=worktree` gives each new task its own git worktree and branch, so two tasks in the same repository don't step on each other.
- `--permission-mode auto` lets the session work without approving every command. Allow and ask lists in the Claude Code settings sit next to it.
- **The loop** brings the session back 10 seconds after a crash.

## What keeps a session from doing damage

Auto mode alone means the session decides for itself. On top of it there are three limits.

1. **Its own worktree for every task.** A session never edits the main checkout, and a failed experiment is a branch you can throw away.
2. **A `PreToolUse` hook for irreversible steps.** Before a push to main, a force push, a merge, `git reset --hard`, deleting a branch or a worktree, or `rm`, the hook asks for confirmation even in auto mode. Pushing a `task/*` branch and opening a pull request don't ask: they are easy to undo, and without them the session can't finish anything.
3. **Merging to main is mine.** That's the real line. The hook looks at the text of a command, so it is a guard against an honest mistake, not a security boundary. What protects the main branch is that only I merge.

One lesson from the first days: the session kept stopping for approval on harmless commands, even ones on the allow list. The cause was the style of the commands, not the rules. Shell variables like `S=...;` and chains like `cd repo && git status` trip Claude Code's built-in checks whatever the allow list says. Three lines in the project's `CLAUDE.md` fixed most of it: one command per call, full paths with no variables, and `git -C <path>` instead of `cd`.

## How a task gets to a session

How Duet delivers a message to a process on my laptop isn't described in public material, so this is what I see from the outside.

- **The thread finds the right session.** It looks through my list of sessions, picks the one running in the project's folder and sends it the task as text.
- **Messages between sessions can need my approval.** In auto mode, a message from one Claude session to another that no person asked for is sometimes held as unrequested. Then I get a card with the full text and an Allow button, and the message goes out in my name. It's the right default, but tapping Allow all day gets old. What I'm trying now: the chat sends the task to the laptop in the same turn as my own message, so it carries my request, and threads don't message the laptop later on their own.
- **The result comes back by itself.** When the session finishes, the thread gets a notice, reads the answer and writes me a short summary.

The coding routine is a skill of mine called `project-task-flow`. For each task it creates an issue, a line on my task list in Duet, a session with a worktree and a branch named `task/<slug>`, and then a pull request with `Closes #N`. Merging waits for my yes.

## Channels and folders

Channels in Duet and folders on disk aren't synced automatically yet.

- **`projects.yaml` is the source.** When I add a project there and say "sync projects", the skill reads the file through a session on the laptop, compares folders, repositories and my task list, and shows a table of differences. A new project then gets its own channel. This blog got one exactly that way.
- **A mirror of Duet settings is planned.** The idea is a one-way copy from Duet to disk: quiet hours, connected apps, channels. Today it's an empty folder with a README, and editing files there changes nothing.

## Flows: an SDLC with gates

Inside a task, code is written through a chain of Claude Code slash commands. The main one is `/fsdd` (Full Self Driven Development): it creates an isolated worktree and walks the feature through the stages.

1. `/spec`: a specification with numbered business rules, scenarios and acceptance criteria.
2. `/arch`: API contracts, the data model, constraints.
3. `/test`: a test plan.
4. `/gen-plan`: the implementation, following the architecture.
5. `/gen-tests`: tests, each traced from a test case to a business rule.
6. `/review`: a review.
7. `/sync`: checks that spec, architecture and tests still match the code.
8. `/gen-testcases`: test cases in YAML.

Then a commit and a push. For older code there are reverse commands, like `/spec-reverse`, that rebuild the documents from the code and tests.

The project rules live in `CLAUDE.md`: an issue first, then a worktree and a branch, `make test`, `go vet` and `gofmt` before every commit, a pull request with `Closes #N`, no merge without the owner's yes, and any departure from the plan written into the feature's log.

### Gates between stages

The chain alone has one weakness: nothing stops a stage from starting before the previous one is really done. So the next step is gates between stages.

![Stages from intent to merge, each with a Definition of Ready on entry and a Definition of Done on exit; checks are auto, reviewer or human](/blog/claude-code-flows/stage-gates.svg)

- **Each stage is a YAML file:** the command, its inputs and outputs, a Definition of Ready and a Definition of Done.
- **A task type picks the chain.** A feature goes through every stage; a bug fix or a chore takes a short path, so small changes don't drown in paperwork.
- **A new first stage, intent.** Before `/spec`, an `/intent` command writes a one-page `intent.md`: what we're building and why. The spec stage can't start until I approve it.
- **Checks come in three kinds.** `auto` is a mechanical check that blocks on failure, like a file that must exist, a build or `make test`. `reviewer` is a separate subagent that didn't write the artifact it reviews, for things like whether the architecture holds up. `human` is an approval from a named person.
- **A `/flow` command** shows the status, checks a gate, moves the feature on and records approvals. The state of each feature lives in its own `flow.yaml`.

At first the gates were advisory: each command checked its Definition of Ready at the start and marked its Definition of Done at the end, if the model remembered to. Now I'm making them mandatory with Claude Code hooks and CI. One generic hook checks the Definition of Ready before a stage command runs, another checks the Definition of Done when the session tries to stop, with a guard so it can't loop forever, and `/flow check` runs in CI on every pull request. The difference between stages lives in their YAML, not in the hooks: the architecture stage asks a reviewer, the code stage runs the build and the tests.

The first gate run on an existing feature was humbling. It found business rules that no test could ever check, about twenty test cases with no test behind them, and a rule that was missing from the test plan. Every one of those had passed the old chain without a word.

Before building more, I compared the idea with about a dozen existing spec-driven tools, among them GitHub Spec Kit, Kiro and the BMAD Method. There's no point in another framework of my own. The narrow gap is the gate layer itself: hard Definition of Ready and Done checks and a trace from business rules to test cases. So the gates stay a pilot in one project until three to five features have gone through them, and only then become a separate tool.

## Two layers

In the end there are two layers. `project-task-flow` owns what's visible in Duet and on GitHub: the issue, the branch, the pull request, the merge. `/fsdd` and the gates own how the code gets written inside the session.

The sessions on my laptop work without approving every command, but with three limits: a worktree per task, a hook before irreversible steps, and merges to main only after my yes. Next on the list: the gates going from pilot to default, and the Duet settings mirror on disk.
