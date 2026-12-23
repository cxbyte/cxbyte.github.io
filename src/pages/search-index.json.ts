// /search-index.json: the static search index (#48), built once at build time from every published post
// (drafts are left out by getPosts). The /search/ page loads it in the browser; nothing else reads it.
import type { APIRoute } from 'astro';
import { getPosts } from '../data/posts';
import { indexEntry } from '../lib/search.mjs';

export const GET: APIRoute = async () => {
  const posts = await getPosts();
  const entries = posts.map((post) => indexEntry({ id: post.id, ...post.data, body: post.body }));
  return new Response(JSON.stringify({ version: 1, posts: entries }), {
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
};
