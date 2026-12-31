// /llms.txt: a short Markdown map of the site for language models (https://llmstxt.org).
// Built from the same data as the pages, so it never goes stale: posts come from the blog collection
// (drafts excluded), project pages from FEATURED, case studies from their collection, links from SITE and LINKS.
import type { APIRoute } from 'astro';
import { SITE, LINKS } from '../data/site';
import { FEATURED } from '../data/projects';
import { getPosts } from '../data/posts';
import { caseStudyPath, getCaseStudies } from '../data/case-studies';
import hubTools from '../data/mcp-hub-tools.json';
import { TOOLS_MD_PATH, TOOLS_PATH, summary } from '../lib/hub-tools.mjs';

const abs = (path: string) => new URL(path, SITE.url).href;

// One line: collapse whitespace and keep the first sentence.
const oneLine = (text: string) => {
  const flat = text.replace(/\s+/g, ' ').trim();
  const m = flat.match(/^.*?[.!?](?=\s|$)/);
  return m ? m[0] : flat;
};

export const GET: APIRoute = async () => {
  const posts = await getPosts();
  const pages = FEATURED.filter((p) => p.page);
  const cases = await getCaseStudies();

  const lines = [
    `# ${SITE.name}`,
    '',
    `> ${SITE.description}`,
    '',
    `${SITE.name} writes about personal AI agents, MCP and Go backends. This site holds his blog, project pages and CV.`,
    '',
    '## About',
    '',
    `- [About](${abs('/about/')}): experience, strengths and the tools he works with`,
    `- [Projects](${abs('/projects/')}): what he is building`,
    `- [CV](${abs(LINKS.cv)}): resume as a PDF`,
    `- [GitHub](${LINKS.github}): code`,
    `- [LinkedIn](${LINKS.linkedin}): career history`,
    '',
    '## Blog',
    '',
    ...posts.map((p) => {
      const date = p.data.pubDate.toISOString().slice(0, 10);
      return `- [${p.data.title}](${abs(`/blog/${p.id}/`)}): ${oneLine(p.data.description)} (${date}) · [Markdown](${abs(`/blog/${p.id}.md`)})`;
    }),
    '',
    '## Projects',
    '',
    ...pages.map((p) => `- [${p.name}](${abs(p.page!)}): ${p.tagline}`),
    `- [Tools of mcp-hub](${abs(TOOLS_PATH)}): ${summary(hubTools)} · [Markdown](${abs(TOOLS_MD_PATH)})`,
    '',
    ...(cases.length > 0
      ? ['## Case studies', '', ...cases.map((c) => `- [${c.data.title}](${abs(caseStudyPath(c.id))}): ${oneLine(c.data.description)}`), '']
      : []),
    '## Feeds',
    '',
    `- [RSS](${abs('/rss.xml')}): all posts, full text`,
    `- [JSON Feed](${abs('/feed.json')}): all posts, full text`,
    `- [Sitemap](${abs('/sitemap-index.xml')}): every page`,
    '',
  ];

  return new Response(lines.join('\n'), { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
};
