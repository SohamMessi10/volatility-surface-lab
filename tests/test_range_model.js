// node --test tests/test_range_model.js
const test = require('node:test');
const assert = require('node:assert/strict');
const {rangeStudy, rangeComparison} = require('../src/volsurface/replay/range_model.js');

const keys = ['naive', 'mean', 'ar', 'har', 'vxn'];
function sessions(n) {
  return Array.from({length: n}, (_, i) => {
    const date = new Date(Date.UTC(2023, 0, 1 + i)).toISOString().slice(0, 10);
    const rv = 1 + 0.2 * Math.sin(i) + 0.3 * Math.cos(i / 3);
    const vxn = 25 + 5 * Math.sin(i / 7) + 2 * Math.cos(i / 2);
    const close = 100 + 4 * Math.cos(i / 11);
    const radius = 2 + 0.5 * Math.sin(i * 7) + 0.15 * Math.cos(i / 6);
    return {date, close, open: close, low: close - radius, high: close + radius, rv, vxn};
  });
}
function approx(actual, expected) {
  assert.ok(Number.isFinite(actual) && Math.abs(actual - expected) < 1e-9,
    'expected ' + expected + ', got ' + actual);
}

test('dates label observed sessions, the final forecast has no made-up target', () => {
  const rows = sessions(2);
  Object.assign(rows[0], {date: '2026-02-20', high: 105, low: 97});
  Object.assign(rows[1], {date: '2026-02-23', high: 108, low: 98});
  const result = rangeStudy(rows);
  assert.equal(result.length, rows.length);
  assert.deepEqual(result[0], {
    date: '2026-02-20', target: '2026-02-23', actual: 10,
    naive: {point: 8, lo: null, hi: null, training: 1, calibration: 0},
    mean: null, ar: null, har: null, vxn: null
  });
  assert.equal(result[1].date, rows[1].date);
  assert.equal(result[1].target, null);
  assert.equal(result[1].actual, null);
  assert.equal(result[1].naive.point, 10);
  assert.deepEqual(rangeStudy([]), []);
  assert.throws(() => rangeStudy([rows[1], rows[0]]), /dates must increase/);
});
