---
title: "mcp-hub: one read-only connector for my personal data"
description: How a small Go server on my Mac gives Claude read-only access to Telegram and Apple Notes behind Cloudflare Access, with no open ports and no secrets outside the laptop.
pubDate: 2026-12-23T11:00:00-08:00 # Pacific time
project: mcp-hub
role: Solo project, built with Claude Code
stack: [Go, MCP, Cloudflare Tunnel, Cloudflare Access, OAuth, macOS Keychain]
links:
  - { title: "mcp-hub project page", url: /projects/mcp-hub/ }
  - { title: "A private MCP hub on my Mac: the full write-up with the Cloudflare setup", url: /blog/private-mcp-hub/ }
order: 1
draft: false
---

## Problem

I wanted Claude to read personal data that has no ready-made connector: Telegram chats and Apple Notes, with mail on a non-Gmail provider next. Three rules came with it:

- **No new cloud.** The data goes to Claude and nowhere else: no third-party sync service, no VPS holding my Telegram session.
- **Read only.** The model may make a mistake or meet a harmful instruction inside someone else's message. Whatever happens, it must not be able to send, delete or mark anything as read.
- **Nothing open on my network.** No inbound ports on the router or the Mac, and no secret that works on its own if it leaks.

## How it works

![Diagram: Claude connects through Cloudflare Access and a named tunnel to mcp-hub on the Mac, which checks the Access signature and serves read-only Telegram and Apple Notes tools; secrets stay on the Mac](./mcp-hub/diagram.svg)

Claude has one custom connector that points at a hostname on my domain. Cloudflare Access sits in front of it: without my sign-in a request gets `401` and never leaves Cloudflare. With a valid sign-in, Cloudflare passes the request into a named tunnel and attaches a signed JWT. cloudflared on the Mac holds only outbound connections and hands the request to the hub on `127.0.0.1`. The hub checks the signature, runs the tool and returns only its result.

## Approach

Each decision was made against a concrete alternative.

- **My own Mac, not a VPS.** Apple Notes and iMessage exist only on the Mac, and a Telegram session or a mail password is safer on my laptop than on a rented server.
- **Cloudflare Tunnel, not port forwarding or ngrok.** A stable name on my own domain, TLS, a free plan, and no inbound ports anywhere. The trade-off is deliberate: Cloudflare terminates TLS and sees the requests.
- **Cloudflare Access, not my own OAuth server.** Claude registers itself as an OAuth client, the sign-in uses PKCE, and the policy lets in only me. The hub stores no passwords or sessions of its own.
- **A second gate in the hub.** The hub verifies the Access JWT on every request (signature, audience, expiry, host) and answers `404` to anything else. If the tunnel or DNS is ever misconfigured, the data stays closed.
- **Read-only by construction.** The code has no write operation at all, every tool carries `readOnlyHint: true`, and a call returns at most a hundred records. The mail connector opens folders with `EXAMINE` and fetches with `BODY.PEEK`, so reading never marks a message as read.
- **Dangerous switches live on the server.** Messages that look like login codes are masked, and only a server setting can show them. A tool parameter could be talked into by a message in a chat; a setting on the Mac cannot.
- **One endpoint for every source.** Tools differ by prefix (`telegram_*`, `notes_*`). A disabled connector is never started, and a config error stops the hub at startup instead of opening everything.
- **Audit first, then fix.** Once the first version worked, with a secret token in each URL, I had Claude audit the whole chain from the accounts down to the files on disk. The weakest part was the token in the URL, so authorization moved to Access and the token routes were removed.
- **A rewrite behind a contract.** The first version was Python. Before moving to Go, I wrote 68 HTTP contract tests that don't know the implementation language and ran them against both versions.

## Result

- **One connector, two sources.** Claude reads Telegram and Apple Notes through a single connector. Mail and iMessage connectors are written but turned off; iMessage would need Full Disk Access, and I decided against it.
- **No secret in a URL.** The old per-connector tokens were turned off and rotated. Getting in now takes my sign-in, about once a week.
- **Most audit findings closed.** Secrets moved to the macOS Keychain or files with mode 600, code masking became a server setting, and the hub got limits and a read log that records which tool ran and when, without content or tokens.
- **A quiet rewrite.** The Go version passed the same 68 contract tests as the Python one and replaced a virtual environment with one static binary.
- **Known weak spots.** The hub and the tunnel restart 10 seconds after a crash, but a sleeping laptop or a macOS permission dialog still takes the connector offline until I notice.

The main lesson: read-only code closes one door, but the serious risks sat around the hub, in the accounts, on the disk and in the data the model reads.
