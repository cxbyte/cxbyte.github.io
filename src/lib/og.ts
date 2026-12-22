// Builds 1200x630 Open Graph images at build time (satori renders to SVG, resvg to PNG).
// The layout lives in og-layout.mjs so that scripts/check-og.mjs measures exactly what is drawn (#73).
import satori from 'satori';
import { Resvg } from '@resvg/resvg-js';
import { SITE } from '../data/site';
import { OG_HEIGHT, OG_WIDTH, fonts, ogTree } from './og-layout.mjs';

type Opts = { title: string; kicker?: string; footer?: string };

export async function ogPng({ title, kicker = 'cxbyte.com', footer = SITE.name }: Opts): Promise<Buffer> {
  const svg = await satori(ogTree({ title, kicker, footer }) as any, { width: OG_WIDTH, height: OG_HEIGHT, fonts: fonts as any });
  return new Resvg(svg, { fitTo: { mode: 'width', value: OG_WIDTH } }).render().asPng();
}
