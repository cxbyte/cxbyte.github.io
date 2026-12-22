// Structured data (schema.org JSON-LD) for the site (#52). Public information only: the name, the job title
// the site already shows and the public profile links. No e-mail, phone or employer details.
import { SITE, LINKS } from '../data/site';

const abs = (path: string) => new URL(path, SITE.url).href;

export const PERSON_ID = `${SITE.url}/#person`;

export function personLd() {
  return {
    '@context': 'https://schema.org',
    '@type': 'Person',
    '@id': PERSON_ID,
    name: SITE.name,
    url: `${SITE.url}/`,
    jobTitle: 'Senior Software Engineer',
    description: SITE.description,
    sameAs: [LINKS.linkedin, LINKS.github],
  };
}

interface PostLike {
  id: string;
  data: { title: string; description: string; pubDate: Date; updatedDate?: Date; tags: string[] };
}

export function articleLd(post: PostLike) {
  const d = post.data;
  const url = abs(`/blog/${post.id}/`);
  return {
    '@context': 'https://schema.org',
    '@type': 'Article',
    headline: d.title,
    description: d.description,
    datePublished: d.pubDate.toISOString(),
    dateModified: (d.updatedDate ?? d.pubDate).toISOString(),
    author: { '@type': 'Person', '@id': PERSON_ID, name: SITE.name, url: `${SITE.url}/` },
    mainEntityOfPage: { '@type': 'WebPage', '@id': url },
    url,
    image: abs(`/og/${post.id}.png`),
    keywords: d.tags.join(', '),
    inLanguage: 'en',
  };
}

// JSON for a <script type="application/ld+json"> block: "<" is escaped so text can never close the tag.
export const ldScript = (data: unknown) => JSON.stringify(data).replace(/</g, '\\u003c');
