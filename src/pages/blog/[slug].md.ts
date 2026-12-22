// /blog/<slug>.md: the post as plain Markdown, next to its HTML page (#51).
// Front matter is replaced by a short readable header: title as H1, then date, updated date, tags and the
// link to the HTML page. The body is the post's own Markdown, unchanged. Drafts are not built (getPosts).
import type { APIRoute } from 'astro';
import { SITE } from '../../data/site';
import { getPosts } from '../../data/posts';

export async function getStaticPaths() {
  const posts = await getPosts();
  return posts.map((post) => ({ params: { slug: post.id }, props: { post } }));
}

const day = (d: Date) => d.toISOString().slice(0, 10);

export const GET: APIRoute = ({ props }) => {
  const { post } = props as { post: Awaited<ReturnType<typeof getPosts>>[number] };
  const d = post.data;
  const meta = [
    `Published: ${day(d.pubDate)}`,
    d.updatedDate ? `Updated: ${day(d.updatedDate)}` : '',
    d.tags.length ? `Tags: ${d.tags.join(', ')}` : '',
    `HTML: ${new URL(`/blog/${post.id}/`, SITE.url).href}`,
  ].filter(Boolean);
  const text = [`# ${d.title}`, '', ...meta.map((m) => `${m}  `), '', (post.body ?? '').trim(), ''].join('\n');
  return new Response(text, { headers: { 'Content-Type': 'text/markdown; charset=utf-8' } });
};
