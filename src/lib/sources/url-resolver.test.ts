// url-resolver tests. Run: `npx tsx src/lib/sources/url-resolver.test.ts`.
import assert from 'node:assert/strict';
import { resolveSourceInput, sourceRefFromUrl, platformOfSourceUrl, standardSellerCode } from './url-resolver';

const ok = (raw: string, platform: string, no: string) => {
  const r = resolveSourceInput(raw);
  assert.equal(r.ok, true, raw);
  if (r.ok === true) { assert.equal(r.platform, platform, raw); assert.equal(r.productNo, no, raw); }
};
ok('https://domeme.domeggook.com/s/55884601', 'DMM', '55884601');
ok('https://domeggook.com/main/item/itemView.php?uid=12345678', 'DMM', '12345678');
ok('55884601', 'DMM', '55884601');
ok(' wfogzeh ', 'OWC', 'WFOGZEH');
ok('W82AF8B', 'OWC', 'W82AF8B');
assert.deepEqual(resolveSourceInput(''), { ok: false, reason: 'empty' });
assert.deepEqual(resolveSourceInput('https://www.ownerclan.com/V2/product/view.php?selfcode=WFOGZEH'), { ok: false, reason: 'owc_url_not_supported_yet' });
assert.deepEqual(resolveSourceInput('W12345'), { ok: false, reason: 'unrecognized' });
assert.deepEqual(resolveSourceInput('https://example.com/?no=12345678'), { ok: false, reason: 'unrecognized' });
assert.equal(platformOfSourceUrl('https://www.ownerclan.com/V2/product/view.php?selfcode=WFOGZEH'), 'OWC');
assert.deepEqual(sourceRefFromUrl('https://www.ownerclan.com/V2/product/view.php?selfcode=WFOGZEH'), { platform: 'OWC', productNo: 'WFOGZEH' });
assert.deepEqual(sourceRefFromUrl('https://domeme.domeggook.com/s/55884601'), { platform: 'DMM', productNo: '55884601' });
assert.equal(sourceRefFromUrl('WFOGZEH'), null);
assert.equal(standardSellerCode({ platform: 'OWC', productNo: 'WFOGZEH' }), 'OWC_WFOGZEH');
console.log('url-resolver: all checks passed');
