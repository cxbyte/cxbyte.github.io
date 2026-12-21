---
title: "Review is the bottleneck: what Anthropic's 43,000 agents mean for a small setup like mine"
description: "In October Anthropic had about 43,000 agents running at once on its most-used internal agent platform, for about 5,300 people, and its own report estimates an engineer would need over 10 workweeks to read one week of their agents' output. I run a handful of agents at home and see the same problem at a smaller scale. Here is what I take from the numbers, and how I build review into my flows."
pubDate: 2026-12-20T09:47:07-08:00
tags: [ai-agents, automation, claude, sdlc, safety]
draft: false
---

For a long time the question about AI agents was whether they could do the work at all. On December 15 Anthropic published numbers that suggest the question has moved. As I read it, producing work is no longer the limit. Reading it, checking it and deciding what to trust is.

I run a much smaller setup: a few Claude Code sessions on my laptop and a handful of flows that write code and blog posts for me. The same thing happens to me on a small scale, so I read the report closely. Here is what stood out, and what I'm changing because of it.

## What Anthropic measured

On December 15 the Anthropic Institute published [Evidence from scaling agents at Anthropic](https://www.anthropic.com/institute/scaling-agents). A few numbers from it:

- **Scale.** In October 2026 its most-used internal agent platform had about 43,000 agents running at any one time. Anthropic has about 5,300 employees.
- **Growth.** Hours of agent work grew 500-fold, while headcount grew only on trend.
- **Teams.** About three-quarters of agents work in teams of 10 or more.
- **Harder work.** Work that would take a person a week or more went from about 4% of agents' output in March to about 70% in October.
- **Per person.** The median research employee had a daily peak of about 10 agents working at once in October, up from about three in March. For the top 10% it was at least 50, up from seven.

The authors are careful about what this means. They write that the volume of messages and code "almost certainly overstates" how much more productive agents are. That caution matters, because the next numbers are about the cost of all that output.

## The real constraint is reading

The figure that stayed with me: in May 2026, an engineer would have needed over 10 workweeks to read what their agents wrote in one workweek.

Nobody can do that. So either most of the output goes unread, or something other than a person reads it. Anthropic's answer is the second one. Agents now check their own and each other's work, and in October about a third of agents' output tokens went to those checks. In about two of every three sessions, an agent corrected itself.

When agents disagree, the report says they mostly settled questions of fact with evidence and questions of approach with reasoning. That sounds a lot like a good code review.

It isn't free, and it isn't perfect:

- **Volume.** One agent team asked another agent for permission 61,435 times in a single day.
- **Overcaution.** When many agents work together they can become overcautious and apply instructions more widely than intended.
- **Durability.** About 75% of agents' code changes were still largely in place a month later, against 85% of changes made by people.

And under all of it there are hard limits that don't depend on any agent's judgment. Every agent acts under an identity that can be traced. Code runs in sandboxes where administrators can cut off network access. Outbound traffic is blocked by default, and only approved sites are allowed. The authors put it plainly: the work of overseeing agents grows as agent teams get larger, and agents' judgment "is not a substitute for clear policy."

## The same problem, at home scale

I don't have 43,000 agents. But I recognized the shape right away.

Once a few sessions run in parallel, the output arrives faster than I can read it. A pull request, a draft post, a summary of my mail. Each one looks fine at a glance, and a glance is exactly the kind of review that lets mistakes through.

I learned this the hard way when I added gates to my SDLC flow, which I described in [an earlier post](/blog/claude-code-sessions-and-flows/). The first gate run on an existing feature found business rules that no test could ever check and test cases with no test behind them. Every one of those had passed the old chain without a word. The code wasn't the problem. The review was.

So I now think about review the way Anthropic seems to: as something you design into the process, not something you hope happens at the end.

## How I build review into a flow

My flows use three kinds of decisions, the same ones I use for code:

1. **auto.** A mechanical check that blocks on failure: a file must exist, the build must pass, every claim must have a source mark. A shell command that must exit cleanly counts here too.
2. **reviewer.** A separate subagent that didn't write the artifact it reviews.
3. **human.** An approval from me, by name.

The order matters. I prefer an automatic check when one is possible, then a reviewer, and only then my own attention. My attention is the scarcest thing in the system, the same way an engineer's reading time is at Anthropic.

### Reviewers that didn't write the work

The reviewer is the part I'd recommend first. In my article flow, a reviewer is a fresh subagent that gets its prompt, the items to check and the paths of the files. It never sees the conversation that wrote the draft, so it can't inherit the author's assumptions.

This post went through exactly that. It is the first real run of the article flow. Before any prose was written, a fresh source-checker went through the 24 claims the post planned to make and checked each one against its source. It found none overstated. A couple more facts about the run itself were added later and checked in the next round. Then a second reviewer read the finished draft for facts, tone and length. Their answers sit in the run's folder next to the topic, the sources and a state file.

### Humans only where it can't be undone

I don't want to approve every step. The report's example of one agent team asking for permission 61,435 times in a day, turning simple commands into paperwork, shows what happens when approval becomes the default instead of the exception.

So in the article flow, my approval blocks only the steps that matter. Anything public, paid or irreversible gets a blocking human check right before it. For this post that means merging the pull request, which publishes it, and each crosspost to LinkedIn and dev.to. Apart from picking the topic, everything else runs without me.

That's the same idea as in [my post about agents that act for you](/blog/agents-that-act-for-you/): the "ask me first" should sit outside the model, as structural limits like missing write tools and a merge button that only a person presses, with hooks as a guard against honest mistakes. It shouldn't depend on the model remembering to ask.

### A record instead of my memory

Each article run keeps a `state.yaml` that records every check result with one line of evidence. When I come back to a run a day later, I won't need to reread the work. I'll read the record: which checks passed, who checked them, and what's still waiting for me.

## Checks are starting to travel between tools

One more piece of news from the same week. On December 16 Vercel shipped [Agent Plugins 1.1](https://vercel.com/changelog/agent-plugins-1-1-brings-portable-hooks-to-agents), which lets a plugin package hooks that can allow or deny a pending tool call. It works across clients including Codex, GitHub Copilot, Google Antigravity, Grok Build and Kiro. Hooks get a portable description of the operation, such as `file.modify`, so one handler can work across tools that name their edit commands differently.

To me that's the right direction. If review and approval live in hooks and gates rather than in one product's settings, they can follow the work from tool to tool.

## What I take from it

- **Plan for reading, not just writing.** If agents produce more than you can read, decide in advance who or what reads it.
- **Let agents check agents, but separately.** A reviewer that didn't write the work catches what the author can't see.
- **Spend human attention on the irreversible.** Approvals everywhere turn into noise. Approvals before publishing, paying or deleting are worth it.
- **Keep hard limits outside the model.** Sandboxes, missing write tools and blocking gates hold even when an agent's judgment doesn't.

Anthropic's report is about a company with tens of thousands of agents. But the lesson scales down well. The moment you run more than one agent, review becomes the work.
