# Remote blog MCP endpoint (Cloudflare Worker)

Read-only MCP over HTTP for the public blog: `search_posts` and `get_post`, the same two tools as the stdio server
in `../mcp`. Design: epic #64 (`decisions/designs/cxbyte.github.io-64-blog-mcp-endpoint.md` in cxbyte/avatar).

- Transport: MCP Streamable HTTP, stateless, JSON replies. `POST /mcp`; `GET` gives 405, other paths 404.
- Data: only `https://cxbyte.com/feed.json` and `/blog/<slug>.md`; the feed is cached for five minutes.
- Limits: body 16 KB, `query` 200 characters, `limit` 20, slug `^[a-z0-9][a-z0-9-]{0,99}$`, reply 1 MB, fetch timeout
  10 s, redirects refused. No secrets, no bindings, no storage, no logging of requests.
- Code: `worker.mjs` (handler, imports `../mcp/blog.mjs`), `wrangler.toml` (no vars, no route yet).

```bash
npm test --prefix worker     # fake site, no network, no dependencies
```

**Deploy (#67).** Only by hand: Actions → "Deploy blog MCP Worker" → Run workflow → type `deploy`
(`.github/workflows/deploy-worker.yml`, `workflow_dispatch` only). It runs the tests, then `wrangler deploy` with the
repository secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`, then checks `tools/list` at
`https://blog-mcp.cxbyte.com/mcp`. The host comes from `routes` in `wrangler.toml` (a Workers custom domain).
Step by step for Andrey (token permissions, where the secrets go, the rate-limit rule, rollback): [DEPLOY.md](DEPLOY.md).
