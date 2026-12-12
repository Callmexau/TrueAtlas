import assert from 'node:assert/strict';
import test from 'node:test';

import { convertCurrency } from './marketRates.js';

const quotedAt = 1_800_000_000;

function chartResponse(symbol, value, currency = 'USD') {
  const previous = value * 0.99;
  return {
    ok: true,
    json: async () => ({
      chart: {
        result: [{
          meta: { currency, regularMarketTime: quotedAt + 120 },
          timestamp: [quotedAt - 300, quotedAt],
          indicators: { quote: [{ close: [previous, value] }] },
        }],
      },
    }),
  };
}

test('currency conversion uses a direct quote and reports its timestamp', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    assert.match(decodeURIComponent(url), /EURXAF=X/);
    return chartResponse('EURXAF=X', 656, 'XAF');
  };

  try {
    const result = await convertCurrency(25, 'eur', 'xaf');
    assert.equal(result.convertedAmount, 16400);
    assert.equal(result.rate, 656);
    assert.equal(result.method, 'direct');
    assert.equal(result.quotedAt, new Date((quotedAt + 120) * 1000).toISOString());
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('currency conversion inverts an available reverse quote', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const decoded = decodeURIComponent(url);
    if (decoded.includes('XAFEUR=X')) return { ok: false, status: 404 };
    assert.match(decoded, /EURXAF=X/);
    return chartResponse('EURXAF=X', 656, 'XAF');
  };

  try {
    const result = await convertCurrency(656, 'XAF', 'EUR');
    assert.equal(result.convertedAmount, 1);
    assert.equal(result.method, 'inverse');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('currency conversion can calculate a cross rate through USD', async () => {
  const originalFetch = globalThis.fetch;
  const rates = { EURUSD: 1.1, GBPUSD: 1.25 };
  globalThis.fetch = async (url) => {
    const decoded = decodeURIComponent(url);
    const symbol = Object.keys(rates).find((key) => decoded.includes(`${key}=X`));
    if (!symbol) return { ok: false, status: 404 };
    return chartResponse(`${symbol}=X`, rates[symbol], 'USD');
  };

  try {
    const result = await convertCurrency(100, 'EUR', 'GBP');
    assert.equal(result.convertedAmount, 88);
    assert.equal(result.method, 'cross');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('currency conversion rejects invalid amounts and codes before requesting a quote', async () => {
  const originalFetch = globalThis.fetch;
  let fetchCalled = false;
  globalThis.fetch = async () => {
    fetchCalled = true;
    throw new Error('Unexpected quote request.');
  };

  try {
    await assert.rejects(() => convertCurrency(-1, 'EUR', 'XAF'), /nombre positif ou nul/);
    await assert.rejects(() => convertCurrency(1, 'EURO', 'XAF'), /codes de devise ISO/);
    assert.equal(fetchCalled, false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
