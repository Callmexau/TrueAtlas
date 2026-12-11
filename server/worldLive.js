import { neutralizeInjectionLines } from './promptGuard.js';

const BBC_BASE = 'https://feeds.bbci.co.uk';

const REGIONS = {
  world: ['news/world/rss.xml'],
  africa: ['news/world/africa/rss.xml'],
  europe: ['news/world/europe/rss.xml'],
  americas: ['news/world/us_and_canada/rss.xml', 'news/world/latin_america/rss.xml'],
  asia: ['news/world/asia/rss.xml'],
  middleeast: ['news/world/middle_east/rss.xml'],
};

const TOPIC_FEEDS = {
  economy: ['news/business/rss.xml'],
  science: ['news/science_and_environment/rss.xml', 'news/technology/rss.xml'],
  health: ['news/health/rss.xml', 'news/science_and_environment/rss.xml'],
  sports: ['sport/rss.xml'],
};

const TOPIC_MATCHERS = {
  politics: /\b(politic|election|vote|government|president|minister|diplomat|parliament|diplomacy|foreign affairs|leader|summit)\b/i,
  conflicts: /\b(war|conflict|attack|strike|ceasefire|troops|army|missile|killed|fighting|bomb|invasion|hostage)\b/i,
  economy: /\b(econom|market|business|trade|inflation|finance|bank|company|companies|stocks|jobs|growth|tariff)\b/i,
  science: /\b(science|technology|tech|AI|artificial intelligence|research|scientist|discovery|space|robot|climate)\b/i,
  health: /\b(health|medical|hospital|disease|virus|vaccine|doctor|climate|environment|pollution|wildlife)\b/i,
  sports: /\b(sport|football|rugby|tennis|cricket|basketball|athlete|championship|tournament|Olympic|Formula 1)\b/i,
};

const cache = new Map();

function decodeXml(value = '') {
  return value
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'");
}

function cleanText(value = '') {
  return decodeXml(value).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
}

function parseFeed(xml, topic, region) {
  const items = [];
  const blocks = xml.match(/<item[\s\S]*?<\/item>/gi) || [];
  for (const block of blocks) {
    const rawTitle = block.match(/<title>([\s\S]*?)<\/title>/i)?.[1];
    const rawLink = block.match(/<link>([\s\S]*?)<\/link>/i)?.[1];
    const rawDate = block.match(/<(?:pubDate|dc:date)>([\s\S]*?)<\/(?:pubDate|dc:date)>/i)?.[1];
    if (!rawTitle || !rawLink) continue;

    let url;
    try {
      url = new URL(decodeXml(rawLink).trim());
    } catch {
      continue;
    }
    if (url.protocol !== 'https:') continue;
    const publishedAt = new Date(decodeXml(rawDate || '').trim());
    items.push({
      topic,
      region,
      title: neutralizeInjectionLines(cleanText(rawTitle)).text,
      link: url.href,
      source: 'BBC News',
      publishedAt: Number.isFinite(publishedAt.getTime()) ? publishedAt.toISOString() : null,
    });
  }
  return items;
}

async function fetchFeed(path, topic, region) {
  const response = await fetch(`${BBC_BASE}/${path}`, {
    headers: { 'User-Agent': 'ATLAS-World-Live/1.0' },
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw new Error(`Le flux ${path} est temporairement indisponible.`);
  const feedTopic = topic === 'all'
    ? path.includes('business') ? 'economy'
      : path.includes('science') || path.includes('technology') ? 'science'
        : path.includes('health') ? 'health'
          : path.startsWith('sport/') ? 'sports' : 'all'
    : topic;
  return parseFeed(await response.text(), feedTopic, region);
}

function getFeedPaths(topic, region) {
  const regionPaths = REGIONS[region];
  if (topic === 'all') {
    return region === 'world'
      ? [...regionPaths, ...Object.values(TOPIC_FEEDS).flat()]
      : regionPaths;
  }
  if (topic === 'economy' || topic === 'science' || topic === 'health' || topic === 'sports') {
    return region === 'world'
      ? [...regionPaths, ...TOPIC_FEEDS[topic]]
      : regionPaths;
  }
  return regionPaths;
}

export async function getWorldLive(topic = 'all', region = 'world', force = false) {
  const selectedTopic = ['all', 'politics', 'conflicts', 'economy', 'science', 'health', 'sports'].includes(topic)
    ? topic
    : 'all';
  const selectedRegion = Object.hasOwn(REGIONS, region) ? region : 'world';
  const cacheKey = `${selectedTopic}:${selectedRegion}`;
  const cached = cache.get(cacheKey);
  if (!force && cached && Date.now() - cached.time < 60 * 1000) return cached.value;

  const paths = [...new Set(getFeedPaths(selectedTopic, selectedRegion))];
  const results = await Promise.allSettled(
    paths.map((path) => fetchFeed(path, selectedTopic, selectedRegion))
  );
  const items = results.flatMap((result) => result.status === 'fulfilled' ? result.value : []);
  const uniqueItems = [...new Map(items.map((item) => [item.link, item])).values()]
    .sort((a, b) => (Date.parse(b.publishedAt || '') || 0) - (Date.parse(a.publishedAt || '') || 0));

  const matcher = TOPIC_MATCHERS[selectedTopic];
  let articles = matcher
    ? uniqueItems.filter((item) => matcher.test(item.title))
    : uniqueItems;

  if (selectedTopic === 'politics' || selectedTopic === 'conflicts') {
    articles = articles.map((item) => ({ ...item, topic: selectedTopic }));
  }
  if (!articles.length && matcher) {
    articles = uniqueItems.slice(0, 20).map((item) => ({ ...item, topic: 'all' }));
  }
  articles = articles.slice(0, 40);

  if (!articles.length && results.every((result) => result.status === 'rejected')) {
    throw new Error('Les sources d’actualités sont momentanément inaccessibles.');
  }

  const value = {
    updatedAt: new Date().toISOString(),
    topic: selectedTopic,
    region: selectedRegion,
    articles,
    failedSources: results.filter((result) => result.status === 'rejected').length,
  };
  cache.set(cacheKey, { time: Date.now(), value });
  return value;
}
