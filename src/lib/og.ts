// Builds 1200x630 Open Graph images at build time (satori renders to SVG, resvg to PNG).
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import satori from 'satori';
import { Resvg } from '@resvg/resvg-js';
import { SITE } from '../data/site';

const require = createRequire(import.meta.url);
const font = (weight: 400 | 700) =>
  readFileSync(require.resolve(`@fontsource/inter/files/inter-latin-${weight}-normal.woff`));
const fonts = [
  { name: 'Inter', data: font(400), weight: 400 as const, style: 'normal' as const },
  { name: 'Inter', data: font(700), weight: 700 as const, style: 'normal' as const },
];

const ACCENT = '#d6336c';

type Opts = { title: string; kicker?: string; footer?: string };

// satori takes a React-like element tree; plain objects avoid a JSX runtime.
const h = (type: string, style: Record<string, unknown>, children?: unknown) => ({
  type,
  props: { style, children },
});

export async function ogPng({ title, kicker = 'cxbyte.com', footer = SITE.name }: Opts): Promise<Buffer> {
  const size = title.length > 90 ? 50 : title.length > 60 ? 58 : 68;
  const tree = h(
    'div',
    {
      width: 1200, height: 630, boxSizing: 'border-box', display: 'flex', flexDirection: 'column', justifyContent: 'space-between',
      padding: '72px 80px', background: '#fbfbf9', color: '#1c1c1e', fontFamily: 'Inter',
      borderTop: `16px solid ${ACCENT}`,
    },
    [
      h('div', { display: 'flex', fontSize: 30, color: ACCENT, fontWeight: 700 }, kicker),
      h('div', { display: 'flex', fontSize: size, fontWeight: 700, lineHeight: 1.15, letterSpacing: '-0.02em' }, title),
      h('div', { display: 'flex', justifyContent: 'space-between', fontSize: 28, color: '#5f6368' }, [
        h('div', { display: 'flex' }, footer),
        h('div', { display: 'flex' }, 'cxbyte.com'),
      ]),
    ],
  );
  const svg = await satori(tree as any, { width: 1200, height: 630, fonts });
  return new Resvg(svg, { fitTo: { mode: 'width', value: 1200 } }).render().asPng();
}
