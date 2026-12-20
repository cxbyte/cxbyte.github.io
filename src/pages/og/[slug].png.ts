import type { APIRoute, GetStaticPaths } from 'astro';
import { getPosts } from '../../data/posts';
import { ogPng } from '../../lib/og';
import { SITE } from '../../data/site';

export const getStaticPaths: GetStaticPaths = async () => {
  const posts = await getPosts();
  return [
    ...posts.map((post) => ({ params: { slug: post.id }, props: { title: post.data.title, kicker: 'Blog' } })),
    { params: { slug: 'default' }, props: { title: SITE.title, kicker: 'Go, MCP and AI agents' } },
  ];
};

export const GET: APIRoute = async ({ props }) => {
  const png = await ogPng({ title: props.title, kicker: props.kicker });
  return new Response(new Uint8Array(png), { headers: { 'Content-Type': 'image/png' } });
};
