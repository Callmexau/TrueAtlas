import assert from 'node:assert/strict';
import test from 'node:test';
import { createCongoClock } from './congoClock.js';

function makeResponse(date) {
  return {
    ok: true,
    status: 204,
    headers: { get: (name) => name.toLowerCase() === 'date' ? date : null },
  };
}

test('Congo time comes from network Date headers and advances monotonically', async () => {
  let monotonicMs = 0;
  let requests = 0;
  const clock = createCongoClock({
    monotonicNow: () => monotonicMs,
    fetchImpl: async () => {
      requests += 1;
      return makeResponse('Wed, 09 Dec 2026 14:04:35 GMT');
    },
  });

  const first = await clock();
  assert.equal(first.now.toISOString(), '2026-12-09T14:04:35.000Z');
  assert.equal(first.synchronized, true);

  monotonicMs = 2500;
  const second = await clock();
  assert.equal(second.now.toISOString(), '2026-12-09T14:04:37.500Z');
  assert.equal(requests, 2);
});

test('the clock rejects conflicting providers instead of trusting the device clock', async () => {
  const clock = createCongoClock({
    monotonicNow: () => 0,
    fetchImpl: async (url) => makeResponse(
      url.includes('google.com')
        ? 'Wed, 09 Dec 2026 14:04:35 GMT'
        : 'Wed, 09 Dec 2026 15:04:35 GMT',
    ),
  });

  await assert.rejects(clock(), (error) => {
    assert.match(error.cause.message, /sources horaires réseau sont en désaccord/);
    return true;
  });
});

test('a recent trusted sync is extrapolated during a temporary outage', async () => {
  let monotonicMs = 0;
  let online = true;
  const clock = createCongoClock({
    monotonicNow: () => monotonicMs,
    fetchImpl: async () => {
      if (!online) throw new Error('network unavailable');
      return makeResponse('Wed, 09 Dec 2026 14:04:35 GMT');
    },
  });

  await clock();
  online = false;
  monotonicMs = 120_000;
  const stale = await clock();
  assert.equal(stale.synchronized, false);
  assert.equal(stale.now.toISOString(), '2026-12-09T14:06:35.000Z');
});

test('the clock fails explicitly if no trusted sync exists', async () => {
  const clock = createCongoClock({
    fetchImpl: async () => { throw new Error('network unavailable'); },
  });

  await assert.rejects(clock(), /l’horloge de cet appareil n’est pas utilisée/);
});
