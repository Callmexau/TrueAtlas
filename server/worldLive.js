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
  politics: /\b(politic|election|vote|government|president|minister|diplomat|parliament|diplomacy|foreign affairs|leader|summit|treaty|sanction)\b/i,
  conflicts: /\b(war|conflict|attack|strike|ceasefire|troops|army|missile|killed|fighting|bomb|invasion|hostage|coup|security|terror)\b/i,
  economy: /\b(econom|market|business|trade|inflation|finance|bank|central bank|interest rate|imf|world bank|gdp|recession|oil|energy|tariff|debt)\b/i,
  science: /\b(science|technology|tech|AI|artificial intelligence|research|scientist|discovery|space|satellite|quantum|cyber|climate|renewable)\b/i,
  health: /\b(health|medical|hospital|disease|virus|vaccine|pandemic|outbreak|who|climate|environment|drought|flood|famine)\b/i,
  sports: /\b(sport|football|world cup|champions league|olympic|afcon|can|nba|formula 1|championship|final)\b/i,
};

const NOISE_TITLE_RE = /\b(celebrity|kardashian|taylor swift|oscars|grammys|box office|netflix|disney|eurovision|royal family|meghan|harry|love island|strictly|quiz:|horoscope|review:|recipe|fashion week|transfer gossip|rumours|gossip|watch live|in pictures:|your photos|podcast:|newsletter|crossword|sudoku|viral video|tiktok|instagram|dating|wedding)\b/i;

const SIGNAL_RULES = [
  { label: 'Crise & Sécurité', score: 5, re: /\b(war|conflict|attack|strike|ceasefire|missile|invasion|hostage|coup|earthquake|tsunami|hurricane|flood|famine|emergency|cyberattack|sanction)\b/i },
  { label: 'Géopolitique', score: 4, re: /\b(president|prime minister|government|parliament|election|summit|treaty|diplom|united nations|\bun\b|\bnato\b|african union|ambassador|referendum)\b/i },
  { label: 'Afrique & Congo', score: 4, re: /\b(africa|african|congo|brazzaville|kinshasa|\bdrc\b|\brdc\b|central africa|cemac|sahel|cameroon|gabon|angola|rwanda|kenya|nigeria|south africa)\b/i },
  { label: 'Économie & Marchés', score: 4, re: /\b(econom|inflation|interest rate|central bank|\bimf\b|world bank|recession|\bgdp\b|tariff|oil|energy|currency|budget|debt|trade deal)\b/i },
  { label: 'Sciences & Tech', score: 4, re: /\b(artificial intelligence|\bai\b|breakthrough|semiconductor|quantum|cybersecurity|space|satellite|nuclear|fusion|climate|emissions)\b/i },
  { label: 'Santé & Climat', score: 4, re: /\b(outbreak|pandemic|vaccine|who|epidemic|disease|drought|wildfire|heatwave|climate change)\b/i },
];

const STOP_WORDS = new Set(['after', 'about', 'against', 'amid', 'before', 'between', 'could', 'during', 'from', 'have', 'into', 'more', 'over', 'says', 'said', 'than', 'that', 'their', 'they', 'this', 'under', 'what', 'when', 'where', 'which', 'while', 'will', 'with', 'would']);

function titleFingerprintWords(title = '') {
  return title
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 4 && !STOP_WORDS.has(w));
}

function isNearDuplicate(title, acceptedWordSets) {
  const words = new Set(titleFingerprintWords(title));
  if (words.size < 3) return false;
  for (const prev of acceptedWordSets) {
    let overlap = 0;
    for (const w of words) {
      if (prev.has(w)) overlap += 1;
    }
    if (overlap >= 3 && overlap / Math.min(words.size, prev.size) >= 0.45) return true;
  }
  acceptedWordSets.push(words);
  return false;
}

export function scoreAndFilterWorldLiveItems(items, selectedTopic = 'all', selectedRegion = 'world', nowMs = Date.now()) {
  const acceptedWordSets = [];
  const scored = [];

  for (const item of items) {
    const title = String(item?.title || '').trim();
    if (!title || title.length < 18) continue;
    if (NOISE_TITLE_RE.test(title)) continue;
    if (selectedTopic === 'all' && item.topic === 'sports' && !/\b(olympic|world cup|afcon)\b/i.test(title)) {
      continue;
    }

    let signalScore = 0;
    const reasons = [];
    for (const rule of SIGNAL_RULES) {
      if (rule.re.test(title)) {
        signalScore += rule.score;
        if (!reasons.length) reasons.push(rule.label);
      }
    }
    if (selectedTopic !== 'all' && TOPIC_MATCHERS[selectedTopic]?.test(title)) {
      signalScore += 3;
    }

    let score = signalScore;
    if (selectedRegion !== 'world' && selectedRegion === item.region) {
      score += 1;
    }

    const publishedTime = Date.parse(item.publishedAt || '');
    const ageHours = Number.isFinite(publishedTime) ? Math.max(0, (nowMs - publishedTime) / 3_600_000) : 72;
    if (signalScore > 0 || selectedTopic === 'sports') {
      if (ageHours < 2) score += 3;
      else if (ageHours < 12) score += 2;
      else if (ageHours < 24) score += 1;
    }

    scored.push({
      ...item,
      signalScore,
      importanceScore: score,
      relevanceReason: reasons[0] || (item.topic === 'sports' ? 'Sport majeur' : 'Actualité clé'),
    });
  }

  scored.sort((a, b) =>
    b.importanceScore - a.importanceScore
    || (Date.parse(b.publishedAt || '') || 0) - (Date.parse(a.publishedAt || '') || 0)
  );

  const minScore = selectedTopic === 'sports' ? 1 : 4;
  let filtered = scored.filter((item) => item.importanceScore >= minScore);
  if (filtered.length < 4 && scored.length > 0) {
    const fallbackPool = scored.filter((item) => item.signalScore > 0);
    filtered = (fallbackPool.length >= 4 ? fallbackPool : scored).slice(0, 8);
  }

  const deduped = [];
  for (const item of filtered) {
    if (!isNearDuplicate(item.title, acceptedWordSets)) {
      deduped.push(item);
    }
    if (deduped.length >= 18) break;
  }
  return deduped;
}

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
  articles = scoreAndFilterWorldLiveItems(articles, selectedTopic, selectedRegion);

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
