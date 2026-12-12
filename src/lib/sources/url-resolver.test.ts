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
// OwnerClan product URL (operator 2026-12-12): selfcode = item code.
ok('https://www.ownerclan.com/V2/product/view.php?selfcode=WFIW2PG', 'OWC', 'WFIW2PG');
ok('http://ownerclan.com/V2/product/view.php?selfcode=wfiw2pg', 'OWC', 'WFIW2PG');
ok('https://www.ownerclan.com/V2/product/view.php?topcate=1&selfcode=WFIW2PG&x=2', 'OWC', 'WFIW2PG');
ok('www.ownerclan.com/V2/product/view.php?selfCode=WFIW2PG', 'OWC', 'WFIW2PG');
ok(' https://www.ownerclan.com/V2/product/view.php?selfcode=WFIW2PG#review ', 'OWC', 'WFIW2PG');
assert.deepEqual(resolveSourceInput('https://www.ownerclan.com/V2/product/view.php?selfcode=WFIW2'), { ok: false, reason: 'owc_url_no_selfcode' });
assert.deepEqual(resolveSourceInput('https://www.ownerclan.com/V2/product/view.php?no=1234567'), { ok: false, reason: 'owc_url_no_selfcode' });
assert.deepEqual(resolveSourceInput('https://www.ownerclan.com/V2/product/view.php?selfcode=WFIW2PG1'), { ok: false, reason: 'owc_url_no_selfcode' });
assert.deepEqual(resolveSourceInput('https://evil-ownerclan.com.example/?selfcode=WFIW2PG'), { ok: false, reason: 'owc_url_no_selfcode' });
assert.deepEqual(resolveSourceInput('W12345'), { ok: false, reason: 'unrecognized' });
assert.deepEqual(resolveSourceInput('https://example.com/?no=12345678'), { ok: false, reason: 'unrecognized' });
assert.equal(platformOfSourceUrl('https://www.ownerclan.com/V2/product/view.php?selfcode=WFOGZEH'), 'OWC');
assert.deepEqual(sourceRefFromUrl('https://www.ownerclan.com/V2/product/view.php?selfcode=WFOGZEH'), { platform: 'OWC', productNo: 'WFOGZEH' });
assert.deepEqual(sourceRefFromUrl('https://domeme.domeggook.com/s/55884601'), { platform: 'DMM', productNo: '55884601' });
assert.equal(sourceRefFromUrl('WFOGZEH'), null);
assert.equal(standardSellerCode({ platform: 'OWC', productNo: 'WFOGZEH' }), 'OWC_WFOGZEH');
console.log('url-resolver: all checks passed');
