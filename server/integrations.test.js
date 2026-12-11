import assert from 'node:assert/strict';
import test from 'node:test';

import { sendResendEmail } from './resend.js';
import { createLiveSportsService } from './sports.js';

test('Resend sends a validated plain-text email through the server credential', async () => {
  let request;
  const result = await sendResendEmail(
    { to: 'user@example.com', subject: 'Brief', text: 'Bonjour.' },
    { resendApiKey: 'resend-secret', resendFromEmail: 'atlas@example.com' },
    async (url, options) => {
      request = { url, options };
      return { ok: true, status: 200, json: async () => ({ id: 'email-123' }) };
    },
  );

  assert.deepEqual(result, { sent: true, id: 'email-123' });
  assert.equal(request.url, 'https://api.resend.com/emails');
  assert.equal(request.options.headers.Authorization, 'Bearer resend-secret');
  assert.deepEqual(JSON.parse(request.options.body), {
    from: 'atlas@example.com',
    to: ['user@example.com'],
    subject: 'Brief',
    text: 'Bonjour.',
  });
});

test('Resend rejects invalid recipients before making a network request', async () => {
  let called = false;
  const result = await sendResendEmail(
    { to: 'not-an-email', subject: 'Brief', text: 'Bonjour.' },
    { resendApiKey: 'resend-secret', resendFromEmail: 'atlas@example.com' },
    async () => {
      called = true;
      throw new Error('Should not be called');
    },
  );

  assert.match(result.error, /destinataire invalide/);
  assert.equal(called, false);
});

test('Resend does not report success without a verifiable provider id', async () => {
  const result = await sendResendEmail(
    { to: 'user@example.com', subject: 'Brief', text: 'Bonjour.' },
    { resendApiKey: 'resend-secret', resendFromEmail: 'atlas@example.com' },
    async () => ({ ok: true, status: 200, json: async () => ({}) }),
  );

  assert.match(result.error, /confirmation d’envoi/);
});

test('sports providers normalize current matches and reuse the short cache', async () => {
  const fixedNow = Date.parse('2025-01-05T13:00:00.000Z');
  const config = {
    footballDataApiKey: 'football-secret',
    theOddsApiKey: 'odds-secret',
    ballDontLieApiKey: 'basketball-secret',
  };
  let calls = 0;
  const getSports = createLiveSportsService({
    getConfig: () => config,
    now: () => fixedNow,
    fetchImpl: async (input, options) => {
      calls += 1;
      const url = new URL(input);
      if (url.hostname === 'api.football-data.org') {
        assert.equal(options.headers['X-Auth-Token'], config.footballDataApiKey);
        return {
          ok: true,
          json: async () => ({
            matches: [{
              id: 7,
              status: 'IN_PLAY',
              minute: 62,
              utcDate: '2025-01-05T12:00:00.000Z',
              competition: { name: 'Ligue 1' },
              homeTeam: { name: 'Paris' },
              awayTeam: { name: 'Marseille' },
              score: { fullTime: { home: 2, away: 1 } },
            }],
          }),
        };
      }
      if (url.hostname === 'api.the-odds-api.com') {
        assert.equal(url.searchParams.get('apiKey'), config.theOddsApiKey);
        if (url.pathname.includes('soccer_epl')) {
          return {
            ok: true,
            json: async () => [{
              id: 'epl-1',
              sport_key: 'soccer_epl',
              sport_title: 'Premier League',
              commence_time: '2025-01-05T12:00:00.000Z',
              completed: false,
              home_team: 'Arsenal',
              away_team: 'Chelsea',
              scores: [{ name: 'Arsenal', score: '1' }, { name: 'Chelsea', score: '0' }],
            }],
          };
        }
        return { ok: true, json: async () => [] };
      }
      assert.equal(url.hostname, 'api.balldontlie.io');
      assert.equal(options.headers.Authorization, config.ballDontLieApiKey);
      return {
        ok: true,
        json: async () => ({
          data: [{
            id: 15,
            status: '3rd Qtr',
            time: '5:10',
            datetime: '2025-01-05T12:30:00.000Z',
            home_team_score: 80,
            visitor_team_score: 74,
            home_team: { full_name: 'Boston Celtics' },
            visitor_team: { full_name: 'New York Knicks' },
          }],
        }),
      };
    },
  });

  const first = await getSports();
  assert.equal(first.matches.length, 3);
  assert.equal(first.matches[0].state, 'live');
  assert.deepEqual(first.matches[0].source, 'football-data.org');
  assert.equal(first.providerStatus.oddsApi.status, 'ok');
  assert.doesNotMatch(JSON.stringify(first), /football-secret|odds-secret|basketball-secret/);

  const second = await getSports();
  assert.equal(second.cached, true);
  assert.equal(calls, 4);
});

test('sports results retain successful providers when another API is partially unavailable', async () => {
  const getSports = createLiveSportsService({
    getConfig: () => ({ theOddsApiKey: 'odds-secret' }),
    now: () => Date.parse('2025-01-05T13:00:00.000Z'),
    fetchImpl: async (input) => {
      const url = new URL(input);
      if (url.pathname.includes('soccer_epl')) return { ok: false, status: 429 };
      return {
        ok: true,
        json: async () => [{
          id: 'nba-1',
          sport_key: 'basketball_nba',
          sport_title: 'NBA',
          commence_time: '2025-01-05T12:00:00.000Z',
          completed: false,
          home_team: 'Boston',
          away_team: 'New York',
          scores: [{ name: 'Boston', score: '90' }, { name: 'New York', score: '86' }],
        }],
      };
    },
  });

  const result = await getSports();
  assert.equal(result.providerStatus.oddsApi.status, 'partial');
  assert.equal(result.matches.length, 1);
  assert.equal(result.matches[0].sport, 'basketball');
  assert.equal(result.errors.length, 1);
});

test('sports clearly reports missing keys without relying on the machine clock', async () => {
  const getSports = createLiveSportsService({
    getConfig: () => ({}),
    now: () => {
      throw new Error('Clock should not be read');
    },
  });

  const result = await getSports();
  assert.equal(result.configurationRequired, true);
  assert.match(result.message, /Aucune clé sportive configurée/);
});
