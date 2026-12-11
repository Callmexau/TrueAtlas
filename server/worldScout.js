import { neutralizeInjectionLines } from './promptGuard.js';

const CATEGORY_QUERIES = {
  public: 'appel d’offres marchés publics opportunités internationales',
  commercial: 'nouveaux marchés expansion commerciale opportunités business mondial',
  economics: 'nouvelle opportunité économique marché émergent investissement',
  revenue: 'idée légale activité rentable petite entreprise revenus en ligne',
  stocks: 'bourse marchés financiers mouvements marchés actions',
};

const WATCH_SYMBOLS = [
  { symbol: '^FCHI', label: 'CAC 40' },
  { symbol: '^GSPC', label: 'S&P 500' },
  { symbol: 'EURUSD=X', label: 'EUR/USD' },
];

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

function stripTags(value = '') {
  return decodeXml(value).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
}

function parseRss(xml, category, limit = 8) {
  const items = [];
  const blocks = xml.match(/<item[\s\S]*?<\/item>/gi) || [];
  for (const block of blocks.slice(0, limit)) {
    const title = block.match(/<title>([\s\S]*?)<\/title>/i)?.[1];
    const link = block.match(/<link>([\s\S]*?)<\/link>/i)?.[1];
    const published = block.match(/<(?:pubDate|dc:date)>([\s\S]*?)<\/(?:pubDate|dc:date)>/i)?.[1];
    const source = block.match(/<source[^>]*>([\s\S]*?)<\/source>/i)?.[1];
    if (!title || !link) continue;
    const date = new Date(decodeXml(published || '').trim());
    items.push({
      category,
      title: neutralizeInjectionLines(stripTags(title)).text,
      link: decodeXml(link).trim(),
      source: neutralizeInjectionLines(stripTags(source || 'Source mondiale')).text,
      publishedAt: Number.isFinite(date.getTime()) ? date.toISOString() : null,
    });
  }
  return items;
}

async function fetchGoogleNews(category, query, limit) {
  const url = `https://news.google.com/rss/search?q=${encodeURIComponent(query)}&hl=fr&gl=FR&ceid=FR:fr`;
  const response = await fetch(url, {
    headers: { 'User-Agent': 'ATLAS-World-Scout/1.0' },
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw new Error(`Flux ${category} indisponible.`);
  return parseRss(await response.text(), category, limit);
}

async function fetchMarketQuotes() {
  const quotes = [];
  for (const item of WATCH_SYMBOLS) {
    try {
      const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(item.symbol)}?range=5d&interval=1d`;
      const response = await fetch(url, { signal: AbortSignal.timeout(10000) });
      if (!response.ok) continue;
      const data = await response.json();
      const result = data.chart?.result?.[0];
      const closes = result?.indicators?.quote?.[0]?.close?.filter(Number.isFinite) || [];
      if (closes.length < 2) continue;
      const previous = closes.at(-2);
      const latest = closes.at(-1);
      quotes.push({
        label: item.label,
        value: Number(latest.toFixed(2)),
        changePercent: Number((((latest - previous) / previous) * 100).toFixed(2)),
      });
    } catch {
      // Keep partial market data instead of failing the whole widget.
    }
  }
  return quotes;
}

function revenueIdeas() {
  return [
    {
      category: 'revenue',
      title: 'Créer un service local d’audit numérique pour PME',
      source: 'Idée de stratégie légale',
      publishedAt: null,
      link: 'https://www.google.com/search?q=audit+num%C3%A9rique+PME+service+local',
      description: 'Automatisation, sécurité, présence en ligne et conformité accessibles aux petites entreprises.',
    },
    {
      category: 'revenue',
      title: 'Agrégation de données réglementaires sectorielles',
      source: 'Idée de stratégie légale',
      publishedAt: null,
      link: 'https://www.google.com/search?q=veille+r%C3%A9glementaire+entreprises+abonnement',
      description: 'Veille commerciale, réglementaire et documentaire vendue sous forme d’abonnement.',
    },
  ];
}

export async function getWorldScout(category = 'all', query = '', force = false) {
  const cleanCategory = String(category || 'all').toLowerCase();
  const cleanQuery = String(query || '').trim();
  const cacheKey = `${cleanCategory}:${cleanQuery}`.toLowerCase();
  const cached = cache.get(cacheKey);
  if (!force && cached && Date.now() - cached.time < 10 * 60 * 1000) return cached.value;

  const categories = cleanCategory === 'all'
    ? Object.keys(CATEGORY_QUERIES)
    : cleanCategory in CATEGORY_QUERIES
      ? [cleanCategory]
      : Object.keys(CATEGORY_QUERIES);

  let opportunities = [];
  const failedCategories = [];
  if (cleanCategory === 'revenue') {
    opportunities = revenueIdeas();
  } else {
    await Promise.all(categories.map(async (name) => {
      try {
        const search = cleanQuery
          ? `${cleanQuery} ${CATEGORY_QUERIES[name]}`
          : CATEGORY_QUERIES[name];
        opportunities.push(...await fetchGoogleNews(name, search, 5));
      } catch {
        failedCategories.push(name);
      }
    }));
  }

  const quotes = categories.includes('stocks') || cleanCategory === 'all'
    ? await fetchMarketQuotes()
    : [];
  const sourceWarnings = [...new Set(failedCategories)];
  if ((categories.includes('stocks') || cleanCategory === 'all') && quotes.length < WATCH_SYMBOLS.length) {
    sourceWarnings.push('cotations boursières partielles');
  }
  if (cleanCategory !== 'revenue' && failedCategories.length === categories.length &&
      !opportunities.length && !quotes.length) {
    throw new Error('Les sources de World Scout sont momentanément inaccessibles.');
  }

  opportunities = opportunities
    .sort((a, b) => (b.publishedAt ? Date.parse(b.publishedAt) : 0) - (a.publishedAt ? Date.parse(a.publishedAt) : 0))
    .slice(0, 18);

  const value = {
    updatedAt: new Date().toISOString(),
    category: cleanCategory,
    query: cleanQuery,
    opportunities,
    quotes,
    sourceWarnings,
    disclaimer: 'Informations à vérifier avant décision. Elles ne constituent ni conseil en investissement ni garantie de rendement.',
  };
  cache.set(cacheKey, { time: Date.now(), value });
  return value;
}
