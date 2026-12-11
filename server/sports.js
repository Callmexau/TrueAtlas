import { loadConfig } from './config.js';
import { getTrustedCongoTime } from './congoClock.js';

const CACHE_TTL_MS = 90000;
const REQUEST_TIMEOUT_MS = 10000;
const LIVE_STATUSES = new Set(['LIVE', 'IN_PLAY', 'PAUSED', 'SUSPENDED']);

function dateInCongo(epochMs) {
  const parts = new Intl.DateTimeFormat('en', {
    timeZone: 'Africa/Kinshasa',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(epochMs));
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function dateOffset(date, offsetDays) {
  const value = new Date(`${date}T12:00:00Z`);
  value.setUTCDate(value.getUTCDate() + offsetDays);
  return value.toISOString().slice(0, 10);
}

async function fetchJson(fetchImpl, url, headers) {
  const response = await fetchImpl(url, {
    headers: { Accept: 'application/json', ...headers },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

function safeProviderError(error) {
  const message = String(error?.message || '');
  return /^HTTP \d+$/.test(message) ? message : 'réseau indisponible';
}

function inCurrentWindow(match, nowMs) {
  const start = Date.parse(match.startAt);
  if (!Number.isFinite(start)) return false;
  if (match.state === 'live') return true;
  if (match.state === 'finished') return nowMs - start <= 3 * 60 * 60 * 1000;
  return start >= nowMs && start <= nowMs + 24 * 60 * 60 * 1000;
}

function normalizeFootballDataMatch(match) {
  const status = String(match.status || 'UNKNOWN').toUpperCase();
  const score = match.score?.fullTime || {};
  return {
    id: `football-data-${match.id}`,
    sport: 'football',
    competition: match.competition?.name || 'Football',
    homeTeam: match.homeTeam?.name || 'Équipe domicile',
    awayTeam: match.awayTeam?.name || 'Équipe extérieure',
    homeScore: Number.isFinite(score.home) ? score.home : null,
    awayScore: Number.isFinite(score.away) ? score.away : null,
    status,
    state: LIVE_STATUSES.has(status) ? 'live' : status === 'FINISHED' ? 'finished' : 'scheduled',
    startAt: match.utcDate || null,
    minute: Number.isFinite(match.minute) ? match.minute : null,
    source: 'football-data.org',
  };
}

function normalizeOddsMatch(event, nowMs) {
  const startAt = event.commence_time || null;
  const startMs = Date.parse(startAt);
  const scores = Array.isArray(event.scores) ? event.scores : [];
  const scoreFor = (team) => {
    const found = scores.find((score) => score.name === team);
    if (!found || found.score === null || found.score === undefined) return null;
    const value = Number(found.score);
    return Number.isFinite(value) ? value : null;
  };
  const state = event.completed
    ? 'finished'
    : scores.length && Number.isFinite(startMs) && startMs <= nowMs
      ? 'live'
      : 'scheduled';
  return {
    id: `odds-${event.id}`,
    sport: String(event.sport_key || '').startsWith('basketball') ? 'basketball' : 'football',
    competition: event.sport_title || event.sport_key || 'Sport',
    homeTeam: event.home_team || 'Équipe domicile',
    awayTeam: event.away_team || 'Équipe extérieure',
    homeScore: scoreFor(event.home_team),
    awayScore: scoreFor(event.away_team),
    status: event.completed ? 'FINISHED' : state === 'live' ? 'LIVE' : 'SCHEDULED',
    state,
    startAt,
    minute: null,
    source: 'The Odds API',
  };
}

function normalizeBasketballGame(game) {
  const status = String(game.status || 'UNKNOWN');
  const lowerStatus = status.toLowerCase();
  const state = lowerStatus === 'final'
    ? 'finished'
    : /qtr|quarter|halftime|ot/.test(lowerStatus)
      ? 'live'
      : 'scheduled';
  return {
    id: `balldontlie-${game.id}`,
    sport: 'basketball',
    competition: 'NBA',
    homeTeam: game.home_team?.full_name || 'Équipe domicile',
    awayTeam: game.visitor_team?.full_name || 'Équipe extérieure',
    homeScore: Number.isFinite(game.home_team_score) ? game.home_team_score : null,
    awayScore: Number.isFinite(game.visitor_team_score) ? game.visitor_team_score : null,
    status,
    state,
    startAt: game.datetime || (game.date ? `${game.date}T12:00:00Z` : null),
    minute: game.time || null,
    source: 'balldontlie',
  };
}

export function createLiveSportsService({
  getConfig = loadConfig,
  fetchImpl = fetch,
  now = async () => (await getTrustedCongoTime()).now.getTime(),
  cacheTtlMs = CACHE_TTL_MS,
} = {}) {
  let cached = null;
  let cachedAt = 0;
  let cachedKey = '';
  let pending = null;
  let pendingKey = '';

  async function getLiveSports({ forceRefresh = false } = {}) {
    const config = getConfig();
    const hasProviderKey = Boolean(
      config.footballDataApiKey || config.theOddsApiKey || config.ballDontLieApiKey
    );
    if (!hasProviderKey) {
      return {
        updatedAt: null,
        matches: [],
        providerStatus: {
          footballData: { status: 'not_configured' },
          oddsApi: { status: 'not_configured' },
          ballDontLie: { status: 'not_configured' },
        },
        errors: [],
        configurationRequired: true,
        message: 'Aucune clé sportive configurée. Ajoutez vos clés dans les paramètres protégés.',
        cached: false,
      };
    }

    const cacheKey = JSON.stringify([
      config.footballDataApiKey || '',
      config.theOddsApiKey || '',
      config.ballDontLieApiKey || '',
    ]);
    let nowMs;
    try {
      nowMs = await now();
    } catch (error) {
      return { error: `Heure fiable du Congo indisponible pour vérifier les scores : ${error.message}` };
    }
    if (!forceRefresh && cached && cachedKey === cacheKey && nowMs - cachedAt < cacheTtlMs) {
      return { ...cached, cached: true };
    }
    if (pending && pendingKey === cacheKey) return pending;

    cachedKey = cacheKey;
    pendingKey = cacheKey;
    const request = (async () => {
      const date = dateInCongo(nowMs);
      const previousDate = dateOffset(date, -1);
      const providerStatus = {
        footballData: { status: config.footballDataApiKey ? 'loading' : 'not_configured' },
        oddsApi: { status: config.theOddsApiKey ? 'loading' : 'not_configured' },
        ballDontLie: { status: config.ballDontLieApiKey ? 'loading' : 'not_configured' },
      };
      const matchesByProvider = await Promise.all([
        (async () => {
          if (!config.footballDataApiKey) return [];
          try {
            const url = new URL('https://api.football-data.org/v4/matches');
            url.searchParams.set('date', date);
            const data = await fetchJson(fetchImpl, url, { 'X-Auth-Token': config.footballDataApiKey });
            providerStatus.footballData = { status: 'ok' };
            return (data.matches || [])
              .map(normalizeFootballDataMatch)
              .filter((match) => inCurrentWindow(match, nowMs));
          } catch (error) {
            providerStatus.footballData = { status: 'error', error: `football-data.org indisponible (${safeProviderError(error)}).` };
            return [];
          }
        })(),
        (async () => {
          if (!config.theOddsApiKey) return [];
          const results = await Promise.all(['soccer_epl', 'basketball_nba'].map(async (sportKey) => {
            try {
              const url = new URL(`https://api.the-odds-api.com/v4/sports/${sportKey}/scores/`);
              url.searchParams.set('apiKey', config.theOddsApiKey);
              url.searchParams.set('daysFrom', '1');
              const data = await fetchJson(fetchImpl, url);
              return { events: Array.isArray(data) ? data : [], error: '' };
            } catch (error) {
              return { events: [], error: `${sportKey}: ${safeProviderError(error)}` };
            }
          }));
          const events = results.flatMap((result) => result.events);
          const failures = results.map((result) => result.error).filter(Boolean);
          providerStatus.oddsApi = failures.length === 2
            ? { status: 'error', error: `The Odds API indisponible (${failures.join('; ')}).` }
            : failures.length
              ? { status: 'partial', error: `The Odds API partiellement indisponible (${failures.join('; ')}).` }
              : { status: 'ok' };
          return events
            .map((event) => normalizeOddsMatch(event, nowMs))
            .filter((match) => inCurrentWindow(match, nowMs));
        })(),
        (async () => {
          if (!config.ballDontLieApiKey) return [];
          try {
            const url = new URL('https://api.balldontlie.io/v1/games');
            url.searchParams.append('dates[]', date);
            url.searchParams.append('dates[]', previousDate);
            url.searchParams.set('per_page', '100');
            const data = await fetchJson(fetchImpl, url, { Authorization: config.ballDontLieApiKey });
            providerStatus.ballDontLie = { status: 'ok' };
            return (data.data || [])
              .map(normalizeBasketballGame)
              .filter((match) => inCurrentWindow(match, nowMs));
          } catch (error) {
            providerStatus.ballDontLie = { status: 'error', error: `balldontlie indisponible (${safeProviderError(error)}).` };
            return [];
          }
        })(),
      ]);

      const matches = matchesByProvider.flat().sort((a, b) => {
        const rank = { live: 0, scheduled: 1, finished: 2 };
        return rank[a.state] - rank[b.state] || Date.parse(a.startAt) - Date.parse(b.startAt);
      }).slice(0, 40);
      const errors = Object.values(providerStatus)
        .map((provider) => provider.error)
        .filter(Boolean);
      const result = {
        updatedAt: new Date(nowMs).toISOString(),
        matches,
        providerStatus,
        errors,
        configurationRequired: false,
        message: null,
        cached: false,
      };
      cached = result;
      cachedAt = nowMs;
      return result;
    })();

    pending = request;
    try {
      return await request;
    } finally {
      if (pending === request) {
        pending = null;
        pendingKey = '';
      }
    }
  }

  return getLiveSports;
}

export const getLiveSports = createLiveSportsService();
