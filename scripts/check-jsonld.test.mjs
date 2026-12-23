import test from 'node:test';
import assert from 'node:assert/strict';
import { PERSON_ID, ORIGIN, checkArticle, checkBlocks, checkConsistency, checkPerson, parseBlocks } from './check-jsonld.mjs';

const person = () => ({ '@context': 'https://schema.org', '@type': 'Person', '@id': PERSON_ID, name: 'A B', url: `${ORIGIN}/`, jobTitle: 'Engineer', sameAs: ['https://github.com/x', 'https://linkedin.com/in/x'] });
const article = () => ({
  '@context': 'https://schema.org', '@type': 'Article', headline: 'H', description: 'D',
  datePublished: '2026-12-19T23:02:42.000Z', dateModified: '2026-12-20T09:00:00-08:00',
  author: { '@type': 'Person', '@id': PERSON_ID, name: 'A B', url: `${ORIGIN}/` },
  mainEntityOfPage: { '@type': 'WebPage', '@id': `${ORIGIN}/blog/a/` }, url: `${ORIGIN}/blog/a/`, image: `${ORIGIN}/og/a.png`, inLanguage: 'en',
});
const art = (change, p = person()) => { const a = article(); change(a); return checkArticle('w', a, 'a', p); };
const has = (errs, re) => errs.some((e) => re.test(e));

test('good Person and Article pass', () => {
  assert.deepEqual(checkPerson('w', person()), []);
  assert.deepEqual(checkArticle('w', article(), 'a', person()), []);
  assert.deepEqual(checkBlocks('w', [person(), article()]), []);
});

test('invalid JSON is reported, valid blocks are still read', () => {
  const html = '<script type="application/ld+json">{bad</script><script type="application/ld+json">{"@type":"Person"}</script>';
  const r = parseBlocks(html, 'p.html');
  assert.equal(r.blocks.length, 1);
  assert.match(r.errors[0], /not valid JSON/);
});

test('wrong @context and repeated blocks fail', () => {
  assert.ok(has(checkBlocks('w', [{ ...person(), '@context': 'http://schema.org' }]), /wrong @context/));
  assert.ok(has(checkBlocks('w', [person(), person()]), /more than one Person/));
});

test('Person: each required field, @id, host and sameAs rules', () => {
  for (const k of ['@id', 'name', 'url', 'jobTitle', 'sameAs']) {
    const p = person();
    delete p[k];
    assert.ok(has(checkPerson('w', p), new RegExp(`lacks ${k.replace('@', '@')}`)), k);
  }
  assert.ok(has(checkPerson('w', { ...person(), '@id': 'https://cxbyte.com/#other' }), /@id is/));
  assert.ok(has(checkPerson('w', { ...person(), url: 'https://evil.example/' }), /not on https:\/\/cxbyte.com/));
  assert.ok(has(checkPerson('w', { ...person(), sameAs: ['/relative', 'http://x.example'] }), /not an absolute https URL/));
  assert.ok(has(checkPerson('w', { ...person(), sameAs: ['https://a.example', 'https://a.example'] }), /repeats/));
});

test('Article: every required field', () => {
  for (const k of ['headline', 'description', 'datePublished', 'dateModified', 'url', 'image', 'inLanguage']) {
    assert.ok(has(art((a) => delete a[k]), new RegExp(`lacks ${k}`)), k);
  }
});

test('Article: dates need ISO 8601 with a zone, and modified is not before published', () => {
  assert.ok(has(art((a) => (a.datePublished = '2026-12-19')), /not an ISO 8601/));
  assert.ok(has(art((a) => (a.datePublished = '2026-12-19T10:00:00')), /with a zone/));
  assert.ok(has(art((a) => (a.dateModified = 'yesterday')), /dateModified/));
  assert.ok(has(art((a) => (a.dateModified = '2026-12-01T00:00:00Z')), /before datePublished/));
  assert.ok(has(art((a) => (a.datePublished = '2026-13-45T00:00:00Z')), /not an ISO 8601/));
});

test('Article: URLs must be on the site origin and canonical', () => {
  assert.ok(has(art((a) => (a.url = 'https://evil.example/blog/a/')), /Article url is/));
  assert.ok(has(art((a) => (a.mainEntityOfPage['@id'] = `${ORIGIN}/other/`)), /mainEntityOfPage/));
  assert.ok(has(art((a) => (a.image = 'https://evil.example/og/a.png')), /image .* is not on/));
  assert.ok(has(art((a) => (a.image = '/og/a.png')), /image .* is not on/));
});

test('Article: author must be the site Person; publisher needs type and name', () => {
  assert.ok(has(art((a) => delete a.author), /author must be a Person/));
  assert.ok(has(art((a) => (a.author.name = 'Someone Else')), /author differs/));
  assert.ok(has(art((a) => (a.author['@id'] = `${ORIGIN}/#x`)), /author differs/));
  assert.ok(has(art((a) => (a.publisher = { name: 'X' })), /publisher needs/));
  assert.deepEqual(art((a) => (a.publisher = { '@type': 'Organization', name: 'X' })), []);
});

test('consistency across pages: same Person and same publisher everywhere', () => {
  const p = person();
  assert.deepEqual(checkConsistency([{ where: 'a', person: p }, { where: 'b', person: person() }], []), []);
  assert.ok(has(checkConsistency([{ where: 'a', person: p }, { where: 'b', person: { ...person(), jobTitle: 'Other' } }], []), /b: Person differs/));
  const pubs = [{ where: 'a', publisher: { name: 'X' } }, { where: 'b', publisher: { name: 'Y' } }];
  assert.ok(has(checkConsistency([{ where: 'a', person: p }], pubs), /b: publisher differs/));
});

test('a case study Article must sit at /case-studies/<slug>/ (#81)', () => {
  const a = article();
  a.url = `${ORIGIN}/case-studies/a/`;
  a.mainEntityOfPage['@id'] = a.url;
  assert.deepEqual(checkArticle('w', a, 'a', person(), 'case-studies'), []);
  assert.ok(has(checkArticle('w', article(), 'a', person(), 'case-studies'), /Article url/));
});
