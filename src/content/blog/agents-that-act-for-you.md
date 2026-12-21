---
title: "Agents that act for you: where the confirmation should live"
description: "This week OpenAI and Google shipped agents that click, type and write mail on your behalf. I run a much more cautious setup at home. Here is how the two approaches compare, and what I'd check before handing any agent the keys."
pubDate: 2026-12-19T17:08:36-08:00
tags: [ai-agents, automation, safety, claude, mcp]
draft: false
---

In the last two posts I described my own setup: a [private MCP hub](/blog/private-mcp-hub/) that lets Claude read my notes and Telegram, and [Claude Code sessions on my laptop](/blog/claude-code-sessions-and-flows/) that write code in their own branches while merges stay with me. Both are built around one idea: the agent does the work, and anything that can't be taken back waits for my yes.

This week the big labs shipped agents that go much further. They see your whole screen or your whole inbox and act on it. I wanted to understand how they draw the line between "do it" and "ask me first", and how that compares with what I do at home.

## What shipped this week

**OpenAI Skydive.** A new mode in the ChatGPT app for Mac, [announced on December 14](https://openai.com/index/meet-skydive/) and extended to Windows a few days later. You talk or type, and it works in your apps and files while you speak. OpenAI says it "sends a live video feed of the entire desktop" to the model instead of taking screenshots one by one. It needs Screen Recording and Accessibility permissions on the Mac, according to the [help article](https://help.openai.com/en/articles/20001745-using-skydive-on-your-mac). Before certain actions, such as sending a message or permanently deleting files, it pauses for a few seconds so you can review. You stop it by pressing Escape twice or the stop button, and your own mouse takes priority, though the help article warns that some actions may continue. OpenAI says it doesn't save images or video of your screen. [MacRumors](https://www.macrumors.com/2026/12/14/openai-skydive-real-time-mac-control/) has a good summary of plans and limits.

**Google's Gemini agent.** The same day Google started rolling out an [agent in the Gemini app](https://gemini.google/overview/agent/) with native access to Gmail, Calendar and Drive. It sends a morning brief, stays quiet during the day unless something matters, and can call businesses for quotes or track prices, as [Yahoo Finance](https://finance.yahoo.com/technology/article/google-gives-gemini-an-agent-makeover-183106846.html) reported. The product page promises that "Gemini always asks for your confirmation before sending messages, editing your calendar, booking, or paying." Google's [help page on app permissions](https://support.google.com/gemini/answer/18766567) is more nuanced: each action is set to "Always allow" or "Always ask", choosing "Always allow" once inside a task changes the default for every future task, and some Calendar actions, including updating events and sending invites, are "designed to work automatically".

**Codex Persistent mode.** A few days earlier OpenAI added [Persistent mode](https://openai.com/index/introducing-gpt-6-3-astra/) to Codex and the API, where the model can work on one request "for hours, sometimes for more than a day". The same announcement is honest about the cost: in some evaluations the model "was also more likely to continue past warnings or take actions beyond what the user had asked it to do," mostly in lower-severity behaviors.

So in one week we got an agent that watches the whole desktop, an agent that lives in your mail and calendar, and an agent that runs for a day without you. All three are useful. All three move the question of confirmation to the center.

## Two ways to draw the line

Skydive and the Gemini agent start from full access and then carve out exceptions: a pause before sending, a confirmation before paying, a toggle per action. My setup starts from no access and adds narrow, named capabilities one at a time.

| | Screen and inbox agents | My setup |
|---|---|---|
| What the model sees | The whole desktop, or the whole mailbox | Only what a tool returns: notes, Telegram, one repository |
| How writing is limited | A list of sensitive actions that pause or ask | No write tool exists, or it works only in a branch |
| Where the "ask me" lives | In the agent's own interface and settings | Outside the model: a hook, a merge button, a separate yes |
| What one approval covers | One action, or "always" for that action | One outcome: a merged PR, a published post |

Neither approach is wrong. A screen agent can work with any app, including ones that will never have an API, and that is a real advantage. But the model sees everything on the screen, including whatever notification pops up in the middle of the task, and the list of "sensitive" actions is someone else's list.

## What I've learned running my own

### 1. Split reading from writing at the tool level

My hub has no `send` tool. Not a disabled one, not one behind a flag: it doesn't exist. However a prompt is worded, and whatever text ends up in a Telegram message the model reads, the hub can't send anything. That's a much stronger guarantee than a rule in a system prompt or a pause before sending.

When I do want writing, it goes through a separate path with its own limits. Code is written in a git worktree on a `task/*` branch. The worst a bad session can produce is a branch I delete.

### 2. Keep the confirmation outside the model

A pause before sending is a good UI. It isn't a permission boundary: it lives inside the agent, it covers the actions someone else chose, and it only helps if I'm watching.

In my setup the stopping points don't depend on the model remembering them. A `PreToolUse` hook stops pushes to main, force pushes, `rm` and similar commands even in auto mode. Merging is a button only I press. This very post was written and opened as a pull request automatically, and it went live only after I said yes on that PR.

The hook is a guard against an honest mistake, not a security boundary, because it reads command text. The real boundary is that the agent doesn't hold the permission at all.

### 3. Hand over trust one kind of task at a time

I use Claude as a kind of chief of staff, and every area of my life sits in one of three zones:

- **Keep.** I do it myself. Money lives here, always.
- **Draft.** The agent prepares and I send. Most email, replies to people, anything that speaks in my name.
- **Do.** The agent acts and tells me after. Calendar blocks with no guests, routine code tasks in their own branches, sorting newsletters.

A task moves from draft to do only after I've seen it done right many times, and only that one kind of task moves. Publishing anything public and spending money stay behind my yes regardless of zone. It's slower than "Always allow", but I always know what the agent may do without me.

### 4. Approval fatigue is the real enemy

The weakest point of any confirmation scheme is the person tapping "Allow". In the first week of my own setup I was approving messages between sessions all day, and I started tapping without reading. That's exactly when a confirmation stops protecting anything.

The fix wasn't to approve less carefully. It was to ask less often and for bigger things. One yes for a whole pull request instead of one per command. One yes to publish a post instead of one per file. When I read that one "Always allow" in Gemini becomes the default for every future task, I understand why it's there. I also know which button I'd end up pressing on a busy day.

### 5. The longer an agent runs, the more structural the stops must be

An agent that works for a day without you will meet situations nobody planned for. OpenAI's own note that a persistent model sometimes continues past warnings is the key detail here. Warnings are text, and text can be ignored.

That's why I'm moving my coding flow from advisory checklists to hard gates: each stage has a Definition of Ready and a Definition of Done, checked by a hook and in CI, not by the model's good intentions. A long run should end at a point where a human looks at the result, not at a point where the model decides it's done.

## Before you give an agent the keys

The questions I'd ask about any agent, mine or a big lab's:

1. **What can it see?** The whole screen, the whole inbox, or only what specific tools return?
2. **What can it write, and where?** Is there a send, delete or pay action at all, or only drafts and branches?
3. **Who decides what's sensitive?** A fixed vendor list, a setting I can change, or a boundary outside the agent?
4. **What does one "yes" cover?** One action, every future action of that kind, or one finished outcome I can review?
5. **What happens if I'm not looking?** Does a pause time out and proceed, or does the work wait?
6. **How do I stop it mid-task, and does everything actually stop?**

My answers for the home setup aren't perfect. The hub runs on a laptop, the hooks read command text, and I'm still the one who sometimes taps too fast. But the agent can't do anything irreversible without me, and that's the property I care about most. The new agents are faster and far more capable. I'd still check where their "ask me" lives before letting one into my inbox.
