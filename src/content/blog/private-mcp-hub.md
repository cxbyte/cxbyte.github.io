---
title: "A private MCP hub on my Mac: how Claude reads my Telegram and Notes"
description: "A small Go server on my MacBook gives Claude read-only access to Telegram and Apple Notes through one custom connector, behind Cloudflare Tunnel and Cloudflare Access. Here is the data flow, the security audit, and a step-by-step Cloudflare setup."
pubDate: 2026-12-19T15:02:42-08:00
tags: [mcp, go, cloudflare, security, claude]
draft: false
---

I wanted Claude to see personal data that has no ready-made connector: Telegram, Apple Notes, my mail on a non-Gmail provider. The answer turned out to be one small server on my MacBook. It exposes that data over MCP (Model Context Protocol), and Claude connects to it as an ordinary custom connector.

The main requirement was simple: the data goes to no third-party cloud except Claude itself, and Claude can only read it. Below is how a request travels from Claude to Telegram or Notes and back, and why each piece is built the way it is.

## The big picture

![Request flow from Claude through Cloudflare Access, cloudflared and mcp-hub to the Telegram and Notes connectors](/blog/mcp-hub/architecture.svg)

A request goes top to bottom: Claude, Cloudflare Access, the tunnel, the hub, and one of the connectors. Two places decide whether it goes further. First, Cloudflare Access: without my sign-in, a request never leaves Cloudflare. Then the hub checks the signature that Access adds to every request, so anything that reaches the tunnel around Access still gets the same `404`.

## The path of one request

![Sequence of one telegram_read_chat call: a 401 and sign-in without a token, then a signed request through the hub to Telegram and back](/blog/mcp-hub/request-sequence.svg)

Take one call: Claude asks for the latest messages in a chat. If I haven't signed in yet, or access has expired, Cloudflare answers `401` with a sign-in link. I sign in once, and Claude gets an Access token that it refreshes on its own. With a valid token, Cloudflare passes the request into the tunnel and attaches a signed JWT. The hub checks the signature, the connector reads the history from Telegram, hides verification codes, and sends the result back the same way.

## The pieces

The whole system has four links: Claude in the cloud, Cloudflare, the hub on my Mac, and the data sources.

| Piece | Runs on | What it does |
| --- | --- | --- |
| Claude | Anthropic's cloud | The MCP client. One custom connector for all sources, signing in with OAuth through Cloudflare Access. |
| Cloudflare and a named tunnel | Cloudflare | A public hostname like `mcp.example.com`, TLS, and Cloudflare Access: without the owner's sign-in, nothing goes into the tunnel. |
| cloudflared | Mac | Keeps outbound connections to Cloudflare and forwards requests to the hub on localhost. No inbound port is open on the Mac. |
| mcp-hub in Go | Mac | The official MCP Go SDK, stateless Streamable HTTP, plain JSON responses. Checks the Access JWT and serves the tools of every connector on one endpoint. |
| Connectors | inside the hub | Telegram and Apple Notes, with tool prefixes `telegram_*` and `notes_*`. Mail and iMessage connectors are written but turned off. All of them only read. |

The connectors work differently, but they share one rule: there is no write operation anywhere in the code.

- **Telegram** talks MTProto through the [gotd/td](https://github.com/gotd/td) library with its own session. The code can list chats, read history and search. It cannot send, mark as read or delete.
- **Apple Notes** is read through AppleScript (`osascript`). User input is passed as arguments rather than pasted into the script text, so it can't smuggle in a command. Locked notes and Recently Deleted are skipped.
- **Mail** is read over IMAP: folders are opened with `EXAMINE` and messages fetched with `BODY.PEEK`, so they aren't even marked as read. This connector is off for now.
- **iMessage** opens `chat.db` read-only. It needs Full Disk Access, so I've turned it off.

Every tool carries the `readOnlyHint: true` annotation, and each call returns at most a hundred records.

## Security: what each link can see

Raw data doesn't leave the Mac until a tool returns its result, and only that result goes out.

- **Sign-in through Cloudflare Access.** A self-hosted Access application with Managed OAuth sits in front of the hub. Claude registers itself as a client (dynamic client registration) with the redirect URI `https://claude.ai/api/mcp/auth_callback`, the sign-in uses PKCE, and the policy lets in only my email. The Access token is short-lived, and access without signing in again lasts a week.
- **The hub checks the Access signature.** Cloudflare adds a `Cf-Access-Jwt-Assertion` header to the request. The hub verifies its signature against the Access team keys, along with the audience, expiry and host. Without a valid JWT, every path gets the same `404 Not found`, even if someone reaches the tunnel around Access.
- **No more tokens in the URL.** Each connector used to have its own secret path like `https://mcp.example.com/<connector>/<token>/mcp`. Those routes are now turned off in the config and answer `404`, and the old tokens have been rotated.
- **One endpoint for all sources.** There is one connector in Claude, and tools differ by prefix. The list of enabled connectors lives in the config: a disabled connector is never started, and a config error stops the hub at startup instead of opening everything.
- **A read log without secrets.** The hub records which tool was called and when, without tokens or message content. That's how I'd notice someone reading my data without me.
- **Secrets stay on the Mac.** Connector passwords live in the Keychain; the Telegram session and tunnel credentials live in `~/.config/mcp-hub/` with mode 600. Nothing goes into the repository.
- **Verification codes are hidden.** If a message contains a word like "code" or "verification" and a 4 to 8 digit number, the hub replaces its text with a placeholder, and search skips such messages. Telegram's service chat with login codes is excluded entirely. Only a server setting can show the original, not a parameter the model chooses, so a message in a chat can't talk Claude into fetching a code.

I accepted one trade-off on purpose: Cloudflare terminates TLS on its side, sees the requests and decides who gets in. In return, the Mac opens no inbound port, and the hub listens only on `127.0.0.1`.

## A security audit

Once the scheme worked, still with tokens in the URL, I asked Claude to audit it: walk every link from the Claude account down to the files on disk, and assess what an attacker would get at each point. The audit only read settings and changed nothing. Here is what's worth taking away if you're building a similar hub.

**Threat model.** The hub only reads, so the worst case isn't "someone writes as me". It's "someone reads all my chats or all my notes". One token opened one source completely. So everything a token or the data itself could leak through needs protecting: accounts, the tunnel, DNS, logs, the laptop and the model itself.

The risks it found, from most to least important:

- **Accounts matter more than the server.** If remote agent sessions run on the Mac, such as Claude Code with remote control, then taking over the Claude account, or the email used to sign in to it, gives access to the computer itself, and with it every session and secret. The fix: passkeys or a hardware second factor on those accounts.
- **Prompt injection through data.** Anyone can write to me on Telegram. If a tool has a flag that reveals hidden content (in my case `include_codes` for verification codes), a message in a chat can talk the model into turning it on. Lesson: dangerous switches belong in server settings, not in parameters the model picks.
- **Disk encryption.** The Telegram session file gives full access to the account. From a stolen laptop without FileVault, it can simply be copied.
- **Old sessions.** While I was trying different Telegram libraries, their sessions piled up on disk. Each one is a separate full login to the account, so the unneeded ones should be ended in Telegram under Devices.
- **Tokens in other programs' logs.** The hub itself kept no request log, but a token in the URL path could end up in the logs of neighbouring programs, such as the tunnel. Those logs need cleaning, and any token found there needs rotating.
- **An endpoint open to the whole internet.** The token protected it, but a second layer helps: a Cloudflare rule that lets in only Anthropic's addresses.
- **DNS and the registrar.** Whoever takes over DNS can point Claude's requests, tokens included, at their own server. Both the registrar and Cloudflare need 2FA and a domain lock.
- **No read log.** Without one, a leaked token goes unnoticed. The log should record what was read, without tokens or content.

There were small things too: server timeouts, pinned dependency versions, the firewall turned on, every token in the Keychain rather than a file. The audit confirmed the good parts as well: the hub listened only on localhost, there were no paths without a token, and no tokens in git or shell history.

My main takeaway: "read-only" in code closes one door, but it doesn't make the system safe. The most serious risks weren't in the hub but around it: in the accounts, on the disk, and in the data the model reads. I've already made most of the fixes: moved tokens to the Keychain, made showing codes a server setting, added limits and the read log, and turned off unused connectors. Then I removed tokens from the URL altogether, which is the next section.

## From a token in the URL to Cloudflare Access

The secret token in the URL path was the weakest part of the scheme. It lands in other programs' logs, in screenshots and in browser history, and there's no way to notice a leak. Meanwhile, Claude can connect a custom connector over OAuth, and Cloudflare Access on the free Zero Trust plan can act as the OAuth server itself. So I moved authorization where it belongs.

The migration went step by step:

1. **A pilot on one connector.** I set up a separate Access hostname for Notes only, while the old token-based connectors kept working. Claude went through the sign-in, and Notes answered.
2. **Signature checks in the hub.** The hub learned to verify the JWT that Access attaches to every request. After that, the token could come out of the Notes URL.
3. **One connector for everything.** Instead of a connector per source, the hub serves all tools on one endpoint, with `telegram_*` and `notes_*` prefixes.
4. **The final hostname.** The connector moved to the root of the subdomain, token routes were turned off, temporary hostnames removed, and the WAF rule that allowed only Anthropic's addresses was no longer needed: Access took over its job.

What I learned:

- **One dot in the redirect URI.** The allowed redirect URI accidentally had a trailing dot, and client registration failed. Claude only said it couldn't register; a direct registration request from the laptop showed the cause.
- **Other people's bug reports aren't always about you.** A public tracker has reports that claude.ai can't connect to Managed OAuth in Access. The web app connected for me as soon as I fixed the redirect URI.
- **You don't need cert.pem on the Mac.** The tunnel's DNS record can be created in the Cloudflare dashboard, so a file with rights over the whole account doesn't sit on the laptop.
- **Keep the check in the hub.** Access would do the job alone, but if the tunnel or DNS is ever misconfigured, the hub still answers `404` to anything without an Access signature.

## Cloudflare setup, step by step

If you want to repeat this, here's what to do on the Cloudflare side. Starting point: the domain is already on Cloudflare, cloudflared runs a named tunnel on the Mac, and the hub listens on `127.0.0.1`. Below, `mcp.example.com` and `<team>` stand for your hostname and team name.

Order matters: create the Access application first, then add the hostname to the tunnel. Otherwise the hostname is open without protection for a while.

### Part 1. Zero Trust

1. **Team.** In dash.cloudflare.com, open Zero Trust and pick a team name; it becomes `<team>.cloudflareaccess.com`. The Free plan costs nothing and covers 50 users, but Cloudflare may ask for a payment method even for it.
2. **Login method.** Under Settings → Authentication → Login methods, check that One-time PIN is there: a code arrives by email, and that's enough.
3. **Application.** Access controls → Applications → Add an application → Self-hosted. Set the public hostname to `mcp.example.com` and leave the path empty.
4. **Policy.** Action Allow, Include → Emails, and only your address.
5. **Managed OAuth.** In the application's advanced settings, turn on Managed OAuth and dynamic client registration. Under Allowed redirect URIs, enter exactly `https://claude.ai/api/mcp/auth_callback`, with no extra characters. You don't need localhost, loopback or device authorization sign-ins, so turn them off.
6. **Lifetimes.** The access token lifetime can stay at 15 minutes. The grant session duration sets how often you sign in again; mine is a week.
7. **Values for the hub.** Note the Application Audience (AUD) tag and the team domain. They aren't secrets, but keep them out of articles and screenshots.

### Part 2. Domain and tunnel

1. **A single-level hostname.** Free Universal SSL covers only `*.example.com`, so a hostname like `notes.mcp.example.com` won't open without a paid certificate.
2. **DNS record in the dashboard.** DNS → Records → Add record: type CNAME, name `mcp`, target `<tunnel-id>.cfargotunnel.com`, proxied. The `cloudflared tunnel route dns` command needs `cert.pem` with rights over the whole account; a record made in the dashboard doesn't.
3. **Tunnel ingress.** In the cloudflared config, before the final `http_status:404` rule, add `hostname: mcp.example.com` with `service: http://127.0.0.1:<port>` and restart cloudflared.
4. **Check.** A request to `https://mcp.example.com` without signing in should get a `401` from Cloudflare with a `WWW-Authenticate` header that contains `resource_metadata`.

### Part 3. The hub and Claude

1. **Hub.** Add the team domain, the AUD tag and the allowed host to the hub config, and turn off token routes. The hub fetches the signing keys from `https://<team>.cloudflareaccess.com/cdn-cgi/access/certs`.
2. **Connector.** In Claude, add a custom connector with the URL `https://mcp.example.com` and leave the OAuth fields empty: Claude registers itself. After Connect, a Cloudflare window opens, you enter the code from your email, and you're back in Claude.

Where it's easy to go wrong:

- **A dot in the redirect URI.** One extra character in the redirect URI gives `invalid_redirect_uri` at registration, and Claude only says it couldn't register.
- **A WAF rule on the same hostname.** The Cloudflare sign-in page opens on the application's own hostname (`/cdn-cgi/access/...`), so a rule that allows only Anthropic's addresses blocks your browser. If you had such a rule, add the hostname to Access first and only then turn the rule off.
- **The signature check in the hub is mandatory.** Without it, anyone who reaches the tunnel around Access gets the data, so the hub must answer `404` to anything without a valid JWT.

## What can break

The hub and the tunnel live in a tmux session that a LaunchAgent starts at login. Each process runs in a loop and restarts 10 seconds after a crash.

| What happened | What Claude sees | How it recovers |
| --- | --- | --- |
| The hub crashed | an error from the tunnel | the loop restarts it in 10 s |
| The tunnel dropped | an error on Cloudflare's side | cloudflared reconnects on its own |
| The Mac is asleep or off | the connector is unavailable | after wake-up or login |
| The binary was rebuilt | the hub waits | macOS asks again for Keychain or Notes access; click Allow |
| The Telegram session expired | errors from Telegram tools | sign in again with `mcp-hub telegram-login` |
| Notes is slow | a 90 s timeout error | retry the request |
| Access expired | a request to sign in again | go through the Cloudflare sign-in, about once a week |

In practice, the most common cause of downtime is boring: the laptop fell asleep, or macOS is waiting for a click in a system dialog. There's no built-in health check yet. The manual one: without signing in, Cloudflare answers `401`; after signing in, you get the normal tool list.

## Why it's built this way

Every decision was made against a specific alternative.

- **My own Mac, not a VPS.** Apple Notes and iMessage live only on the Mac, and I'd rather not put a Telegram session and a mail password on someone else's server.
- **Cloudflare Tunnel, not port forwarding or ngrok.** No inbound ports on the router, a stable name on my own domain, a free plan.
- **One hub for all sources.** One process, one tunnel, one set of rules. A new source is new prefixed tools in the same connector, not a new server.
- **Cloudflare Access, not my own OAuth server.** Sign-in, access policy and token issuing already come with the free Zero Trust plan. The hub only checks a signature, and it has no code that stores user passwords or sessions.
- **Read-only.** The model can make a mistake or run into a harmful instruction inside someone else's message. If the code has no send, the worst that happens is that the model reads something.
- **Python first, then Go.** The first version was in Python. Before the rewrite, I wrote 68 HTTP contract tests that know nothing about the implementation language, and I run them against both versions. The switch went without surprises: one static binary instead of a virtual environment.

Next on the list is a health check that alerts me when the hub or the tunnel stops answering.

In the next post: how I drive Claude Code sessions on the same laptop from Claude, and the gated SDLC flow they follow.
