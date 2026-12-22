# cxbyte-blog-mcp

A small, **read-only** MCP server for the public blog at https://cxbyte.com. An agent can search the posts and
fetch one by slug. It reads only public site content (`/feed.json` and `/blog/<slug>.md`), holds no credentials,
touches no local files and talks to no other host.

| Tool | Input | Returns |
| --- | --- | --- |
| `search_posts` | `query` (words), optional `limit` (1–20, default 5) | best matches: `slug`, `title`, `url`, `date`, `tags`, `summary`, a short `snippet` |
| `get_post` | `slug` (the last part of the post URL, e.g. `private-mcp-hub`) | `title`, `url`, `date`, `tags` and the post as `markdown` |

Both tools carry the read-only hint. Slugs are checked (`a-z`, `0-9`, `-`) before anything is fetched; a bad slug
or an unknown post is an error result, not a crash.

## Connect a client

The server speaks MCP over stdio. It needs Node 20 or newer.

```sh
git clone https://github.com/cxbyte/cxbyte.github.io
cd cxbyte.github.io/mcp
npm ci
```

Claude Code:

```sh
claude mcp add cxbyte-blog -- node /path/to/cxbyte.github.io/mcp/server.mjs
```

Any other client that reads an `mcpServers` block (Claude Desktop, Cursor, ...):

```json
{
  "mcpServers": {
    "cxbyte-blog": { "command": "node", "args": ["/path/to/cxbyte.github.io/mcp/server.mjs"] }
  }
}
```

`BLOG_ORIGIN` points the server at another copy of the site, for example `BLOG_ORIGIN=http://localhost:4321`
against `npm run preview`. It needs `/feed.json` (added with the full-text feeds, #53) on that site.

## Develop

```sh
npm test    # node:test with a fake site, no network
```

`blog.mjs` holds the logic (search, fetching, slug rules), `server.mjs` the MCP wiring. This folder has its own
`package.json`, so the site build does not depend on it.
