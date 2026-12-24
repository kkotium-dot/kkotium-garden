// Run: npx tsx src/lib/naver/cost-put-gate.test.ts
// Calls the real route handlers with a fake Prisma and a fake Naver client, so
// no database or network is touched and every would-be PUT is counted.
import assert from 'node:assert/strict';
import { NextRequest } from 'next/server';
import costUnknown from '../products/cost-unknown.strings.ko.json';

let supplierPrice = 0;
const puts: string[] = [];
const naverCalls: string[] = [];

const row = () => ({
  id: 't', name: '테스트 상품 이름입니다', salePrice: 10000, supplierPrice, naverProductId: '123',
  naverCategoryCode: '50000963', mainImage: 'https://example.com/a.jpg', originCode: '0200037',
  product_options: [], additionalImages: [],
});

(globalThis as any).prisma = {
  product: { findUnique: async () => row(), update: async () => row() },
  storeSettings: { findFirst: async () => ({ releaseAddressId: '1', returnAddressId: '2' }) },
  productEvent: { create: async () => ({}) },
  $queryRaw: async () => [row()],
  $queryRawUnsafe: async () => [],
  $executeRaw: async () => 0,
  $executeRawUnsafe: async () => 0,
};

// The update helpers PUT only when dryRun is not set.
const helper = (name: string) => async (...args: any[]) => {
  naverCalls.push(name);
  const dryRun = args[args.length - 1]?.dryRun === true;
  if (!dryRun) puts.push(name);
  return { dryRun, applied: !dryRun, changedTopLevelFields: ['x'] };
};
const clientPath = require.resolve('./api-client');
require.cache[clientPath] = {
  id: clientPath, filename: clientPath, loaded: true,
  exports: {
    NaverApiError: class extends Error {},
    naverRequest: async (method: string) => { naverCalls.push(method); if (method === 'PUT') puts.push('update'); return {}; },
    getProduct: async () => { naverCalls.push('GET'); return { originProduct: { leafCategoryId: '50000963' } }; },
    uploadImagesToNaver: async (urls: string[]) => { naverCalls.push('UPLOAD'); return urls; },
    checkNaverConnection: async () => ({ ok: true }),
    updateProductPrice: helper('price'),
    updateProductStock: helper('stock'),
    updateProductStatus: helper('status'),
    updateProductAssets: helper('assets'),
    updateProductPriceStatus: helper('sync'),
  },
} as any;

async function main() {
  const update = require('../../app/api/naver/products/update/route');
  const push = require('../../app/api/products/[id]/naver-push/route');
  const status = require('../../app/api/products/[id]/naver-status/route');
  const assets = require('../../app/api/products/[id]/publish-assets/route');
  const sync = require('../../app/api/naver/sync/route');
  const { costPutBlock } = require('./cost-put-gate');

  assert.equal(costPutBlock(0), costUnknown.putBlocked);
  assert.equal(costPutBlock(null), costUnknown.putBlocked);
  assert.equal(costPutBlock(5000), null);
  assert.equal(costPutBlock(0, true), null);

  const call = async (mod: any, body: object) => {
    puts.length = 0;
    naverCalls.length = 0;
    const req = new NextRequest('http://localhost/api', { method: 'POST', body: JSON.stringify(body) });
    const res = await mod.POST(req, { params: { id: 't' } });
    return { status: res.status, json: await res.json(), puts: puts.length, naver: naverCalls.length };
  };
  const go = { dryRun: false, confirm: true };
  const thumb = { thumbUrl: 'https://example.com/a.jpg' };

  // Unknown cost: real writes are refused before any Naver call.
  supplierPrice = 0;
  for (const [mod, body] of [
    [update, { productId: 't', confirm: true }],
    [push, { field: 'price', value: 12000, ...go }],
    [push, { field: 'stock', value: 5, ...go }],
    [status, { target: 'SALE', ...go }],
    [assets, thumb],
  ] as const) {
    const r = await call(mod, body);
    assert.equal(r.status, 409, JSON.stringify(body));
    assert.equal(r.json.error, costUnknown.putBlocked);
    assert.equal(r.naver, 0);
  }

  // Unknown cost: dryRun still previews and says why.
  for (const [mod, body] of [
    [update, { productId: 't', dryRun: true }],
    [update, { productId: 't', dryRun: true, confirm: true }],
    [push, { field: 'price', value: 12000 }],
    [status, { target: 'SALE' }],
    [assets, { ...thumb, dryRun: true }],
  ] as const) {
    const r = await call(mod, body);
    assert.equal(r.status, 200, JSON.stringify(body));
    assert.equal(r.json.wouldBlockRealPut, costUnknown.putBlocked);
    assert.equal(r.puts, 0);
  }

  // Unknown cost: stopping a sale stays open.
  for (const [mod, body] of [
    [push, { field: 'stock', value: 0, ...go }],
    [status, { target: 'OUTOFSTOCK', ...go }],
    [status, { target: 'SUSPENSION', ...go }],
  ] as const) {
    assert.equal((await call(mod, body)).puts, 1, JSON.stringify(body));
  }

  // Bulk sync skips the product; dryRun reports it.
  let r = await call(sync, { manual: true });
  assert.deepEqual([r.puts, r.json.synced, r.json.costBlocked.count], [0, 0, 1]);
  r = await call(sync, { manual: true, dryRun: true });
  assert.deepEqual([r.puts, r.json.costBlocked.reason], [0, costUnknown.putBlocked]);

  // Known cost: nothing changes, including the confirm gate.
  supplierPrice = 5000;
  assert.equal((await call(update, { productId: 't', confirm: true })).puts, 1);
  assert.equal((await call(update, { productId: 't' })).puts, 0);
  assert.equal((await call(push, { field: 'price', value: 12000, ...go })).puts, 1);
  assert.equal((await call(push, { field: 'price', value: 12000, dryRun: false })).puts, 0);
  assert.equal((await call(status, { target: 'SALE', ...go })).puts, 1);
  assert.equal((await call(assets, thumb)).puts, 1);
  assert.equal((await call(sync, { manual: true })).puts, 1);

  console.log('cost put gate: ok');
}

main().catch((e) => { console.error(e); process.exit(1); });
