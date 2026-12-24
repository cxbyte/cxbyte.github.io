# Remote blog MCP endpoint (Cloudflare Worker)

Read-only MCP over HTTP for the public blog: `search_posts` and `get_post`, the same two tools as the stdio server
in `../mcp`. Design: epic #64 (`decisions/designs/cxbyte.github.io-64-blog-mcp-endpoint.md` in cxbyte/avatar).

- Transport: MCP Streamable HTTP, stateless, JSON replies. `POST /mcp`; `GET` gives 405, other paths 404.
- Data: only `https://cxbyte.com/feed.json` and `/blog/<slug>.md`; the feed is cached for five minutes.
- Limits: body 16 KB, `query` 200 characters, `limit` 20, slug `^[a-z0-9][a-z0-9-]{0,99}$`, reply 1 MB, fetch timeout
  10 s, redirects refused. No secrets, no bindings, no storage, no logging of requests.
- Code: `handler.mjs` (the endpoint, imports `../mcp/blog.mjs`), `worker.mjs` (the entry point; only a default export,
  or Cloudflare's runtime refuses to start it), `wrangler.toml` (no vars).

```bash
npm test --prefix worker       # fake site, no network, no dependencies
npm ci --prefix worker && npm run check --prefix worker  # the Worker in Cloudflare's runtime on localhost: see "Check"
```

**Check (#69).** `check-endpoint.mjs` calls `tools/list`, `search_posts` and `get_post`, and fails if there is no answer,
a tool fails, or the endpoint lists anything but those two read-only tools. `.github/workflows/blog-mcp-check.yml` runs it
on every PR that touches `worker/` or `mcp/`, and every day against
`https://blog-mcp.cxbyte.com/mcp`. On a PR it starts `worker.mjs` in workerd, the runtime Cloudflare runs, with a fake site
behind it: Node accepts things workerd refuses. That needs `miniflare`, the only package here and only for this check; it
is pinned to the version inside the `wrangler` that `deploy-worker.yml` pins, so change the two together.
A red daily run is the alarm; GitHub mails it. Until the first deploy (#67) the host
does not exist and the daily run says so in a notice; after a successful deploy run, a missing host is a failure too.
By hand: Actions → "Blog MCP check" → Run workflow. If the endpoint is taken down on purpose, disable that workflow there.

**Deploy (#67).** Only by hand: Actions → "Deploy blog MCP Worker" → Run workflow → type `deploy`
(`.github/workflows/deploy-worker.yml`, `workflow_dispatch` only). It runs the tests, then `wrangler deploy` with the
repository secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`, then checks `tools/list` at
`https://blog-mcp.cxbyte.com/mcp`. The host comes from `routes` in `wrangler.toml` (a Workers custom domain).
Step by step for Andrey (token permissions, where the secrets go, the rate-limit rule, rollback): [DEPLOY.md](DEPLOY.md).
