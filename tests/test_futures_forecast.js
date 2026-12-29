const test = require('node:test');
const assert = require('node:assert/strict');
const {rangeStudy, rangeComparison} = require('../src/volsurface/replay/range_model.js');

// Deterministic fixtures cover denominator, window and interval boundaries.
function sessions(n) {
  return Array.from({length: n}, (_, i) => ({
    date: new Date(Date.UTC(2024, 0, 1 + i)).toISOString().slice(0, 10),
    high: 105 + i % 7, low: 95, close: 100 + i % 4,
    rv: 0.3 + 0.1 * Math.cos(i), vxn: 22 + i % 11
  }));
}


test('duplicate observations fail even if their price fields differ', () => {
  const rows = sessions(3);
  rows[2].date = rows[1].date;
  assert.throws(() => rangeStudy(rows), /dates must increase/);
});
