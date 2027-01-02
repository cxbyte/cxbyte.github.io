# cxbyte.com

Personal site of Andrey Petrov, built with [Astro](https://astro.build) and deployed to GitHub Pages.

## Run locally

```sh
npm install
npm run dev      # http://localhost:4321
npm run build    # static site in dist/
npm run check:links   # after a build: broken internal links fail; external ones: see "External links" below
npm run check:jsonld # after a build: every post has Article JSON-LD, home and About have Person
npm run check:feeds  # after a build: rss.xml and feed.json carry the full text of every post; the sitemap lists every post
npm run check:posts  # after a build: front matter, alt text, links, personal data, canonical link and OG image of every post
npm run check:code    # syntax of the code examples in posts and case studies: see "Code examples in posts" below
npm run test:scripts  # every scripts/*.test.mjs
npm run check:llms    # after a build: dist/llms.txt lists every published post, and each post has its /blog/<slug>.md
npm run check:case-studies  # after a build: structure, post rules and built page of every case study
npm run build:preview  # the site with drafts (case-study template included) into dist-preview/, never deployed
npm run check:search  # after a build: dist/search-index.json lists every published post; /search/ uses no cookies or storage
```

## Article PRs

A PR that touches a post (`src/content/blog/*.md`, not `_template.md`) gets the article checklist added to its description automatically (`.github/workflows/article-checklist.yml`; the text is `.github/PULL_REQUEST_TEMPLATE/article.md`, also available with `?template=article.md`). The `checklist` check stays red until every box is ticked: those are the things a script cannot judge (does the preview read well, do the links say what the text says, is anything private in it). `npm run check:posts` and `npm run check:code` in the build job cover the rest: the syntax of the code examples, front matter, kebab-case tags and file name, alt text, `http://` links, emails, phone numbers, home paths and private addresses, the canonical link and the OG image of each published post. Article PRs merge only on Andrey's yes.

## Search

`/search/` searches post titles, tags, summaries and full text (#48). The index, `/search-index.json`, is built with
the site from every published post (`src/pages/search-index.json.ts`); the matching runs in the browser
(`src/lib/search.mjs`): every word must match, title hits rank above tags, summary and text, then newer posts first.
No server, no cookies, no browser storage, no external service. The search box on `/blog/` is a plain GET form to
`/search/?q=…`, so it works with JavaScript off; the results themselves need JavaScript.

## For agents

`/llms.txt`, `/feed.json` (full text), `/rss.xml` and `/blog/<slug>.md` are machine-readable. A read-only MCP server for the blog lives in [`mcp/`](mcp/README.md).

`/projects/mcp-hub/tools/` lists the tools of mcp-hub from `src/data/mcp-hub-tools.json`, the public file of a hub release
(`tools-public-<version>.json`), copied as it is and never edited here.

## Where things live

| What | File |
| --- | --- |
| Name, description, links, menu | `src/data/site.ts` |
| Experience, strengths, tools | `src/data/experience.ts` |
| Projects | `src/data/projects.ts` |
| Blog posts | `src/content/blog/*.md` |
| Post series: intro of the tag page, link to the previous post | `src/lib/series.mjs` |
| Project pages | `src/content/projects/*.md` |
| Case studies | `src/content/case-studies/*.md` |
| Styles | `src/styles/global.css` |

## Writing a post

The next topics, one a week, are in [`docs/editorial-queue.md`](docs/editorial-queue.md).

1. Copy `src/content/blog/_template.md` to `src/content/blog/<slug>.md`.
2. Fill in the front matter and write the post in Markdown.
3. Set `draft: false`. The post appears at `/blog/<slug>/`, in `/rss.xml` and in `/feed.json` (both with the full text).

The page adds the reading time (words outside code blocks, 220 a minute) and, for a post of at least 1,200 such words with four or more
`##` sections, a table of contents; both come from `src/lib/reading.mjs` and stay out of the feeds and the `.md` version.
Set `updatedDate` in the front matter only when a published post changed in substance (a new section, a corrected fact):
the page then shows "updated …". A typo fix gets no date, and Git history is never used for it.

Audio versions of posts are not built yet: options, cost and a plan are in [`docs/audio-versions.md`](docs/audio-versions.md).

To cross-post to Medium, use **Import a story** with the post URL: Medium sets the canonical link back to cxbyte.com.

## Case studies

A case study is the long version of a project: `/case-studies/<slug>/`, listed at `/case-studies/` (#80, #81).

1. Copy `src/content/case-studies/_template.md` to `src/content/case-studies/<slug>.md` and put the diagram next to
   it as `src/content/case-studies/<slug>/diagram.svg` (any image works; SVG keeps it sharp).
2. Keep the four sections in this order: **Problem**, **How it works** (the diagram and a sentence or two about it),
   **Approach**, **Result**. The page adds **Stack** and **Links** from the front matter (`stack`, `links`), the
   date and the role at the top, and links to the neighbouring case studies at the bottom.
3. Set `project` to the id of the project page (`mcp-hub`, `avatar`, ...) to link both ways: the project page and its
   card on `/projects/` point to the case study, the case study points back.
4. Set `draft: false` to publish. A case-study PR is an article PR: it merges only on Andrey's yes.

`npm run check:case-studies` applies the post rules (front matter, file name, alt text, `https://` links, personal data)
and the structure above, then checks each built page (canonical link, OG image, Article JSON-LD, section order) and the
list page. A published case study must be built, a draft must not be. The list page, its menu link on `/projects/` and
the `llms.txt` section appear only once one case study is published, so the deployed site has no empty section.

The template is checked in CI as if it were published: `npm run build:preview` builds the site with drafts into
`dist-preview/` (never uploaded or deployed), and the case-study, OG, JSON-LD and internal link checks run on it. To see
the template locally: `CASE_STUDY_PREVIEW=1 npm run dev`, then open `/case-studies/_template/`. Public information
only: no account data, private hostnames, tokens or employer details.

## Deploy

Pull requests build the site, check its links (`scripts/check-links.mjs`) and run the `PR review` check (linked issue, no secrets). Every push to `master` builds and deploys it with GitHub Actions (`.github/workflows/deploy.yml`).
In the repository settings, **Pages → Build and deployment → Source** must be set to **GitHub Actions**.
The custom domain comes from `public/CNAME`.

## Code examples in posts

`node scripts/code-blocks.mjs [--json] [file|dir ...]` lists the fenced code blocks of every post and case study: file,
line, language and, with `--json`, the text (#99, epic #98). It reads Markdown with satteri, the parser Astro uses.

`npm run check:code [-- file|dir ...]` (also in CI; #100) checks the syntax of each block and names the file, the line and
the tool's message. Syntax only: no snippet is ever run.

| Language | Checked with |
|---|---|
| `json` | `JSON.parse` |
| `yaml`, `yml` | the `yaml` package |
| `sh`, `bash`, `shell` | `shellcheck`, warnings and errors; not SC1090, SC2034, SC2154 and SC2164, which are about whole scripts |
| `console` | the commands after `$ ` prompts, like `bash`; the output is ignored |
| `go` | `gofmt -e`; a part of a file is fine, and so is any formatting |
| `ts`, `typescript`, `js`, `javascript` | the TypeScript compiler, without types |
| `python`, `py` | Python's `compile()` |

Every other language is skipped and counted in the last line.

A snippet that is incomplete on purpose (`...` for the parts left out, for instance) can be left out with a comment on
the line right before its fence, with no blank line between (#101). Use it only for that: a mistake is fixed, not
skipped. The check names each such block and counts them apart. The comment is invisible on the page and in the feeds;
the Markdown copy of a post (`/blog/<slug>.md`) shows it.

````md
<!-- code-check: skip -->
```json
{ "servers": { ... } }
```
````

Locally it needs `shellcheck`, `gofmt` and `python3` for
the languages that are used; a missing tool ends the check with exit 2, never as a pass.

## External links

`scripts/check-links.mjs` also checks external links (#72): HEAD then GET, a 15 s timeout, two retries with backoff,
one request at a time per host with a one-second pause. Verdicts: *ok*, *dead* (404, 410, no such host) and
*unreachable* (timeout, 5xx, 429, 401/403, resets). In a pull request only a **dead** link that the PR **adds or
changes** (found by diffing `src/`, `public/` and the README against the base branch) fails the check; every other
problem is a warning, so a flaky or bot-blocking host never blocks a PR.

- **Cache:** answers *ok* and *dead* are kept for a day in `.cache/external-links.json` (not committed; CI restores it
  with `actions/cache`). *Unreachable* answers are never cached.
- **Allowlist:** `scripts/external-links-allow.txt`, one host (and its subdomains) or URL prefix per line, `#`
  comments. Listed links are never reported. Add one only after opening the link in a browser.
- **Weekly run:** `.github/workflows/external-links.yml` (Mondays, read-only, no cache) checks every link and opens or
  updates one issue, "Broken external links", marking links new since the last run; it closes it when the list is empty.
- Locally: `node scripts/check-links.mjs dist --base origin/master`.

## Open Graph images

`npm run check:og` (after a build, also in CI; #73) checks every page that can be shared (all but the 404 page):
`og:image` is an absolute URL on `https://cxbyte.com` pointing at a built PNG or JPEG of exactly 1200x630 and at most
200 KB; `og:image:width` and `og:image:height` agree with the file; `og:image:alt`, `twitter:card` and `twitter:image`
are present and not empty. It also lays out every published post title (and a fixture list of tricky ones in
`scripts/check-og.mjs`) with the same code that draws the image (`src/lib/og-layout.mjs`) and fails if the title takes
more than 340 px of height, has a word wider than the 1040 px column, or has characters the image font (Inter, Latin
subset) lacks, such as Cyrillic or CJK.

## JSON-LD checks

`npm run check:jsonld` (after a build, also in CI; #52, #74) reads the structured data of the built site, offline
(no external validator). Rules:

- Every block is valid JSON with `@context` `https://schema.org`; a page has at most one block per `@type`.
- **Person** (home, About and every post): `@id` (`https://cxbyte.com/#person`), `name`, `url` on the site origin,
  `jobTitle`, `sameAs` (a non-empty list of absolute https URLs, no repeats). The block is identical on every page.
- **Article** (every published post): `headline`, `description`, `datePublished`, `dateModified`, `url`, `image`,
  `inLanguage`. Dates are ISO 8601 with a time zone, and `dateModified` is not before `datePublished`. `url` is the
  page's canonical URL, `mainEntityOfPage` points at it, `image` is on the site origin. `author` is the site's Person
  (same `@id`, `name` and `url`). A `publisher`, if added, needs a `@type` and a `name` and must be the same on every post.
- The home page and About carry no Article.

## Docs check

The first step of the build job, `python3 .github/scripts/docs-drift.py .` (cxbyte/avatar#178), fails when this README or a
file in `docs/` names a file, folder or script that the repo doesn't have, so a rename updates the docs in the same PR.
It prints `<doc>:<line>: <kind> <value>: <reason>` for each. A name that is meant to have no file here, such as build
output, goes into `.docs-drift-ignore`. It doesn't read posts or other pages of the site. The script is a copy of the one in
cxbyte/avatar: change it there first.

## Flaky tests

CI runs the Node tests (`scripts/`, `mcp/`, `worker/`) through `scripts/node-test-rerun.mjs` (#112): a test file that
fails is run once more in a fresh process. Green on the rerun, with every test that had failed, is a *flaky* file: the job
stays green, and the file is listed under "Flaky tests" in the job summary and as a "Flaky test" warning. Red twice, a crash
or a file that does not load fails the job. Build steps and the `check:*` scripts are never rerun. Locally,
`npm run test:scripts` runs the tests without a rerun.

## Lighthouse budget

`npm run check:lighthouse` (after a build, also in CI on every PR; #26) serves `dist/` locally and runs Lighthouse
(`lighthouse` pinned in `scripts/lighthouse-budget.json`, mobile preset, performance and accessibility only) three times on
the home page, the blog list and one post. The **median** score of each page must reach the threshold in the same file:
performance 0.90 and accessibility 0.90, a little under today's scores (1.00 and 0.94-0.95), so a real regression fails and
one noisy run does not. It needs Chrome (`CHROME_PATH`, or the one Lighthouse finds; GitHub's Ubuntu runners have it), uploads nothing and calls no
external service. To change a threshold or a page, edit the budget file in a PR. Known: the color-contrast audit currently
scores below 1 on every page, which is why accessibility sits at 0.94-0.95.

## Around the text of a post

A post page adds a few things the Markdown doesn't have (#125-#129): contents, reading time and one RSS line, all built
with the site, and, in the browser, a Copy button on every code block and SVG diagrams that open large on tap
(`src/components/ArticleTools.astro`, also on case studies; no dependency). With JavaScript off there are no buttons and
the text is whole. `npm run check:article-ui` (after a build; in CI the job `browser`) uses all of it in Chromium the way
a reader does, by tap and from the keyboard, compares the contents and the minutes with `src/lib/reading.mjs`, and fails when any of it shows up in the feeds or in a `.md` version.

## Phone width check

`npm run check:width` (after a build; also in CI on every PR, the job `browser`; #130) opens every page of `dist/` in
Playwright's Chromium at 320 and 390 px and fails when a page is wider than the screen, that is, scrolls sideways. It
names the page, its width and the innermost elements that stick out. Long code lines and tables scroll in their own box
and are fine. The visual check below can't see this: it opens a few pages and only compares them with master.

## Security checks

Both run on every pull request, on every push to `master` and weekly on Mondays (#36), on GitHub-hosted runners:

- **gitleaks** (`.github/workflows/secrets.yml`): secrets in the PR's or the pushed commits; the weekly run reads the
  whole history. A selftest first plants fake tokens in the repo's own folders and fails if one is missed, so the
  allowlist in `.gitleaks.toml` can't hide a folder. The script is a copy of the one in cxbyte/avatar.
- **CodeQL** (`.github/workflows/codeql.yml`): the `.js`, `.mjs` and `.ts` files of the site, the scripts, `mcp/` and
  `worker/`; not the code inside `.astro` files, which it doesn't read. A serious new alert turns the check `CodeQL`
  red (the job `codeql` only says that the scan ran); all alerts are in the Security tab under Code scanning. Keep the
  *Default setup* off in the repository settings: GitHub rejects the workflow's results while it is on.

## Visual check

`npm run check:visual` (after a build; #87, epic #86) serves `dist/` locally and takes full-page screenshots with
Playwright's Chromium: the pages in `scripts/visual-pages.json` (home, blog list, one fixed post, projects, the tools of mcp-hub, About), each in
light and dark (`prefers-color-scheme`) at 390 px (phone) and 1280 px (desktop), animations and the caret off, one CSS
pixel per pixel. Every request that is not to the local server is blocked, so a run is offline. The PNGs go to
`.visual/screenshots/` (not committed) as `<page>-<viewport>-<theme>.png`, with an `index.html` to browse them; a page
that does not answer 200 fails the run. To change a page, width or theme, edit the config file in a PR.

- **Locally:** once `npx playwright install chromium --only-shell`, then `npm run build && npm run check:visual`
  (`-- dist --out DIR` for another folder).
- **Repeatable:** `npm run check:visual -- --same DIR_A DIR_B` fails unless two runs gave byte-identical PNGs.
- **Compare two runs (#88):** `npm run check:visual -- --compare BASE_DIR HEAD_DIR [--diff DIR]` compares each pair
  of PNGs with pixelmatch (`scripts/visual-compare.mjs`). A pixel differs when its colour distance is over
  `compare.pixelThreshold` (anti-aliasing ignored); a page is **changed** when its size changed or more than
  `compare.maxDiffRatio` of its pixels differ (0.1%, both in `scripts/visual-pages.json`). Changed pages exit 1;
  pages within the threshold, and pages found on one side only (added or removed), are listed but pass. For every page
  that is not identical a `<name>.diff.png` goes to `DIR` (default `.visual/diff/`): differing pixels in red over a
  faded copy, the area outside the smaller of two sizes in magenta, plus `index.html` with master, PR and diff side by
  side; `--summary FILE` appends a Markdown table of those pages to FILE. Both sides are taken with the same script;
  `--allow-missing` skips a page that does not answer 200 instead of failing. To compare with master locally:

  ```sh
  git worktree add ../site-master origin/master
  (cd ../site-master && npm ci && npm run build)
  npm run check:visual -- ../site-master/dist --out .visual/before --allow-missing
  npm run build && npm run check:visual -- dist --out .visual/after
  npm run check:visual -- --compare .visual/before .visual/after   # then open .visual/diff/index.html
  ```

- **CI (#89):** the `visual` job in `.github/workflows/deploy.yml` runs on every PR to `master`. It builds the PR and
  its base branch, screenshots both with the PR's script and settings (the base side with `--allow-missing`, so a page
  the PR adds shows as *added*), and runs the compare. The job is **red when a page changed** and green otherwise. The
  run summary has a table of the pages that differ and a link to the artifact `visual` (kept 14 days): `before/`
  (master), `after/` (the PR) and `diff/`, where `diff/index.html` shows master, PR and diff side by side.
- **Intended changes (#90):** a PR that changes the layout on purpose gets the label `visual-change`. The job runs the
  same way and uploads the same images, but a changed page no longer fails it; the review opens `diff/index.html`
  before approving and says so. The label is the only way past a changed page. If the job is already red, add the label
  and re-run the failed job (`gh pr edit N --add-label visual-change`, then "Re-run failed jobs"). Only people with
  access to the repo can set labels.
