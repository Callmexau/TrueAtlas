const QUOTE_CACHE_MS = 20_000;
const quoteCache = new Map();

export async function getYahooChartQuote(symbol, { range = '5d', interval = '1d' } = {}) {
  if (!/^[A-Z0-9^.=!-]+$/i.test(symbol)) {
    throw new Error('Symbole de cotation invalide.');
  }

  const cacheKey = `${symbol}:${range}:${interval}`;
  const cached = quoteCache.get(cacheKey);
  if (cached && Date.now() - cached.cachedAt < QUOTE_CACHE_MS) {
    return cached.quote;
  }

  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=${encodeURIComponent(range)}&interval=${encodeURIComponent(interval)}`;
  const response = await fetch(url, { signal: AbortSignal.timeout(10000) });
  if (!response.ok) {
    throw new Error(`Cotation indisponible (${response.status}).`);
  }

  const data = await response.json();
  const result = data.chart?.result?.[0];
  if (data.chart?.error || !result) {
    throw new Error('Le fournisseur n’a retourné aucune cotation.');
  }

  const closes = result.indicators?.quote?.[0]?.close || [];
  const timestamps = result.timestamp || [];
  const points = closes
    .map((value, index) => ({
      value,
      timestamp: timestamps[index],
    }))
    .filter((point) => Number.isFinite(point.value) && Number.isFinite(point.timestamp));
  const latest = points.at(-1);
  if (!latest || latest.value <= 0) {
    throw new Error('Aucun cours récent disponible.');
  }

  const quote = {
    value: latest.value,
    previous: points.length > 1 ? points.at(-2).value : null,
    currency: result.meta?.currency || '',
    quotedAt: new Date(
      (Number.isFinite(result.meta?.regularMarketTime) ? result.meta.regularMarketTime : latest.timestamp) * 1000
    ).toISOString(),
  };
  quoteCache.set(cacheKey, { cachedAt: Date.now(), quote });
  return quote;
}

async function tryGetYahooPairRate(baseCurrency, quoteCurrency) {
  try {
    const quote = await getYahooChartQuote(`${baseCurrency}${quoteCurrency}=X`, {
      range: '1d',
      interval: '5m',
    });
    return { rate: quote.value, quotedAt: quote.quotedAt };
  } catch {
    return null;
  }
}

async function getCurrencyValueInUsd(currency) {
  if (currency === 'USD') return { rate: 1, quotedAt: null };

  const direct = await tryGetYahooPairRate(currency, 'USD');
  if (direct) return direct;

  const inverse = await tryGetYahooPairRate('USD', currency);
  if (inverse) return { rate: 1 / inverse.rate, quotedAt: inverse.quotedAt };

  return null;
}

async function getExchangeRate(fromCurrency, toCurrency) {
  const direct = await tryGetYahooPairRate(fromCurrency, toCurrency);
  if (direct) return { ...direct, method: 'direct' };

  const inverse = await tryGetYahooPairRate(toCurrency, fromCurrency);
  if (inverse) {
    return { rate: 1 / inverse.rate, quotedAt: inverse.quotedAt, method: 'inverse' };
  }

  const [fromUsd, toUsd] = await Promise.all([
    getCurrencyValueInUsd(fromCurrency),
    getCurrencyValueInUsd(toCurrency),
  ]);
  if (!fromUsd || !toUsd) {
    throw new Error(`Aucun cours disponible pour convertir ${fromCurrency} en ${toCurrency}.`);
  }

  const timestamps = [fromUsd.quotedAt, toUsd.quotedAt].filter(Boolean).map(Date.parse);
  return {
    rate: fromUsd.rate / toUsd.rate,
    quotedAt: timestamps.length ? new Date(Math.min(...timestamps)).toISOString() : new Date().toISOString(),
    method: 'cross',
  };
}

export async function convertCurrency(amountInput, fromInput, toInput) {
  const amount = Number(amountInput);
  const fromCurrency = String(fromInput || '').trim().toUpperCase();
  const toCurrency = String(toInput || '').trim().toUpperCase();

  if (!Number.isFinite(amount) || amount < 0) {
    throw new Error('Le montant à convertir doit être un nombre positif ou nul.');
  }
  if (!/^[A-Z]{3}$/.test(fromCurrency) || !/^[A-Z]{3}$/.test(toCurrency)) {
    throw new Error('Utilisez les codes de devise ISO à trois lettres, par exemple EUR, USD ou XAF.');
  }

  const exchange = fromCurrency === toCurrency
    ? { rate: 1, quotedAt: new Date().toISOString(), method: 'identity' }
    : await getExchangeRate(fromCurrency, toCurrency);

  return {
    amount,
    fromCurrency,
    toCurrency,
    rate: exchange.rate,
    convertedAmount: Number((amount * exchange.rate).toPrecision(12)),
    quotedAt: exchange.quotedAt,
    provider: exchange.method === 'identity' ? 'Atlas' : 'Yahoo Finance',
    method: exchange.method,
    disclaimer: exchange.method === 'identity'
      ? 'Les devises sont identiques; aucune cotation externe n’est nécessaire.'
      : 'Cours indicatif susceptible d’être retardé; le dernier cours peut correspondre à la clôture du marché.',
  };
}
