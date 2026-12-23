---
title: "Project name: what it does, in one line"
description: One or two sentences for the case study list and link previews. Say what was built and what came of it.
pubDate: 2026-12-23T09:00:00-08:00 # Pacific time
# project: mcp-hub # id of the project page in src/content/projects, if there is one (adds links both ways)
role: Design, code and operations, on my own
stack: [Go, MCP]
links:
  - { title: "Project page", url: /projects/ }
  - { title: "The blog post about it", url: /blog/ }
draft: true
---

Copy this file to `src/content/case-studies/<slug>.md`, put the diagram next to it as
`src/content/case-studies/<slug>/diagram.svg`, fill in the four sections and set `draft: false` to publish.
Keep the section headings as they are: `npm run check:case-studies` looks for them, in this order.
Public information only: no account data, private hostnames, tokens or employer details.

## Problem

What was hard or missing, and for whom. One or two short paragraphs, before any solution.

## How it works

One diagram of the moving parts, then a sentence or two that walk through it.

![Diagram: input goes into the system, the system produces the output](./_template/diagram.svg)

## Approach

The decisions that shaped it, each with its reason and the option it beat.

- **First decision.** Why this, and what it costs.
- **Second decision.** Why this, and what it costs.

## Result

What changed, with numbers where there are honest ones, and what is still open.
