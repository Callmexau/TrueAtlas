import { performance } from 'node:perf_hooks';

const TIME_PROVIDERS = [
  { name: 'Google', url: 'https://www.google.com/generate_204' },
  { name: 'Cloudflare', url: 'https://www.cloudflare.com/cdn-cgi/trace' },
];
const SYNC_INTERVAL_MS = 60_000;
const MAX_STALE_MS = 6 * 60 * 60 * 1000;
const PROVIDER_TOLERANCE_MS = 90_000;

export function createCongoClock({
  fetchImpl = (...args) => globalThis.fetch(...args),
  monotonicNow = () => performance.now(),
} = {}) {
  let latestSync = null;
  let pendingSync = null;

  async function synchronize() {
    const results = await Promise.allSettled(TIME_PROVIDERS.map(async (provider) => {
      const requestStartedAt = monotonicNow();
      const response = await fetchImpl(provider.url, {
        cache: 'no-store',
        headers: { 'cache-control': 'no-cache' },
        signal: AbortSignal.timeout(6000),
      });
      if (!response.ok) throw new Error(`${provider.name} a répondu ${response.status}.`);
      const serverDate = Date.parse(response.headers.get('date') || '');
      if (!Number.isFinite(serverDate)) throw new Error(`${provider.name} n’a pas fourni d’heure HTTP valide.`);
      const receivedAt = monotonicNow();
      return {
        provider: provider.name,
        epochAtReceive: serverDate + Math.max(0, receivedAt - requestStartedAt) / 2,
        roundTripMs: Math.max(0, receivedAt - requestStartedAt),
      };
    }));

    const available = results
      .filter((result) => result.status === 'fulfilled')
      .map((result) => result.value);
    if (!available.length) {
      const errors = results
        .filter((result) => result.status === 'rejected')
        .map((result) => result.reason.message)
        .join(' ');
      throw new Error(`Aucune source horaire réseau n’est disponible. ${errors}`);
    }

    if (available.length > 1) {
      const spread = Math.max(...available.map((result) => result.epochAtReceive))
        - Math.min(...available.map((result) => result.epochAtReceive));
      if (spread > PROVIDER_TOLERANCE_MS) {
        throw new Error('Les sources horaires réseau sont en désaccord; l’heure locale n’est pas utilisée.');
      }
    }

    const best = available.sort((a, b) => a.roundTripMs - b.roundTripMs)[0];
    latestSync = {
      epochAtSync: best.epochAtReceive,
      monotonicAtSync: monotonicNow(),
      provider: best.provider,
    };
  }

  function getSnapshot(synchronized, syncAgeMs) {
    const elapsed = Math.max(0, monotonicNow() - latestSync.monotonicAtSync);
    return {
      now: new Date(latestSync.epochAtSync + elapsed),
      synchronized,
      syncAgeMs,
      provider: latestSync.provider,
    };
  }

  return async function getCongoTime() {
    let syncAgeMs = latestSync ? Math.max(0, monotonicNow() - latestSync.monotonicAtSync) : Infinity;
    if (!latestSync || syncAgeMs >= SYNC_INTERVAL_MS) {
      if (!pendingSync) {
        pendingSync = synchronize().finally(() => {
          pendingSync = null;
        });
      }
      try {
        await pendingSync;
      } catch (error) {
        if (!latestSync || syncAgeMs > MAX_STALE_MS) {
          throw new Error(
            'L’heure du Congo ne peut pas être synchronisée; l’horloge de cet appareil n’est pas utilisée.',
            { cause: error },
          );
        }
      }
      syncAgeMs = Math.max(0, monotonicNow() - latestSync.monotonicAtSync);
    }
    return getSnapshot(syncAgeMs < SYNC_INTERVAL_MS, syncAgeMs);
  };
}

const getSharedCongoTime = createCongoClock();

export async function getTrustedCongoTime() {
  return getSharedCongoTime();
}
