import assert from 'node:assert/strict';
import test from 'node:test';

import { getWorldScout } from './worldScout.js';

test('World Scout includes the latest gold futures price and quote timestamp', async () => {
  const originalFetch = globalThis.fetch;
  const quoteTimestamp = 1_800_000_000;
  globalThis.fetch = async (url) => {
    if (url.includes('news.google.com')) {
      return { ok: true, text: async () => '<rss><channel></channel></rss>' };
    }

    const symbol = decodeURIComponent(new URL(url).pathname.split('/').pop());
    const isGold = symbol === 'GC=F';
    const value = isGold ? 3_743.7 : 100;
    return {
      ok: true,
      json: async () => ({
        chart: {
          result: [{
            meta: { currency: isGold ? 'USD' : 'EUR', regularMarketTime: quoteTimestamp + 120 },
            timestamp: [quoteTimestamp - 86_400, quoteTimestamp],
            indicators: { quote: [{ close: [value - 10, value] }] },
          }],
        },
      }),
    };
  };

  try {
    const result = await getWorldScout('stocks', '', true);
    const gold = result.quotes.find((quote) => quote.label === 'Or (futures)');
    assert.ok(gold);
    assert.equal(gold.value, 3_743.7);
    assert.equal(gold.unit, 'USD/oz');
    assert.equal(gold.quotedAt, new Date((quoteTimestamp + 120) * 1000).toISOString());
  } finally {
    globalThis.fetch = originalFetch;
  }
});
