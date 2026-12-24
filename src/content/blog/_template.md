---
title: Post title
description: One or two sentences for the blog list, RSS and link previews.
pubDate: 2026-12-19T09:00:00-08:00 # Pacific time; a plain date (2026-12-19) shows no time
tags: [go, mcp]
draft: true
---

Copy this file to `src/content/blog/<slug>.md`, write the post in Markdown,
and set `draft: false` to publish it.

## A section

Some text with `inline code`.

```go
package main

func main() {}
```

CI checks the syntax of the code blocks (`npm run check:code`). Only for a snippet that is
incomplete on purpose, put this comment on the line right before its fence:

<!-- code-check: skip -->
```json
{ "servers": { ... } }
```
