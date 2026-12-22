---
title: "A MacBook as an always-on Claude Code server, with the lid closed"
description: "My personal MacBook runs Claude Code sessions all day with its lid shut. Amphetamine keeps it awake, a small script drives Amphetamine, and a mix of launchd, pmset and Claude routines runs the daily cycle. Here is how it works and the two things that bit me: a macOS permission that disappears after an upgrade, and a stop command that puts the whole server to sleep."
pubDate: 2026-12-22T10:00:00-08:00
tags: [macos, claude-code, automation, launchd, ai-agents]
draft: false
---

In an [earlier post](/blog/claude-code-sessions-and-flows/) I described Claude Code sessions that run on my MacBook and take tasks from a chat on my phone. I skipped one boring question there: how does a laptop with its lid closed stay awake long enough to do any of that?

By default it doesn't. Close the lid of a MacBook with no external display and macOS goes to sleep, and every session on it stops. This post is about the small setup that keeps it awake on a schedule, and about the two mistakes that taught me where its edges are.

## The setup

The laptop sits plugged in, lid closed, with the battery charge limit at 80%. A LaunchAgent starts a tmux session at login, with one window per project, and each window runs Claude Code in Remote Control mode. That part is in the earlier post.

What keeps it awake is Amphetamine, a free menu bar app that holds a power assertion while a "session" is active, and can do that with the display closed. A session can last a fixed time or forever.

For the first few days I started and extended sessions by hand from the menu bar. That works until you're not at the laptop. So the next step was to let Claude do it.

## A script instead of the menu bar

Amphetamine has an AppleScript dictionary: you can ask whether a session is active, how much time is left, start a session with options, and end it. I wrapped that in a shell script with four commands:

```sh
amphetamine.sh status          # active, 2 h 15 min left | inactive
amphetamine.sh start [hours]   # 1 hour by default; does nothing if a session is already running
amphetamine.sh extend [hours]  # add time to the current session
amphetamine.sh stop            # end the session
```

A few choices in it are worth explaining:

- **Every session lets the display sleep.** Nobody looks at a closed screen, so only the system has to stay awake.
- **`start` never replaces a running session.** If one exists, it says so and exits. A scheduled job can then call `start` blindly without cutting a longer session short.
- **`extend` is a new session.** I found no "add time" command in the dictionary, so the script reads the time left, rounds it up to a minute, adds the requested hours and starts a new session for the total.
- **It checks the result outside Amphetamine.** After each command it waits up to five seconds for `pmset -g assertions` to show (or stop showing) Amphetamine's assertion, and fails if the state didn't change. If the app doesn't answer at all, `status` falls back to the same assertion, and `extend` refuses to guess.

The script is what the agents call. They never touch the menu bar.

## The daily cycle

![A weekday on the laptop: wake at 7:55, an 8-hour Amphetamine session from 7:56, a check at 8:00, a question at 15:30, sleep just before 16:00 unless I extend](/blog/mac-lid-closed/weekday.svg)

My first plan was simple: a scheduled Claude routine in the cloud would message a session on the laptop at 8:00 and ask it to start an 8-hour Amphetamine session. It doesn't work, for a reason that's obvious in hindsight. At 8:00 the laptop is asleep, and a sleeping laptop has no session to message.

So the morning is split between two clocks.

1. **7:55, pmset wakes the Mac.** One command sets a repeating wake on weekdays:

   ```sh
   sudo pmset repeat wakeorpoweron MTWRF 07:55:00
   ```

   This was the one step the agent couldn't do: `sudo` asks for a password, and that stays with me. I ran it myself.

2. **7:56, a LaunchAgent starts the session.** A wake with the lid closed is a "dark wake", and a Mac in a dark wake goes back to sleep within a minute or two. That's too short for anything in the cloud to notice and react. A LaunchAgent on the laptop itself runs `amphetamine.sh start 8` one minute after the wake and writes the result to a log. Roughly:

   ```xml
   <key>StartCalendarInterval</key>
   <array>
     <dict><key>Weekday</key><integer>1</integer><key>Hour</key><integer>7</integer><key>Minute</key><integer>56</integer></dict>
     <!-- the same for weekdays 2 to 5 -->
   </array>
   ```

3. **8:00, a routine checks.** The cloud routine is still there, but its job changed. It asks the laptop for the status, starts a session only if none is running, and sends me one line either way. If the local start failed, this is the second chance, and I hear about it.

4. **15:30, a routine asks whether to extend.** I get a question in the chat: extend by 30 minutes? If I say yes, the laptop runs `extend 0.5`.

5. **Just before 16:00, the session ends.** No answer means no extension. The session runs out, and the Mac goes to sleep until the next morning.

The default is the safe one. Nothing keeps the laptop awake unless something asked for it today, and forgetting to answer costs me nothing.

On top of the schedule I have three buttons under every reply in the chat: Start (one hour), Stop and +30 min. They cover the days that don't fit the plan.

## Pitfall 1: a permission that disappears after an upgrade

The first time a session on the laptop ran the script, every AppleScript call hung for the whole timeout and failed with error -1712, which means the reply never came. Amphetamine was running, and the same command worked from my own terminal.

The cause was macOS privacy controls. To send Apple events to another app, a program needs the Automation permission for that app. My terminal had it. tmux, which the sessions run inside, didn't. Normally macOS asks the first time. Here the request came from a background process on a closed laptop, so even if a prompt showed up, nobody was there to click it.

The fix was to make the request from a place where I could see the prompt: I ran the command through `tmux run-shell` while at the laptop, and approved tmux in the dialog. After that the calls took about a second.

What I didn't expect: the permission is tied to the path of the tmux binary, and with Homebrew that path includes the version number, like `.../Cellar/tmux/3.6b/bin/tmux`. After a `brew upgrade` that brings a new tmux, macOS may treat it as a new program with no permission, and the timeouts come back. So the symptom goes into my notes next to its cause, and the script's fallback to `pmset -g assertions` keeps at least `status` honest in the meantime.

## Pitfall 2: "stop" stops more than you think

On a laptop with the lid open, ending an Amphetamine session changes nothing you can see. With the lid closed, it puts the Mac to sleep right away. Every Claude Code session on it stops, including the one that ran the command, and nothing wakes it until the next scheduled wake or until I open the lid.

The session on the laptop caught this before I did. When the chat once passed on my one-word "Stop", it refused to act on it and pointed out that the word could mean stopping a task, a service or Amphetamine, and one of those turns off the server it was running on.

So I changed the protocol. My short words stay short in the chat, but what reaches the laptop is always a full, explicit command, for example "end the Amphetamine session: `amphetamine.sh stop`". The chat rewrites "Stop" or "+30 min" into that form, and the laptop only acts on the explicit version. It's a small rule, and it's the same idea as the rest of my setup: the step that can't be undone from a distance has to be named, not implied.

## What I'd tell someone setting this up

- **Put the first step of the morning on the machine itself.** Anything that has to happen right after a wake can't wait for the cloud.
- **Make the scheduled start idempotent.** Then the local job and the cloud check can both call it, and the second one is only a safety net.
- **Check state outside the app you're driving.** `pmset -g assertions` tells you whether the Mac will really stay awake, whatever the app says or doesn't say.
- **Grant permissions where you can see the prompt,** and write down which binary path they belong to.
- **Treat "stop" on a headless machine as a shutdown.** Ask for it in full.

## What's next

The schedule is new, and the first weekday mornings will show whether the local start and the cloud check agree. The other open item is notifications: I wanted the laptop to push a short alert to my phone when the session is about to end, but the test pushes never reached the phone, so for now the chat question at 15:30 is the only warning.
