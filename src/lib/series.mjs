// Tags whose posts form a series (#38): the tag page opens with a short intro, and each post links the one before it.
// Keyed by tag slug (src/data/posts.ts). The weekly devlog drafts come tagged `devlog` (cxbyte/avatar#224).
/** @type {Record<string, { intro: string, previous: string }>} */
export const SERIES = {
  devlog: {
    intro: 'A weekly log of what got done in my side projects: a short note built from the changes merged that week.',
    previous: 'Previous devlog',
  },
};

// The posts before this one in each series it belongs to: [{ label, post }].
// `posts` is newest first, as getPosts() returns it; `slugsOf(post)` gives the slugs of a post's tags.
export function previousInSeries(posts, post, slugsOf) {
  const out = [];
  for (const [slug, { previous }] of Object.entries(SERIES)) {
    if (!slugsOf(post).includes(slug)) continue;
    const series = posts.filter((p) => slugsOf(p).includes(slug));
    const older = series[series.findIndex((p) => p.id === post.id) + 1];
    if (older) out.push({ label: previous, post: older });
  }
  return out;
}
