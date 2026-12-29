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

test('training, calibration and trailing windows use only completed observations', () => {
  const rows = sessions(400);
  const result = rangeStudy(rows);
  const first = {naive: 0, mean: 19, ar: 61, har: 81, vxn: 81};
  const counts = {naive: 1, mean: 20, ar: 60, har: 60, vxn: 60};
  for (const key of keys) {
    const start = first[key];
    assert.equal(result.findIndex(r => r[key] != null), start);
    assert.equal(result[start][key].training, counts[key]);
    assert.equal(result[start][key].calibration, 0);
    assert.equal(result[start + 39][key].lo, null);
    assert.equal(result[start + 39][key].hi, null);
    assert.equal(result[start + 40][key].calibration, 40);
    assert.equal(result.at(-1)[key].training, counts[key] === 60 ? 252 : counts[key]);
    for (const i of [start + 40, 399]) {
      const f = result[i][key];
      const errors = result.slice(Math.max(i - 126, start), i)
        .map(r => Math.log(r.actual / r[key].point)).sort((a, b) => a - b);
      assert.equal(f.calibration, errors.length);
      for (const [name, p] of [['lo', 0.1], ['hi', 0.9]]) {
        const h = p * (errors.length - 1), j = Math.floor(h);
        const q = errors[j] * (1 - h + j) + errors[j + 1] * (h - j);
        approx(f[name], f.point * Math.exp(q));
      }
    }
  }
  approx(result[31].mean.point, rows.slice(12, 32).reduce((s, r) => s + r.high - r.low, 0) / 20);
});

test('future mutations can change the target label but never a forecast or an as-of comparison', () => {
  const rows = Object.freeze(sessions(180).map(Object.freeze));
  const i = 160;
  const full = rangeStudy(rows);
  const prefix = rangeStudy(rows.slice(0, i + 1));
  const changed = rangeStudy(rows.map((r, j) => j <= i ? r : {...r, high: r.high + 99, rv: 9, vxn: 77}));
  assert.notEqual(changed[i].actual, full[i].actual);
  assert.equal(prefix[i].actual, null);
  for (const key of keys) {
    assert.deepEqual(changed[i][key], full[i][key]);
    assert.deepEqual(prefix[i][key], full[i][key]);
  }
  const expected = rangeComparison(prefix, keys);
  assert.equal(expected.last, rows[i].date);
  assert.equal(expected.indices.at(-1), i - 1);
  assert.deepEqual(rangeComparison(full, keys, i), expected);
  assert.deepEqual(rangeComparison(changed, keys, i), expected);
});

test('the AR model scales the next log-relative forecast by the current known close', () => {
  const rows = sessions(90);
  // A period-two log ratio has AR slope -1, even as the price level changes.
  for (let i = 1; i < rows.length; i++) {
    const range = rows[i - 1].close * Math.exp(i % 2 ? -3 : -4);
    rows[i].low = rows[i].close - range / 2;
    rows[i].high = rows[i].close + range / 2;
  }
  const forecasts = rangeStudy(rows);
  for (let i = 61; i < rows.length - 1; i++) approx(forecasts[i].ar.point, forecasts[i].actual);
});

test('HAR and HAR plus VXN recover known log regressions without leaking tomorrow’s features', () => {
  for (const model of ['har', 'vxn']) {
    const rows = sessions(142);
    for (let i = 22; i < rows.length; i++) {
      const previous = rows[i - 1];
      const logMean = n => Math.log(rows.slice(i - n, i).reduce((a, b) => a + b.rv, 0) / n);
      const y = -4 + 0.2 * logMean(1) - 0.4 * logMean(5) + 0.8 * logMean(22)
        + (model === 'vxn' ? 0.3 * Math.log(previous.vxn) : 0);
      const range = previous.close * Math.exp(y);
      rows[i].low = rows[i].close - range / 2;
      rows[i].high = rows[i].close + range / 2;
    }
    const forecasts = rangeStudy(rows);
    for (let i = 81; i < rows.length - 1; i++) approx(forecasts[i][model].point, forecasts[i].actual);
  }
});

test('missing predictors disable only affected models, missing outcomes never become zero errors', () => {
  const rows = sessions(200);
  rows[140].vxn = null;
  rows[145].rv = null;
  rows[180].high = null;
  const forecasts = rangeStudy(rows);
  assert.equal(forecasts[140].vxn, null);
  assert.ok(forecasts[140].har);
  assert.ok(forecasts[141].vxn);
  for (const f of forecasts.slice(145, 167)) {
    assert.equal(f.har, null);
    assert.equal(f.vxn, null);
    assert.ok(f.ar);
  }
  assert.ok(forecasts[167].har);
  assert.ok(forecasts[167].vxn);
  assert.equal(forecasts[179].actual, null);
  assert.equal(forecasts[180].naive, null);
  assert.equal(forecasts[180].mean, null);
  assert.equal(forecasts[180].ar, null);
  assert.equal(forecasts[180].har.calibration, forecasts[179].har.calibration);
  assert.equal(forecasts[180].har.training, forecasts[179].har.training);
  const pricesOnly = rangeStudy(rows.map(({date, high, low, close}) => ({date, high, low, close})));
  assert.ok(pricesOnly.every(r => r.har === null && r.vxn === null));
  assert.ok(pricesOnly.at(-1).ar);
});

test('constant and collinear predictors return unavailable instead of unstable coefficients', () => {
  const flat = sessions(150).map(r => ({...r, open: 100, close: 100, low: 99, high: 101, rv: 1}));
  const f = rangeStudy(flat).at(-1);
  assert.equal(f.ar, null);
  assert.equal(f.har, null);
  assert.equal(f.vxn, null);
  assert.equal(f.mean.point, 2);
  assert.equal(f.naive.lo, 2);
  assert.equal(f.naive.hi, 2);
  const collinear = rangeStudy(sessions(150).map(r => ({...r, vxn: 15 * r.rv})));
  assert.ok(collinear.at(-1).har);
  assert.equal(collinear.at(-1).vxn, null);
});

test('all comparison metrics share the same calibrated targets and close cutoff', () => {
  const f = (point, lo, hi) => ({point, lo, hi});
  const data = [
    {target: 'A', actual: 10, naive: f(12, 9, 13), har: f(8, 7, 9)},
    {target: 'B', actual: 11, naive: f(13, 9, 16), har: f(15, null, null)},
    {target: 'C', actual: 20, naive: f(16, 15, 20), har: f(20, 18, 21)},
    {target: 'D', actual: 99, naive: f(10, 9, 11), har: f(6, 4, 8)},
    {target: null, actual: null, naive: null, har: null}
  ];
  const both = rangeComparison(data, ['naive', 'har'], 3);
  assert.equal(both.count, 2);
  assert.equal(both.first, 'A');
  assert.equal(both.last, 'C');
  assert.deepEqual(both.indices, [0, 2]);
  assert.deepEqual(both.metrics.naive, {
    count: 2, mae: 3, rmse: Math.sqrt(10), bias: -1, coverage: 100, width: 4.5
  });
  assert.deepEqual(both.metrics.har, {
    count: 2, mae: 1, rmse: Math.sqrt(2), bias: -1, coverage: 50, width: 2.5
  });
  assert.equal(rangeComparison(data, ['naive'], 3).count, 3);
  assert.equal(rangeComparison(data, ['naive', 'har']).count, 3);
  assert.deepEqual(rangeComparison(data, ['vxn']).metrics.vxn, {
    count: 0, mae: null, rmse: null, bias: null, coverage: null, width: null
  });
  assert.equal(rangeComparison(data, []).count, 0);
});
