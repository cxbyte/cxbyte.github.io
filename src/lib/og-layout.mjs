// The layout of the Open Graph image, shared by the build (og.ts) and the check (scripts/check-og.mjs, #73):
// one tree builder, the title font size, and a measure of whether a title fits.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import satori from 'satori';

export const OG_WIDTH = 1200;
export const OG_HEIGHT = 630;
export const ACCENT = '#d6336c';
export const TITLE_WIDTH = OG_WIDTH - 2 * 80; // the page's side padding is 80
// Space left for the title between the kicker and the footer, minus a margin so the three never touch.
export const MAX_TITLE_HEIGHT = 340;

const require = createRequire(import.meta.url);
const font = (weight) => readFileSync(require.resolve(`@fontsource/inter/files/inter-latin-${weight}-normal.woff`));
export const fonts = [
  { name: 'Inter', data: font(400), weight: 400, style: 'normal' },
  { name: 'Inter', data: font(700), weight: 700, style: 'normal' },
];

// The latin subset of Inter the site ships (its unicode-range): anything else would render as an empty box.
const RANGES = [[0x0, 0xff], [0x131, 0x131], [0x152, 0x153], [0x2bb, 0x2bc], [0x2c6, 0x2c6], [0x2da, 0x2da], [0x2dc, 0x2dc], [0x2000, 0x206f], [0x2074, 0x2074], [0x20ac, 0x20ac], [0x2122, 0x2122], [0x2191, 0x2191], [0x2193, 0x2193], [0x2212, 0x2212], [0x2215, 0x2215], [0xfeff, 0xfeff], [0xfffd, 0xfffd]];
export const missingGlyphs = (text) => [...new Set([...String(text)].filter((c) => !RANGES.some(([a, b]) => c.codePointAt(0) >= a && c.codePointAt(0) <= b)))];

export const titleSize = (title) => (title.length > 90 ? 50 : title.length > 60 ? 58 : 68);

// satori takes a React-like element tree; plain objects avoid a JSX runtime.
export const h = (type, style, children) => ({ type, props: { style, children } });

export function ogTree({ title, kicker = 'cxbyte.com', footer }) {
  return h(
    'div',
    {
      width: OG_WIDTH, height: OG_HEIGHT, boxSizing: 'border-box', display: 'flex', flexDirection: 'column', justifyContent: 'space-between',
      padding: '72px 80px', background: '#fbfbf9', color: '#1c1c1e', fontFamily: 'Inter', borderTop: `16px solid ${ACCENT}`,
    },
    [
      h('div', { display: 'flex', fontSize: 30, color: ACCENT, fontWeight: 700 }, kicker),
      h('div', { display: 'flex', fontSize: titleSize(title), fontWeight: 700, lineHeight: 1.15, letterSpacing: '-0.02em' }, title),
      h('div', { display: 'flex', justifyContent: 'space-between', fontSize: 28, color: '#5f6368' }, [h('div', { display: 'flex' }, footer), h('div', { display: 'flex' }, 'cxbyte.com')]),
    ],
  );
}

async function boxOf(title, style) {
  let box;
  const node = h('div', { display: 'flex', fontWeight: 700, lineHeight: 1.15, letterSpacing: '-0.02em', fontFamily: 'Inter', fontSize: titleSize(title), ...style }, title);
  // A wide wrapper so a long word is laid out on its own line instead of being squeezed into the column.
  const wrapper = h('div', { display: 'flex', width: 8000 }, node);
  await satori(wrapper, { width: 8000, height: 2000, fonts, onNodeDetected: (n) => { if (n.left !== undefined && n.width < 8000) box = n; } });
  return box;
}

// How a title lays out: wrapped height in the title column, and the width of its longest word on one line
// (a word wider than the column cannot wrap and runs off the image).
export async function measureTitle(title) {
  const wrapped = await boxOf(title, { width: TITLE_WIDTH, flexShrink: 0 });
  let widest = 0;
  for (const word of title.split(/\s+/).filter(Boolean)) widest = Math.max(widest, (await boxOf(word, { flexShrink: 0 })).width);
  return { height: wrapped.height, widestWord: widest };
}

// Problems with a title in the image: [] when it fits.
export async function titleProblems(title) {
  const out = [];
  const bad = missingGlyphs(title);
  if (bad.length) out.push(`the image font has no glyph for ${bad.map((c) => `"${c}" (U+${c.codePointAt(0).toString(16).toUpperCase()})`).join(', ')}; it would render as empty boxes`);
  const m = await measureTitle(title);
  if (m.widestWord > TITLE_WIDTH) out.push(`one word is ${Math.round(m.widestWord)}px wide on a ${TITLE_WIDTH}px column and runs off the image`);
  if (m.height > MAX_TITLE_HEIGHT) out.push(`the title takes ${Math.round(m.height)}px of height, more than the ${MAX_TITLE_HEIGHT}px available; shorten it`);
  return out;
}
