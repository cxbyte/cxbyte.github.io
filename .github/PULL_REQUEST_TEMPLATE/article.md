## What

<!-- Title of the post and what it is about, in one line. -->

Closes #

<!-- The layout changes on purpose? Add the label `visual-change`, or the visual check stays red (README, "Visual check"). -->

<!-- article-checklist -->
## Article checklist

Merging an article is Andrey's call alone: this checklist and CI only get the PR ready for his review.

**Checked by CI (`npm run check:posts`, `npm run check:case-studies`, `npm run check:code` and the other site checks), nothing to tick:**
front matter (title, description, valid date, tags in kebab-case, explicit `draft`), file name, canonical link, OG image built, image alt text,
`http://` links, email addresses, phone numbers, home-directory paths and private network addresses, secrets, broken internal links, feeds, llms.txt and JSON-LD,
the syntax of the code examples (JSON, YAML, shell, Go, TypeScript, JavaScript, Python). Only a snippet that is incomplete on purpose may be left out of it, with
`<!-- code-check: skip -->` on the line right before its fence.

**Tick when you have checked it (the PR check stays red until every box is ticked):**

- [ ] Title and description read well as a link preview and in search results (description is a real summary, not the first paragraph)
- [ ] Tags are the right ones and reuse existing tags where one fits
- [ ] The OG image preview (`/og/<slug>.png` in the build, `/og/case-studies/<slug>.png` for a case study) shows the right title and is not cropped
- [ ] Every external link was opened and says what its text says; sources are linked for every number and quote
- [ ] Images have alt text that describes them; screenshots hold no private data
- [ ] No personal data, employer-internal information, account names, tokens, hostnames or amounts of money that are not meant to be public
- [ ] Facts, names, dates and figures were checked against the source, not taken from memory
- [ ] `draft` is `false` only if the post is meant to be published on merge
