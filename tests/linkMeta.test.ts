// Run: npx tsx tests/linkMeta.test.ts
import assert from 'node:assert/strict';

import { cleanTitle, hashOf, hostOf, isYouTube, linkBoxUrls, looksBlocked, parseMeta, singleUrl } from '../src/notes/linkMeta';

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed += 1;
  void name;
}

test('a link alone is a link; a link in words is not', () => {
  assert.equal(singleUrl('  https://www.amazon.in/dp/B0C1?tag=x  '), 'https://www.amazon.in/dp/B0C1?tag=x');
  assert.equal(singleUrl('www.flipkart.com/rice/p/itm1'), 'https://www.flipkart.com/rice/p/itm1');
  assert.equal(singleUrl('look https://x.org'), null);
  assert.equal(singleUrl('https://x.org\nhttps://y.org'), null);
  assert.equal(singleUrl('hello'), null);
  assert.equal(singleUrl('https://localhost/a'), null);
  assert.equal(hostOf('https://www.amazon.in/dp/1'), 'amazon.in');
  assert.equal(hostOf('https://m.youtube.com/watch?v=1'), 'youtube.com');
  assert.ok(isYouTube('https://youtu.be/abc') && isYouTube('https://www.youtube.com/shorts/x') && !isYouTube('https://notyoutube.com/'));
});

test('Open Graph, in either attribute order, with entities', () => {
  const html = `<html><head><title>Ignored | Agrowon</title>
    <meta content="Paddy prices rise in Vidarbha &amp; Marathwada" property="og:title">
    <meta property="og:description" content='Arrivals fell; common paddy touched &#8377;2,450.'>
    <meta property="og:image" content="/img/paddy.jpg"><meta property="og:site_name" content="Agrowon"></head></html>`;
  const m = parseMeta(html, 'https://agrowon.com/news/paddy');
  assert.equal(m.title, 'Paddy prices rise in Vidarbha & Marathwada');
  assert.equal(m.description, 'Arrivals fell; common paddy touched ₹2,450.');
  assert.equal(m.image, 'https://agrowon.com/img/paddy.jpg');
  assert.equal(m.site, 'Agrowon');
});

test('a shop page: JSON-LD product, else Amazon’s own title and picture', () => {
  const ld = `<script type="application/ld+json">{"@context":"https://schema.org","@graph":[{"@type":"Organization","name":"Shop"},
    {"@type":"Product","name":"Sona Masoori Rice 10 kg","description":"Aged raw rice","image":["https://cdn.shop.in/r.jpg"]}]}</script>`;
  const a = parseMeta(`<title>Shop</title>${ld}`, 'https://shop.in/p/1');
  assert.equal(a.title, 'Sona Masoori Rice 10 kg');
  assert.equal(a.description, 'Aged raw rice');
  assert.equal(a.image, 'https://cdn.shop.in/r.jpg');
  const amazon = `<title>Amazon.in: Aishwarya Rice : Grocery</title><meta name="description" content="Buy rice online.">
    <span id="productTitle" class="a-size-large">   Aishwarya Premium Sona Masoori Rice, 10 kg   </span>
    <img id="landingImage" data-old-hires="https://m.media-amazon.com/images/I/71abc.jpg" src="https://m.media-amazon.com/small.jpg">`;
  const b = parseMeta(amazon, 'https://www.amazon.in/dp/B0C1');
  assert.equal(b.title, 'Aishwarya Premium Sona Masoori Rice, 10 kg');
  assert.equal(b.image, 'https://m.media-amazon.com/images/I/71abc.jpg');
  assert.equal(b.description, 'Buy rice online.');
  assert.equal(b.site, 'amazon.in');
});

test('no picture named: the site’s icon; nothing at all: the title alone', () => {
  const m = parseMeta('<title>Mandi rates</title><link rel="apple-touch-icon" href="/icon-180.png">', 'https://rates.example.org/x');
  assert.equal(m.image, 'https://rates.example.org/icon-180.png');
  assert.equal(parseMeta('<title>Plain page</title>', 'https://a.org/').image, null);
});

test('site names around titles go; titles of their own stay', () => {
  assert.equal(cleanTitle('Rice prices rise | The Hindu', 'thehindu.com', 'The Hindu'), 'Rice prices rise');
  assert.equal(cleanTitle('Paddy procurement - YouTube', 'youtube.com'), 'Paddy procurement');
  assert.equal(cleanTitle('Amazon.in: Sona Masoori : Amazon.in: Grocery & Gourmet Foods', 'amazon.in'), 'Sona Masoori');
  assert.equal(cleanTitle('Rice: why prices rose', 'news.org'), 'Rice: why prices rose');
  assert.equal(cleanTitle('Wikipedia', 'en.wikipedia.org'), 'Wikipedia');
  assert.equal(cleanTitle('Basmati - Wikipedia', 'en.wikipedia.org'), 'Basmati');
});

test('walls are walls', () => {
  assert.ok(looksBlocked('Just a moment...'));
  assert.ok(looksBlocked('Robot Check'));
  assert.ok(!looksBlocked('Rice prices rise'));
});

test('boxes in a note, and stable file names', () => {
  const html = '<p>a</p><div class="lb" data-link-box="" data-url="https://x.org/a?b=1&amp;c=2"></div><div data-link-box data-url="https://y.org/"></div><div data-link-box data-url="https://x.org/a?b=1&amp;c=2"></div>';
  assert.deepEqual(linkBoxUrls(html), ['https://x.org/a?b=1&c=2', 'https://y.org/']);
  assert.equal(hashOf('https://x.org/a'), hashOf('https://x.org/a'));
  assert.notEqual(hashOf('https://x.org/a'), hashOf('https://x.org/b'));
  assert.match(hashOf('x'), /^[0-9a-f]{16}$/);
});

console.log(`linkMeta: ${passed} passed`);
