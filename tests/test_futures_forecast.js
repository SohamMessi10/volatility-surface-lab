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


test('a non-positive range cannot generate a target or a naive forecast', () => {
  for (const high of [95, 94, Infinity, null]) {
    const rows = sessions(3);
    rows[1].high = high;
    const study = rangeStudy(rows);
    assert.equal(study[0].actual, null);
    assert.equal(study[1].naive, null);
    assert.equal(study[2].naive.calibration, 0);
  }
});


test('a missing range interrupts precisely the affected twenty-session windows', () => {
  const rows = sessions(41);
  rows[20].low = null;
  const study = rangeStudy(rows);
  assert.ok(study[19].mean);
  assert.ok(study.slice(20, 40).every(row => row.mean === null));
  assert.ok(study[40].mean);
});


test('missing RV interrupts both HAR windows but leaves AR intact', () => {
  const rows = sessions(140);
  rows[110].rv = null;
  const study = rangeStudy(rows);
  for (const key of ['har', 'vxn']) {
    assert.ok(study[109][key]);
    assert.ok(study.slice(110, 132).every(row => row[key] === null));
    assert.ok(study[132][key]);
  }
  assert.ok(study[110].ar);
});


test('an invalid implied volatility disables VXN only for that forecast origin', () => {
  const rows = sessions(122);
  rows[120].vxn = 0;
  const study = rangeStudy(rows);
  assert.equal(study[120].vxn, null);
  assert.ok(study[120].har);
  assert.ok(study[121].vxn);
  assert.equal(study[121].vxn.training, study[119].vxn.training + 1);
});


test('changing price units rescales every forecast and both interval endpoints', () => {
  const rows = sessions(160);
  const scaled = rows.map(r => ({...r, close: r.close * 10, high: r.high * 10, low: r.low * 10}));
  const last = rangeStudy(rows).at(-1);
  const other = rangeStudy(scaled).at(-1);
  for (const key of ['naive', 'mean', 'ar', 'har', 'vxn']) {
    for (const field of ['point', 'lo', 'hi']) {
      assert.ok(Number.isFinite(last[key][field]));
      assert.ok(Math.abs(last[key][field] * 10 - other[key][field]) < 1e-7);
    }
  }
});


test('a realized range on either endpoint counts as a hit', () => {
  const naive = {point: 10, lo: 7, hi: 12};
  const study = [7, 12, 13].map((actual, i) => ({actual, naive, target: sessions(3)[i].date}));
  const {metrics} = rangeComparison([...study, {}], ['naive']);
  assert.equal(metrics.naive.coverage, 200 / 3);
  assert.equal(metrics.naive.width, 5);
});


test('overestimates and underestimates offset in bias only', () => {
  const naive = {point: 10, lo: 5, hi: 15};
  const study = [{actual: 6, target: '2024-01-02', naive},
    {actual: 12, target: '2024-01-03', naive}, {}];
  const {metrics} = rangeComparison(study, ['naive']);
  assert.equal(metrics.naive.bias, 1);
  assert.equal(metrics.naive.mae, 3);
  assert.equal(metrics.naive.rmse, Math.sqrt(10));
});


test('every selected forecast needs finite endpoints before scoring', () => {
  const study = rangeStudy(sessions(72));
  const initial = rangeComparison(study, ['naive', 'mean']);
  const index = initial.indices[0];
  study[index].mean.hi = Infinity;
  const result = rangeComparison(study, ['naive', 'mean']);
  assert.equal(result.count, initial.count - 1);
  assert.ok(!result.indices.includes(index));
  assert.equal(result.metrics.naive.count, result.metrics.mean.count);
});


test('duplicate selections cannot double weight observations', () => {
  const study = rangeStudy(sessions(110));
  const single = rangeComparison(study, ['ar']);
  assert.ok(single.count > 0);
  assert.deepEqual(rangeComparison(study, ['ar', 'ar']), single);
});


test('no observed targets yield unavailable metrics', () => {
  const result = rangeComparison(rangeStudy(sessions(25)), ['naive']);
  assert.equal(result.first, null);
  assert.equal(result.last, null);
  assert.deepEqual(result.metrics.naive, {
    count: 0, mae: null, rmse: null, bias: null, coverage: null, width: null
  });
});
