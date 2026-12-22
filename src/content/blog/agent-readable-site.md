---
title: "Making my blog easy for AI agents to read: llms.txt, Markdown, JSON-LD, full feeds and an MCP server"
description: "My earlier posts were about letting Claude read my private data. This one goes the other way: making my public site easy for an agent to read. In one day the blog got an llms.txt, a Markdown copy of every post, JSON-LD, full-text RSS and JSON Feed, and a small read-only MCP server. Here is what each piece does, how they share one source, and the checks that keep them honest."
pubDate: 2026-12-22T10:45:00-08:00
tags: [mcp, ai-agents, astro, llms-txt, json-ld]
draft: false
---

My [first post](/blog/private-mcp-hub/) here was about a private MCP hub that lets Claude read my Telegram and Notes. That's data going from me to an agent. This post goes the other way: how my public site became easy for an agent to read.

A lot of reading now happens through an assistant. Someone asks Claude to summarize a post, compare two articles, or find where an author wrote about some topic. The assistant fetches the page and gets everything a browser gets: the header, the menu, the footer, styles and the markup around highlighted code. The article is in there somewhere, but the agent pays for all of it in tokens and has to guess where the post starts and ends, who wrote it and when.

On one day, December 22, the blog got five additions that fix that. Each was a small issue and a pull request under one epic:

- **`/llms.txt`**, a short map of the site for language models.
- **A Markdown copy of every post**, at `/blog/<slug>.md`.
- **JSON-LD** on every page: who wrote the post and when.
- **Full-text feeds**: RSS with the whole post, and a new JSON Feed at `/feed.json`.
- **A read-only MCP server** for the blog, with two tools: `search_posts` and `get_post`.

A human visitor sees one change: a "Markdown version" link under each post.

## One source, six ways to read it

![One Markdown file per post is built into the HTML page with JSON-LD, a Markdown copy, llms.txt, RSS and JSON Feed; the MCP server reads the JSON Feed and the Markdown copies](/blog/agent-readable-site/one-source.svg)

The site is built with Astro, and each post is one Markdown file in a content collection. The rule I set for every new format was that it must come from that same file at build time. Nothing is written by hand, so nothing can fall out of date when I fix a typo or add a post.

In Astro that's easy: a file like `src/pages/llms.txt.ts` is an endpoint that returns a `Response`, and in a static build it runs once and writes a file. All the endpoints call the same `getPosts()` that the blog pages use, which also leaves drafts out.

## llms.txt: a map of the site

[llms.txt](https://llmstxt.org) is a proposal for a Markdown file at the root of a site: the site's name as a heading, a one-line summary, then sections of links with a short note on each. It's meant for a model that has a small budget and wants to know where to look first.

Mine has four sections: About (with the CV and profile links), Blog, Projects and Feeds. Each post gets one line with its title, the first sentence of its description, the date and a link to its Markdown copy:

```md
## Blog

- [A private MCP hub on my Mac: how Claude reads my Telegram and Notes](https://cxbyte.com/blog/private-mcp-hub/): A small Go server on my MacBook gives Claude read-only access to Telegram and Apple Notes through one custom connector, behind Cloudflare Tunnel and Cloudflare Access. (2026-12-19) · [Markdown](https://cxbyte.com/blog/private-mcp-hub.md)
```

To be honest about it: llms.txt is a proposal, not a standard, and I don't know which agents look for it today. It costs one small file, it's generated, and it doubles as a plain index of the site.

## A Markdown copy of every post

Every post now also exists as `/blog/<slug>.md`, served as `text/markdown`. The body is the post's own Markdown, unchanged. The front matter is replaced by a short header, because fields like `draft` mean nothing to a reader:

```md
# A private MCP hub on my Mac: how Claude reads my Telegram and Notes

Published: 2026-12-19
Tags: mcp, go, cloudflare, security, claude
HTML: https://cxbyte.com/blog/private-mcp-hub/
```

An agent can find the copy in two ways. The HTML page has `<link rel="alternate" type="text/markdown" href="/blog/<slug>.md">` in its head, and there is the visible link under the post. For an agent, the Markdown copy is the post without any of the page around it. Code blocks stay code blocks, and links stay links.

## JSON-LD: who wrote it and when

Search engines have read [schema.org](https://schema.org) data for years, and an agent can use the same thing to answer "who wrote this, and when" without guessing from the page. Every post now carries an `Article` block: headline, description, publish and update dates, canonical URL, image and keywords from the tags.

The author is a separate `Person` block with a stable id, `https://cxbyte.com/#person`. It appears on the home page, the About page and every post, and each `Article` points at it by that id. So every post points at one author record instead of repeating a name on each page.

The `Person` block holds only what the site already shows: my name, the job title, and my LinkedIn and GitHub profiles. No email and no phone.

One detail is easy to miss. JSON-LD sits inside a `<script>` tag, so a title that contains `</script>` would close the tag early. The helper escapes every `<`:

```ts
export const ldScript = (data: unknown) => JSON.stringify(data).replace(/</g, '\\u003c');
```

## Full-text feeds

Until this change the RSS feed had only each post's description. A feed reader, or an agent, had to follow the link and scrape the page to get the text.

Now `/rss.xml` carries the whole post as `<content:encoded>`, and there's a second feed, `/feed.json`, in [JSON Feed 1.1](https://jsonfeed.org/version/1.1). It has the same full text as `content_html`, plus the summary, dates and tags. An agent gets every post with one request and one `JSON.parse`.

Each post is rendered to HTML with Astro's container API, and both feeds take the text from the same function. There was one thing to fix on the way: links on the site are relative, like `/blog/private-mcp-hub/`, and a relative link means nothing inside a feed reader. So they're made absolute:

```ts
export const absolutize = (html: string) =>
  html.replace(/\b(href|src)="\/(?!\/)/g, `$1="${SITE.url}/`);
```

The `(?!\/)` keeps protocol-relative links like `//example.com` as they are.

## An MCP server for the blog

The last piece lets an agent use the blog with tools instead of fetching pages. It's a small stdio MCP server in the `mcp/` folder of the site's repository, with its own `package.json`, so the site build doesn't depend on it.

| Tool | Input | Returns |
| --- | --- | --- |
| `search_posts` | `query`, optional `limit` (1 to 20, default 5) | best matches with slug, title, URL, date, tags, summary and a short snippet |
| `get_post` | `slug`, the last part of the post URL | title, URL, date, tags and the post as Markdown |

It has no database and no index of its own. `search_posts` reads `/feed.json` and ranks posts by where each word appears: in the title it counts 5, in a tag 3, in the summary 2, and in the text 1. `get_post` returns the site's own `/blog/<slug>.md`, and falls back to the text from the feed if that file is missing. So the server builds on the pieces above.

It's quite different from my [private hub](/blog/private-mcp-hub/). That one guards personal data, so it sits behind Cloudflare Access and checks a signed token on every request. This one serves only what is already public, so there's nothing to sign in to. It runs on the reader's own machine and fetches the public site. The care goes the other way here: the server must not do anything a reader wouldn't expect.

- **It reads only the site.** Every URL is checked against the configured origin (`https://cxbyte.com` by default), and redirects are refused, so a redirect can't send it to another host.
- **The slug is checked before any request.** Only lowercase letters, digits and hyphens get through.
- **It has limits.** A 10-second timeout and a 2 MB cap on each response.
- **Both tools are marked read-only** with the MCP `readOnlyHint` annotation.
- **Errors are results, not crashes.** A bad slug or an unknown post comes back as an error message the agent can read.

Connecting it to Claude Code takes one command after `npm ci` in the folder:

```sh
claude mcp add cxbyte-blog -- node /path/to/cxbyte.github.io/mcp/server.mjs
```

Any client that reads an `mcpServers` block, like Claude Desktop or Cursor, takes the same `node .../server.mjs` command. The tests run against a fake site with no network: ten of them, including a full round trip through the MCP protocol with an in-memory client.

## Checks keep it honest

A generated file can still break quietly: a template change drops a post from llms.txt, or a refactor puts relative links back into the feed. So each format got a check that runs in CI after the build and fails it:

- **`check:llms`**: llms.txt exists, has the About, Projects and CV links, and lists every published post. Every post has its `.md` copy with no front matter, and the page links to it.
- **`check:jsonld`**: every post has an `Article` with the required fields and a canonical URL, and its author points at the `Person` id. Home and About carry the `Person`.
- **`check:feeds`**: both feeds list every published post with the full text, not just the description, with no relative links, and `feed.json` is valid JSON Feed 1.1.

The llms and feed checks were tested by breaking what they guard: removing one post's line from llms.txt, or the full text from a feed, and watching the check fail.

## How it was built

The five pieces were five issues under one epic, and each became a pull request written by a Claude Code session on my laptop, the setup from [this post](/blog/claude-code-sessions-and-flows/). CI built the site and ran the checks on every PR, and each one was merged after I said so in the chat. That is why the whole set fit into one day: each step was small, and each one could be checked on its own.

## What's next

One item from the same list is still open: an audio version of each post. I'd also like to know which agents actually ask for `llms.txt` and the `.md` copies, and that needs the analytics I haven't turned on yet.

And if you'd rather read this post without the page around it, it's at [/blog/agent-readable-site.md](/blog/agent-readable-site.md).
