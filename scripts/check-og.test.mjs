import test from 'node:test';
import assert from 'node:assert/strict';
import { checkPage, imageInfo, titleOf, TRICKY_TITLES, MAX_BYTES, ORIGIN } from './check-og.mjs';
import { titleProblems } from '../src/lib/og-layout.mjs';

const png = (w, h, pad = 0) => {
  const b = Buffer.alloc(33 + pad);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b);
  b.writeUInt32BE(13, 8);
  b.write('IHDR', 12);
  b.writeUInt32BE(w, 16);
  b.writeUInt32BE(h, 20);
  return b;
};
const jpeg = (w, h) => {
  const b = Buffer.alloc(30);
  b[0] = 0xff; b[1] = 0xd8;
  b[2] = 0xff; b[3] = 0xe0; b.writeUInt16BE(6, 4); // APP0, 4 bytes of payload
  b[10] = 0xff; b[11] = 0xc0; b.writeUInt16BE(11, 12); b[14] = 8; b.writeUInt16BE(h, 15); b.writeUInt16BE(w, 17);
  return b;
};
const page = ({ img = `${ORIGIN}/og/x.png`, alt = 'A title', card = 'summary_large_image', tw = img, w = '1200', h = '630' } = {}) => `<head>
<meta property="og:image" content="${img}"><meta property="og:image:width" content="${w}"><meta property="og:image:height" content="${h}">
<meta property="og:image:alt" content="${alt}"><meta name="twitter:card" content="${card}"><meta name="twitter:image" content="${tw}"></head>`;
const files = (map) => (p) => map[p] ?? null;

test('image info reads PNG and JPEG sizes and refuses other formats', () => {
  assert.deepEqual(imageInfo(png(1200, 630)), { kind: 'png', width: 1200, height: 630 });
  assert.deepEqual(imageInfo(jpeg(1200, 630)), { kind: 'jpeg', width: 1200, height: 630 });
  assert.equal(imageInfo(Buffer.from('GIF89a......................')), null);
  assert.equal(imageInfo(Buffer.from('<svg></svg>')), null);
});

test('a good page passes', () => {
  assert.deepEqual(checkPage(page(), files({ '/og/x.png': png(1200, 630, 1000) })), []);
  assert.deepEqual(checkPage(page({ img: `${ORIGIN}/og/x.jpg` }), files({ '/og/x.jpg': jpeg(1200, 630) })), []);
});

test('missing, relative, off-site and unbuilt og:image fail', () => {
  assert.deepEqual(checkPage('<head></head>', files({})), ['no og:image']);
  assert.match(checkPage(page({ img: '/og/x.png' }), files({}))[0], /not an absolute URL/);
  assert.match(checkPage(page({ img: 'https://evil.example/x.png' }), files({}))[0], /not an absolute URL/);
  assert.match(checkPage(page(), files({}))[0], /was not built/);
});

test('wrong size, wrong format, too heavy fail', () => {
  assert.match(checkPage(page(), files({ '/og/x.png': png(1000, 500) })).join(), /is 1000x500, not 1200x630/);
  assert.match(checkPage(page(), files({ '/og/x.png': Buffer.from('GIF89a') })).join(), /neither PNG nor JPEG/);
  assert.match(checkPage(page(), files({ '/og/x.png': png(1200, 630, MAX_BYTES) })).join(), /KB, over the 200 KB limit/);
});

test('declared width and height must match the file', () => {
  assert.match(checkPage(page({ w: '1000' }), files({ '/og/x.png': png(1200, 630) })).join(), /og:image:width says 1000 but the file is 1200/);
});

test('empty or missing alt, twitter:card and twitter:image fail', () => {
  const f = files({ '/og/x.png': png(1200, 630) });
  assert.match(checkPage(page({ alt: '' }), f).join(), /og:image:alt/);
  assert.match(checkPage(page({ card: '' }), f).join(), /twitter:card/);
  assert.match(checkPage(page({ tw: '' }), f).join(), /twitter:image/);
});

test('front matter title is read, quotes stripped', () => {
  assert.equal(titleOf('---\ntitle: "A: b"\ndraft: false\n---\nx'), 'A: b');
  assert.equal(titleOf('---\ndraft: false\n---\nx'), null);
});

test('tricky titles fit the image', async () => {
  for (const t of TRICKY_TITLES) assert.deepEqual(await titleProblems(t), [], t);
});

test('a title that is too long, has a word wider than the image, or has unsupported letters fails', async () => {
  assert.match((await titleProblems('Many words that go on and on and on '.repeat(12))).join(), /more than the 340px available/);
  assert.match((await titleProblems('Pneumonoultramicroscopicsilicovolcanoconiosis'.repeat(2))).join(), /runs off the image/);
  assert.match((await titleProblems('Привет, мир')).join(), /no glyph for/);
  assert.match((await titleProblems('日本語のタイトル')).join(), /no glyph for/);
});
