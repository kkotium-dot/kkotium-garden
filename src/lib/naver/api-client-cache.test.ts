// Regression test: Naver requests must never be served from the Next.js data cache.
// Next 14.2 caches fetch (POST included) inside a GET route handler when the call
// has no `cache` option, so the daily cron kept reading an old store list.
// Offline: the upstream fetch is a counter. Run: npx tsx src/lib/naver/api-client-cache.test.ts
import assert from 'node:assert/strict';
import { AsyncLocalStorage } from 'node:async_hooks';

process.env.NAVER_PROXY_URL = 'http://proxy.invalid';
process.env.PROXY_SECRET = 'dummy';

let upstreamCalls = 0;
globalThis.fetch = (async () => {
  upstreamCalls += 1;
  return new Response(JSON.stringify({ call: upstreamCalls }), { status: 200 });
}) as typeof fetch;
(globalThis as any).AsyncLocalStorage = AsyncLocalStorage;

async function main() {
  const { patchFetch } = require('next/dist/server/lib/patch-fetch');
  const { IncrementalCache } = require('next/dist/server/lib/incremental-cache');

  const als = new AsyncLocalStorage<object>();
  const stored = new Map<string, unknown>();
  const incrementalCache = {
    fetchCacheKey: IncrementalCache.prototype.fetchCacheKey.bind({ fetchCacheKeyPrefix: '' }),
    lock: async () => () => {},
    get: async (key: string) => (stored.has(key) ? { value: stored.get(key), isStale: false } : null),
    set: async (key: string, value: unknown) => { stored.set(key, value); },
  };
  patchFetch({ serverHooks: { DynamicServerError: Error }, staticGenerationAsyncStorage: als });

  const { naverRequest } = await import('./api-client');

  // One run of a GET route handler at request time (revalidate stays false).
  const inGetRoute = <T>(fn: () => Promise<T>) =>
    als.run({ isStaticGeneration: false, urlPathname: '/api/cron/daily', revalidate: false, incrementalCache }, fn);
  const search = () => inGetRoute(() =>
    naverRequest<{ call: number }>('POST', '/v1/products/search', { page: 1, size: 100 }));

  const first = await search();
  const second = await search();
  const third = await search();
  assert.deepEqual([first.call, second.call, third.call], [1, 2, 3], 'the same request must reach Naver every time');
  assert.equal(stored.size, 0, 'nothing may be written to the data cache');
  console.log('api-client-cache: all passed');
}

main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
