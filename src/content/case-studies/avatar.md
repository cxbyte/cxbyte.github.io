---
title: "Avatar: a personal agent that works through issues and pull requests"
description: How I run a personal AI agent that takes tasks from a chat on my phone, turns them into GitHub issues, codes them in parallel Claude Code sessions, merges routine work on green CI and review, and publishes nothing without my yes.
pubDate: 2026-12-23T12:00:00-08:00 # Pacific time
project: avatar
role: Solo project, built with Claude and Claude Code
stack: [Claude, Claude Code, MCP, YAML, Git]
links:
  - { title: "Avatar project page", url: /projects/avatar/ }
  - { title: "Driving Claude Code on my laptop from Claude: sessions, worktrees and gated flows", url: /blog/claude-code-sessions-and-flows/ }
  - { title: "Agents that act for you: where the confirmation should live", url: /blog/agents-that-act-for-you/ }
  - { title: "Review is the bottleneck", url: /blog/agent-review-bottleneck/ }
order: 2
draft: false
---

## Problem

A lot of small work never ends: mail to sort, recruiters to answer, deadlines to put on the calendar, side projects to push forward. I wanted an agent to take as much of it as possible, from a chat on my phone, and three things made that hard.

- **Trust.** The agent must never act in my name where I wouldn't, and I need to know at any moment what it may do without me.
- **Coding at a distance.** Code for my own projects should get written while I'm away from the laptop, without one task breaking another.
- **Review.** Once a few agents work at once, their output arrives faster than I can read it, and a glance is exactly the review that lets mistakes through.

## How it works

![Diagram: a task goes from my chat to a GitHub issue and a thread, then to a Claude Code session on the MacBook in its own worktree and branch, past hooks and flow gates to a pull request, CI and review; routine pull requests merge on their own, articles and case studies wait for my yes, and the result comes back to the chat; zones, routines and project rules live in a Git repository](./avatar/diagram.svg)

I write to Claude in Claude Duet, one channel per subject. Work for a project goes into its GitHub backlog as epics and issues, and a bigger task gets its own thread. The thread hands the coding to a Claude Code session on my MacBook, which takes the task in its own git worktree and a `task/<slug>` branch, then opens a pull request that closes the issue. CI builds and checks it, and a reviewer goes over it. An ordinary pull request then merges on its own; an article or a case study waits for my explicit yes, because merging it publishes it. Either way, a short summary comes back to the chat. The rules for all of this live as code in a Git repository.

## Approach

- **A mode for every area of life.** Each area is in one of three zones. *Keep*: I do it myself, and money always lives here. *Draft*: the agent prepares the reply, the event or the plan, and I send it. *Do*: the agent acts and tells me after, like calendar blocks with no guests or routine code tasks in their own branches. A kind of task moves from draft to do only after I've seen it done right many times, and publishing anything public stays behind my yes in any zone.
- **Behavior as a reviewed diff.** Zones, rules, routines and the list of projects are files in a repository. Changing how the agent behaves is a pull request like any other.
- **Tasks as issues.** Every coding task starts as an issue, gets a line on my task list in Duet, a session with a worktree and a branch, and ends as a pull request with `Closes #N`. A skill of mine, `project-task-flow`, does these steps the same way every time.
- **Parallel work without collisions.** A LaunchAgent starts one tmux window per project at login, and each window runs `claude remote-control --spawn=worktree` in a restart loop. Every task gets its own worktree, so two tasks in one repository never touch the same checkout.
- **Limits that don't depend on the model.** A `PreToolUse` hook asks before a push to main, a force push, a merge, `git reset --hard`, deleting a branch or `rm`, even in auto mode. It reads command text, so it is a guard against honest mistakes. The real lines are a green CI and a review before any merge, and my explicit yes before anything public.
- **Gates instead of checklists.** Inside a task, code goes through stages, each with a Definition of Ready and a Definition of Done. Checks are *auto* (a build, `make test`), *reviewer* (a separate subagent that didn't write the work) or *human* (my approval). Claude Code hooks check them in the session, and `/flow check` runs in CI on every pull request.
- **Fewer, bigger approvals.** In the first week I was approving messages between sessions all day and started tapping without reading. Now routine pull requests don't need me at all once CI is green and the review passes, a yes goes only to what is public, like one published post, and a task goes to the laptop in the same turn as my own message, so it carries my request.

## Result

- **Coding from the phone.** Work on my own projects runs from a chat on my phone, end to end up to the merge. This site is built that way, this page included: it was a pull request that went live when I said yes.
- **Small steps, done fast.** One example from this blog: five small issues under one epic became five pull requests, each built and checked by CI and merged on my word, all in one day.
- **Gates catch what the chain missed.** The first gate run on an existing feature found business rules no test could check and about twenty test cases with no test behind them. All of them had passed the old chain without a word.
- **Every area has a mode.** Mail, recruiters, the calendar, personal errands, fitness and laptop projects each sit in keep, draft or do.
- **Still open.** The hook reads command text and isn't a security boundary. A sleeping laptop stops every session, which is why the MacBook now runs with its lid closed on a schedule. And I'm still the one who sometimes taps too fast.
