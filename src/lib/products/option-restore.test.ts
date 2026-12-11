// restoreOptions test suite. Run: `npx tsx src/lib/products/option-restore.test.ts`.
import assert from 'node:assert/strict';
import { restoreOptions } from './option-restore';

// 1) product_options, 2 axes
const two = restoreOptions({
  product_options: {
    option_type: 'COMBINATION',
    option_names: ['색상', '사이즈'],
    option_rows: [
      { values: ['빨강', 'S'], stock: 5, price: 0, status: 'ON_SALE' },
      { values: ['빨강', 'M'], stock: 5, price: 500, status: 'ON_SALE' },
      { values: ['파랑', 'S'], stock: 0, price: 0, status: 'SOLD_OUT' },
    ],
  },
});
assert.deepEqual(two?.names, ['색상', '사이즈']);
assert.deepEqual(two?.valueInputs, ['빨강,파랑', 'S,M']);
assert.equal(two?.rows[2].status, 'OUT');

// 2) blank names -> from Product.optionName
const blank = restoreOptions({
  optionName: '색상/사이즈',
  product_options: { option_type: 'COMBINATION', option_names: [], option_rows: [{ values: ['빨강', 'S'], stock: 1, price: 0 }] },
});
assert.deepEqual(blank?.names, ['색상', '사이즈']);

// 3) legacy store only (no product_options row)
const legacy = restoreOptions({
  product_options: null,
  optionName: '형태',
  options: [{ qty: 9999, name: '정사각', addPrice: 0 }, { qty: 9999, name: '직사각', addPrice: 100 }],
});
assert.deepEqual(legacy?.names, ['형태']);
assert.deepEqual(legacy?.valueInputs, ['정사각,직사각']);
assert.equal(legacy?.rows[1].price, 100);

// 4) legacy 2-axis productFields shape
const legacy2 = restoreOptions({
  options: [{ optionName1: '색상', optionValue1: '빨강', optionName2: '사이즈', optionValue2: 'S', stockQuantity: 3, price: 0 }],
});
assert.deepEqual(legacy2?.names, ['색상', '사이즈']);
assert.equal(legacy2?.rows[0].stock, 3);

// 5) nothing
assert.equal(restoreOptions({ product_options: null, options: [] }), null);
console.log('option-restore: 5 checks passed');
