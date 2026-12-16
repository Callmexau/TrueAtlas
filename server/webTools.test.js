import assert from 'node:assert/strict';
import test from 'node:test';

import {
  extractReadableHtml,
  fetchWebpage,
  parseSearchRss,
  searchWeb,
  validatePublicWebUrl,
} from './webTools.js';
import { scoreAndFilterWorldLiveItems } from './worldLive.js';

test('validatePublicWebUrl blocks localhost, private IPs, and non-HTTP schemes', () => {
  assert.throws(() => validatePublicWebUrl('http://localhost:3000'), /non autorisé/);
  assert.throws(() => validatePublicWebUrl('http://127.0.0.1/admin'), /non autorisée/);
  assert.throws(() => validatePublicWebUrl('http://192.168.1.10'), /non autorisée/);
  assert.throws(() => validatePublicWebUrl('http://169.254.169.254/latest/meta-data'), /non autorisée/);
  assert.throws(() => validatePublicWebUrl('http://[::1]/'), /non autorisée/);
  assert.throws(() => validatePublicWebUrl('file:///C:/Windows/win.ini'), /protocoles http et https/);

  const valid = validatePublicWebUrl('example.com/article');
  assert.equal(valid.toString(), 'https://example.com/article');
});

test('extractReadableHtml strips scripts/styles and extracts title, description, and body', () => {
  const html = `
    <html>
      <head>
        <title>Actualit&eacute;s Congo &amp; Tech</title>
        <meta name="description" content="Point strat&eacute;gique du jour" />
        <style>.hidden { display: none; }</style>
      </head>
      <body>
        <nav>Menu accueil contact</nav>
        <main>
          <h1>Brazzaville innove</h1>
          <p>Premier paragraphe d&#39;information v&eacute;rifi&eacute;e.</p>
        </main>
        <script>console.log('ignore me');</script>
      </body>
    </html>
  `;
  const parsed = extractReadableHtml(html, 500);
  assert.equal(parsed.title, 'Actualités Congo & Tech');
  assert.equal(parsed.description, 'Point stratégique du jour');
  assert.match(parsed.excerpt, /Brazzaville innove/);
  assert.match(parsed.excerpt, /Premier paragraphe d'information vérifiée\./);
  assert.doesNotMatch(parsed.excerpt, /ignore me/);
  assert.doesNotMatch(parsed.excerpt, /Menu accueil/);
});

test('parseSearchRss parses Bing/News RSS items cleanly', () => {
  const xml = `<?xml version="1.0" encoding="utf-8" ?>
    <rss version="2.0"><channel>
      <item>
        <title>Météo &amp; Climat à Brazzaville</title>
        <link>https://example.org/brazzaville</link>
        <description>Bulletin du jour &lt;b&gt;Congo&lt;/b&gt;.</description>
        <pubDate>Wed, 09 Dec 2026 08:00:00 GMT</pubDate>
      </item>
    </channel></rss>`;
  const items = parseSearchRss(xml, 'Bing', 5);
  assert.equal(items.length, 1);
  assert.equal(items[0].title, 'Météo & Climat à Brazzaville');
  assert.equal(items[0].url, 'https://example.org/brazzaville');
  assert.equal(items[0].snippet, 'Bulletin du jour Congo .');
});

test('searchWeb aggregates results from mocked RSS feeds', async () => {
  const mockFetch = async (url) => {
    if (url.includes('bing.com')) {
      return new Response(
        `<rss><channel><item><title>Résultat Bing</title><link>https://example.com/1</link><description>Extrait 1</description></item></channel></rss>`,
        { status: 200 }
      );
    }
    return new Response(
      `<rss><channel><item><title>Résultat News</title><link>https://example.com/2</link><description>Extrait 2</description><source>AFP</source></item></channel></rss>`,
      { status: 200 }
    );
  };

  const res = await searchWeb('Brazzaville économie', { limit: 4, fetchImpl: mockFetch });
  assert.equal(res.found, true);
  assert.equal(res.results.length, 2);
  assert.equal(res.results[0].title, 'Résultat Bing');
  assert.equal(res.results[1].source, 'AFP');
});

test('fetchWebpage rejects hosts resolving to private IPs and reads public HTML', async () => {
  await assert.rejects(
    () =>
      fetchWebpage('https://internal.example.com', {
        lookupFn: async () => [{ address: '10.0.0.5', family: 4 }],
      }),
    /adresse réseau privée/
  );

  const page = await fetchWebpage('https://public.example.com/info', {
    lookupFn: async () => [{ address: '93.184.216.34', family: 4 }],
    fetchImpl: async () =>
      new Response('<html><head><title>Page Publique</title></head><body><p>Contenu lisible.</p></body></html>', {
        status: 200,
        headers: { 'content-type': 'text/html; charset=utf-8' },
      }),
  });
  assert.equal(page.ok, true);
  assert.equal(page.title, 'Page Publique');
  assert.match(page.excerpt, /Contenu lisible/);
});

test('scoreAndFilterWorldLiveItems excludes noise/gossip and prioritizes high-impact news', () => {
  const now = Date.parse('2026-12-12T09:00:00Z');
  const raw = [
    { topic: 'all', region: 'world', title: 'Celebrity wedding photos go viral on Instagram', link: 'https://bbc.co.uk/1', publishedAt: '2026-12-12T08:45:00Z' },
    { topic: 'all', region: 'world', title: 'Local chef wins regional baking contest in quiet town', link: 'https://bbc.co.uk/1b', publishedAt: '2026-12-12T08:55:00Z' },
    { topic: 'sports', region: 'world', title: 'Premier League transfer gossip: club targets midfielder', link: 'https://bbc.co.uk/2', publishedAt: '2026-12-12T08:40:00Z' },
    { topic: 'all', region: 'africa', title: 'Central Bank announces interest rate hike to curb inflation in Congo', link: 'https://bbc.co.uk/3', publishedAt: '2026-12-12T08:30:00Z' },
    { topic: 'all', region: 'world', title: 'UN summit reaches ceasefire agreement after regional conflict talks', link: 'https://bbc.co.uk/4', publishedAt: '2026-12-12T08:20:00Z' },
    { topic: 'all', region: 'world', title: 'United Nations summit agrees on regional conflict ceasefire deal', link: 'https://bbc.co.uk/5', publishedAt: '2026-12-12T08:10:00Z' },
    { topic: 'all', region: 'world', title: 'IMF warns global trade tariffs could slow economic growth', link: 'https://bbc.co.uk/6', publishedAt: '2026-12-12T08:05:00Z' },
    { topic: 'all', region: 'world', title: 'Earthquake magnitude 7.1 triggers tsunami warning across coast', link: 'https://bbc.co.uk/7', publishedAt: '2026-12-12T08:00:00Z' },
  ];

  const filtered = scoreAndFilterWorldLiveItems(raw, 'all', 'world', now);
  assert.equal(filtered.length, 4);
  assert.deepEqual(
    filtered.map((item) => item.link),
    ['https://bbc.co.uk/4', 'https://bbc.co.uk/3', 'https://bbc.co.uk/7', 'https://bbc.co.uk/6']
  );
  assert.ok(!filtered.some((item) => item.link === 'https://bbc.co.uk/1b'));
  assert.ok(filtered[0].importanceScore >= filtered[1].importanceScore);
  assert.ok(filtered[0].relevanceReason);
});
