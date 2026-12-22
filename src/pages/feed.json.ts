// /feed.json: JSON Feed 1.1 (https://jsonfeed.org/version/1.1) with the full text of every published post (#53).
import type { APIRoute } from 'astro';
import { SITE } from '../data/site';
import { feedPosts } from '../lib/feed';

export const GET: APIRoute = async () => {
  const items = await feedPosts();
  const feed = {
    version: 'https://jsonfeed.org/version/1.1',
    title: `${SITE.name} — Blog`,
    home_page_url: `${SITE.url}/blog/`,
    feed_url: `${SITE.url}/feed.json`,
    description: SITE.description,
    language: 'en',
    authors: [{ name: SITE.name, url: `${SITE.url}/` }],
    items: items.map(({ post, html, url }) => ({
      id: url,
      url,
      title: post.data.title,
      summary: post.data.description,
      content_html: html,
      date_published: post.data.pubDate.toISOString(),
      date_modified: (post.data.updatedDate ?? post.data.pubDate).toISOString(),
      tags: post.data.tags,
    })),
  };
  return new Response(JSON.stringify(feed), { headers: { 'Content-Type': 'application/feed+json; charset=utf-8' } });
};
