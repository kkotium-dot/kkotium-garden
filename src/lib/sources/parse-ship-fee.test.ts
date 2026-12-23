// Run: npx tsx src/lib/sources/parse-ship-fee.test.ts
import assert from 'node:assert/strict';
import { parseShipFee } from './parse-ship-fee';

const tbl = (type: string, t: string) => ({ pay: '선결제', dome: { type, tbl: t }, supply: { type, tbl: t } });

// quantity tables: one-unit order = first segment fee
assert.equal(parseShipFee(tbl('수량별비례', '1+3500|1+3500')), 3500);
assert.equal(parseShipFee(tbl('수량별비례', '50+3000|50+3000')), 3000);
assert.equal(parseShipFee(tbl('수량별차등', '1+3000|31+6000')), 3000);

// fixed fee, string or number
assert.equal(parseShipFee({ supply: { type: '고정배송비', fee: '5000' } }), 5000);
assert.equal(parseShipFee({ supply: { type: '고정배송비', fee: 2500 } }), 2500);
assert.equal(parseShipFee({ supply: null, dome: { fee: '4000' } }), 4000);

// free shipping
assert.equal(parseShipFee({ pay: '무료배송', supply: null }), 0);
assert.equal(parseShipFee({ supply: { type: '무료배송' } }), 0);

// list API shape
assert.equal(parseShipFee({ who: 'P', fee: '3500' }), 3500);
assert.equal(parseShipFee({ who: 'S', fee: '0' }), 0);
assert.equal(parseShipFee({ who: 'P', fee: '0' }), 0);

// unknown stays unknown
assert.equal(parseShipFee(undefined), null);
assert.equal(parseShipFee({ pay: '선결제' }), null);
assert.equal(parseShipFee({ supply: { type: '수량별비례', tbl: '' } }), null);
assert.equal(parseShipFee({ supply: { fee: '' } }), null);

console.log('parse-ship-fee: ok');
