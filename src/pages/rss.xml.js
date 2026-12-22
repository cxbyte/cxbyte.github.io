import rss from '@astrojs/rss';
import { SITE } from '../data/site';
import { feedPosts } from '../lib/feed';

export async function GET(context) {
  const items = await feedPosts();
  return rss({
    title: `${SITE.name} — Blog`,
    description: SITE.description,
    site: context.site,
    items: items.map(({ post, html }) => ({
      title: post.data.title,
      description: post.data.description,
      pubDate: post.data.pubDate,
      categories: post.data.tags,
      link: `/blog/${post.id}/`,
      content: html, // full text, written as <content:encoded>
    })),
  });
}
