---
title: mcp-hub
tagline: A personal MCP hub in Go
status: Active
stack: [Go, MCP, Cloudflare Tunnel, Cloudflare Access, OAuth, macOS Keychain]
posts:
  - { title: "A private MCP hub on my Mac: how Claude reads my Telegram and Notes", url: /blog/private-mcp-hub/ }
order: 1
---

## The problem

I wanted Claude to see personal data that has no ready-made connector: Telegram, Apple Notes, mail on a non-Gmail provider. The data shouldn't go to any third-party cloud except Claude itself, and Claude should only be able to read it.

## The approach

One small Go server runs on my MacBook and exposes these sources over MCP (Model Context Protocol). Claude connects to it as a single custom connector, and each source shows up as a set of prefixed tools.

- **Reachable without open ports.** Cloudflare Tunnel gives the hub a stable name on my own domain, with no inbound ports on the router.
- **Sign-in through Cloudflare Access.** Claude registers itself as an OAuth client, the policy lets in only me, and the hub verifies the Access signature on every request. Anything without a valid signature gets `404`.
- **Personal data is read-only.** The tools for messages and notes have no send, delete or mark-as-read. Publishing is separate: a few tools keep drafts for DEV Community or publish a LinkedIn post, and each shows a preview first and acts only on a second call that confirms exactly that text.
- **Secrets stay on the Mac.** Passwords in the Keychain, session files with tight permissions, nothing in the repository.
- **Verification codes hidden.** Messages that look like login codes are masked, and only a server setting, not a tool parameter, can reveal them.

## Results

- One connector in Claude for Telegram and Apple Notes, with mail and iMessage ready but turned off.
- A security audit of the whole chain, with most findings closed.
- The first version was Python; it was rewritten in Go against 68 language-agnostic HTTP contract tests, which made the switch uneventful.
