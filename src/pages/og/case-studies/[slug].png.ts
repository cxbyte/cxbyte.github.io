import type { APIRoute, GetStaticPaths } from 'astro';
import { getCaseStudies } from '../../../data/case-studies';
import { ogPng } from '../../../lib/og';

// One Open Graph image per case study (#81), at /og/case-studies/<slug>.png.
export const getStaticPaths: GetStaticPaths = async () => {
  const cases = await getCaseStudies();
  return cases.map((c) => ({ params: { slug: c.id }, props: { title: c.data.title } }));
};

export const GET: APIRoute = async ({ props }) => {
  const png = await ogPng({ title: props.title, kicker: 'Case study' });
  return new Response(new Uint8Array(png), { headers: { 'Content-Type': 'image/png' } });
};
