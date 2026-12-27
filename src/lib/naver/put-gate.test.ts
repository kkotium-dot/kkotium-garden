// Run: npx tsx src/lib/naver/put-gate.test.ts
// Calls the real route handlers with a stubbed DB. No network: fetch throws and
// no Naver credentials are loaded, so a missing gate cannot reach the store.
import assert from 'node:assert/strict';
import { NextRequest } from 'next/server';

delete process.env.NAVER_CLIENT_ID;
delete process.env.NAVER_CLIENT_SECRET;
delete process.env.CRON_SECRET;
let fetched = 0;
globalThis.fetch = (async () => { fetched += 1; throw new Error('network disabled in test'); }) as typeof fetch;

async function main() {
  const { prisma } = await import('@/lib/prisma');
  const { costPutBlockReason, COST_UNKNOWN_STAGE } = await import('./put-gate');

  assert.equal(costPutBlockReason(5000), null);
  for (const v of [0, null, undefined]) assert.ok(costPutBlockReason(v));
  const reason = costPutBlockReason(0);

  const row = {
    id: 't', name: '테스트 상품 이름입니다', naverProductId: '123', supplierPrice: 0, salePrice: 10000,
    product_options: [], images: [], keywords: [], tags: [], originCode: '0200037', naverCategoryCode: '50000963',
  };
  const db = prisma as any;
  db.product = { findUnique: async () => row, update: async () => { throw new Error('DB write in test'); } };
  db.storeSettings = {
    findFirst: async () => ({ releaseAddressId: '1', returnAddressId: '2' }),
    findUnique: async () => ({ releaseAddressId: '1', returnAddressId: '2' }),
  };

  const req = (body: unknown) =>
    new NextRequest('http://localhost/t', { method: 'POST', body: JSON.stringify(body) });
  const ctx = { params: { id: 't' } };
  const blocked = async (res: Response) => {
    const j = await res.json();
    assert.equal(res.status, 409);
    assert.equal(j.error, reason);
    assert.equal(j.stage ?? j.detail?.stage, COST_UNKNOWN_STAGE);
  };

  const update = await import('@/app/api/naver/products/update/route');
  const push = await import('@/app/api/products/[id]/naver-push/route');
  const status = await import('@/app/api/products/[id]/naver-status/route');
  const assets = await import('@/app/api/products/[id]/publish-assets/route');

  // Real writes are refused before any network call.
  await blocked(await update.POST(req({ productId: 't', confirm: true })));
  await blocked(await push.POST(req({ field: 'price', value: 9000, dryRun: false, confirm: true }), ctx));
  await blocked(await push.POST(req({ field: 'stock', value: 5, dryRun: false, confirm: true }), ctx));
  await blocked(await status.POST(req({ target: 'SALE', dryRun: false, confirm: true }), ctx));
  await blocked(await assets.POST(req({ detailUrl: 'https://example.com/a.jpg' }), ctx));
  assert.equal(fetched, 0);

  // The update dry run still runs and says why (cost first).
  const dry = await (await update.POST(req({ productId: 't', dryRun: true }))).json();
  assert.equal(dry.success, true);
  assert.equal(dry.dryRun, true);
  assert.ok(dry.wouldBlockRealPut.startsWith(reason));

  // Stopping a sale is not gated: it gets past the gate and fails on the (absent) network.
  for (const res of [
    await status.POST(req({ target: 'SUSPENSION', dryRun: true }), ctx),
    await push.POST(req({ field: 'stock', value: 0, dryRun: true }), ctx),
  ]) {
    const j = await res.json();
    assert.equal(res.status, 502);
    assert.notEqual(j.stage, COST_UNKNOWN_STAGE);
  }

  console.log('put-gate: ok');
  process.exit(0);
}

main().catch((e) => { console.error(e); process.exit(1); });
