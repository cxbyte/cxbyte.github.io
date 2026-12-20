---
title: Avatar
tagline: A personal AI chief of staff
status: Active
stack: [Claude, Claude Code, MCP, YAML, Git]
posts:
  - { title: "Driving Claude Code on my laptop from Claude: sessions, worktrees and gated flows", url: /blog/claude-code-sessions-and-flows/ }
  - { title: "A private MCP hub on my Mac: how Claude reads my Telegram and Notes", url: /blog/private-mcp-hub/ }
order: 2
---

## The problem

A lot of small work never ends: mail to sort, recruiters to answer, deadlines to put on the calendar, workouts to plan, side projects to push forward. I wanted an assistant that takes as much of it as possible, without ever acting in my name where I wouldn't.

## The approach

Avatar is a personal agent built on Claude. Its core idea is an explicit mode for every area of life:

- **Keep:** I do it myself, the agent stays out.
- **Draft:** the agent prepares the reply, the event or the plan, and I approve it.
- **Do:** the agent handles it on its own, within rules I wrote down.

The zones, rules, routines and project list live as code in a Git repository, so every change to how the agent behaves is a reviewed diff. Weekly and daily routines bring me what needs my attention. Coding tasks go to Claude Code sessions on my laptop, which work in their own branches and open pull requests, with merges to main only after my yes. Personal data that has no connector comes through my own read-only [mcp-hub](/projects/mcp-hub/).

## Results

- Mail, recruiters, calendar, personal errands, fitness and laptop projects each have a mode.
- Coding work on my own projects runs from a chat on my phone, end to end up to the merge button.
- The backlog lives in GitHub as epics and issues, and the agent works through it with my approval at each step.
