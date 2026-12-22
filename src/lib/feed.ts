// Full post text for the feeds (#53): each published post rendered to HTML once, with relative links and
// images made absolute so they work outside the site. Used by /rss.xml and /feed.json.
import { render } from 'astro:content';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { SITE } from '../data/site';
import { getPosts } from '../data/posts';

type Post = Awaited<ReturnType<typeof getPosts>>[number];

export const postUrl = (post: Post) => new URL(`/blog/${post.id}/`, SITE.url).href;

// href="/x" and src="/x" become absolute; "//host" (protocol-relative) is left alone.
export const absolutize = (html: string) =>
  html.replace(/\b(href|src)="\/(?!\/)/g, `$1="${SITE.url}/`);

export async function feedPosts() {
  const container = await AstroContainer.create();
  const posts = await getPosts();
  return Promise.all(
    posts.map(async (post) => {
      const { Content } = await render(post);
      const html = absolutize(await container.renderToString(Content));
      return { post, html, url: postUrl(post) };
    }),
  );
}
