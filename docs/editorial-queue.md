# Editorial queue

The next article topics for the blog, one a week (#40). Claude suggests, Andrey picks. Nothing here is written or
published until he does. The weekly devlog is a separate series and is not listed.

| Week of | Topic | Angle | Status | Post |
| --- | --- | --- | --- | --- |
| 2026-12-27 | The file your agent reads first is the attack surface | The AI-Hulud worm spreads through `CLAUDE.md` and `AGENTS.md`, with no package to install: what I check before an agent opens a repository | suggested | |
| 2027-01-03 | Every test was green and the server could not start | My blog's MCP endpoint passed its tests in Node and failed in Cloudflare's runtime: why a check has to run where the code will | suggested | |
| 2027-01-10 | A week of my own permission prompts, counted | People approve 93% of them. I count which of mine I read, which I waved through, and what Claude Code's auto mode would have decided | suggested | |
| 2027-01-17 | Letting an agent change my site without looking at every page | Every pull request compares screenshots of five key pages with the main version: what that catches, what it misses, and when I still look | suggested | |
| 2027-01-24 | Which of my agent's jobs need a big model | Open routers and small models like Nemotron 3.5 make it possible to send each job to a different model: I sort a week of real jobs first, then decide if routing pays | suggested | |
| 2027-01-31 | What it costs to give a blog a voice | Audio for every post: prices, a free open model against paid voices, and what a listener loses when the post is full of code | suggested | |

## Sources

Read on 2026-12-24. Read them again before writing.

- AI-Hulud: [TechCrunch, December 15, 2026](https://techcrunch.com/2026/12/15/a-new-kind-of-cyberattack-is-targeting-coding-agents/)
- Endpoint: #69 and pull request #124 in this repository
- Permission prompts: [Anthropic on Claude Code auto mode, March 25, 2026](https://www.anthropic.com/research/claude-code-auto-mode)
- Screenshots: epic #86 in this repository
- Routing: [The New Stack on Nemotron 3.5 Lightning and NeMo Switchyard](https://thenewstack.io/nvidia-nemotron-lightning-switchyard/)
- Audio: #55 in this repository

## Rules

- **Week of** is the Sunday the topic is offered, as `YYYY-MM-DD`. Rows are in that order.
- **Status** is one of:
  - `suggested`: Claude's idea, not agreed to.
  - `picked`: Andrey chose it, and the post is being written.
  - `published`: the post is live, and **Post** links to it.
  - `declined`: he said no. The row stays, so the topic is not offered again.
- The Sunday message offers the first three `suggested` rows and says which one it recommends. A picked topic takes that
  Sunday's date, and the rows it passed move one week later. If nothing is picked, every `suggested` row
  moves one week later.
- Keep at least four `suggested` rows. A topic that has lost its moment is replaced, not kept for the count.
- This file is public. No private data, and nothing about an employer beyond public sources.
- An article's pull request still merges only on Andrey's yes.
