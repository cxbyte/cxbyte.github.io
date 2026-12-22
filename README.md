# cxbyte.com

Personal site of Andrey Petrov, built with [Astro](https://astro.build) and deployed to GitHub Pages.

## Run locally

```sh
npm install
npm run dev      # http://localhost:4321
npm run build    # static site in dist/
npm run check:links   # after a build: broken internal links fail, external ones warn
npm run check:jsonld # after a build: every post has Article JSON-LD, home and About have Person
npm run check:feeds  # after a build: rss.xml and feed.json carry the full text of every post
npm run check:llms    # after a build: dist/llms.txt lists every published post, and each post has its /blog/<slug>.md
```

## For agents

`/llms.txt`, `/feed.json` (full text), `/rss.xml` and `/blog/<slug>.md` are machine-readable. A read-only MCP server for the blog lives in [`mcp/`](mcp/README.md).

## Where things live

| What | File |
| --- | --- |
| Name, description, links, menu | `src/data/site.ts` |
| Experience, strengths, tools | `src/data/experience.ts` |
| Projects | `src/data/projects.ts` |
| Blog posts | `src/content/blog/*.md` |
| Styles | `src/styles/global.css` |

## Writing a post

1. Copy `src/content/blog/_template.md` to `src/content/blog/<slug>.md`.
2. Fill in the front matter and write the post in Markdown.
3. Set `draft: false`. The post appears at `/blog/<slug>/`, in `/rss.xml` and in `/feed.json` (both with the full text).

To cross-post to Medium, use **Import a story** with the post URL: Medium sets the canonical link back to cxbyte.com.

## Deploy

Pull requests build the site, check its links (`scripts/check-links.mjs`) and run the `PR review` check (linked issue, no secrets). Every push to `master` builds and deploys it with GitHub Actions (`.github/workflows/deploy.yml`).
In the repository settings, **Pages → Build and deployment → Source** must be set to **GitHub Actions**.
The custom domain comes from `public/CNAME`.
