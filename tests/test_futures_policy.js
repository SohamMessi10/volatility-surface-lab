const test = require('node:test');
const assert = require('node:assert/strict');
const {runBacktest, summarizeTrades, hedgeRisk} = require('../src/volsurface/replay/backtest.js');

// Synthetic five-minute closes isolate sizing and fill mechanics.
function tape(signal = {}, length = 3) {
  return Array.from({length}, (_, i) => ({
    time: new Date(Date.UTC(2024, 0, 2, 10, i * 5)).toISOString(),
    nq: 100 + 4 * i, es: 50 + i,
    ...(i === 0 ? {gap: -2, rank: 90, hedge: 2, ...signal} : {})
  }));
}


test('unsupported timings cannot change execution assumptions silently', () => {
  for (const options of [{hold: 0}, {hold: 20}, {delay: -5}, {delay: 10}]) {
    assert.throws(() => runBacktest(tape(), options), RangeError);
  }
});


test('unknown rules, hedge policies and windows fail explicitly', () => {
  for (const key of ['rule', 'hedge', 'window']) {
    assert.throws(() => runBacktest(tape(), {[key]: 'invalid'}), RangeError);
  }
});


test('fees, slippage and percentile filters are bounded', () => {
  for (const opts of [{threshold: -1}, {threshold: 101}, {threshold: NaN},
    {fee: -1}, {fee: Infinity}, {slip: -1}, {slip: NaN}]) {
    assert.throws(() => runBacktest(tape(), opts), RangeError);
  }
});


test('a rank on the cutoff qualifies, a missing direction never does', () => {
  assert.equal(runBacktest(tape()).matched, 1);
  assert.equal(runBacktest(tape({rank: 89.99})).matched, 0);
  for (const gap of [0, null, NaN, Infinity]) {
    assert.equal(runBacktest(tape({gap})).matched, 0);
  }
});


test('baseline policies can run before a fitted hedge is available', () => {
  const rows = tape({hedge: null});
  assert.equal(runBacktest(rows, {hedge: 'two'}).trades[0].esQty, -2);
  const trade = runBacktest(rows, {hedge: 'none'}).trades[0];
  assert.equal(trade.esQty, 0);
  assert.equal(trade.net, trade.unhedged);
});


test('negative betas put both legs on the same side', () => {
  for (const gap of [-2, 2]) {
    const [trade] = runBacktest(tape({gap, hedge: -1.5})).trades;
    assert.equal(trade.esQty, 2 * trade.nqQty);
  }
});


test('flipping the gap reverses gross returns and preserves round trip costs', () => {
  const [long] = runBacktest(tape()).trades;
  const [short] = runBacktest(tape({gap: 2})).trades;
  assert.equal(short.gross, -long.gross);
  assert.equal(short.cost, long.cost);
  assert.equal(short.net + long.net, -2 * long.cost);
});


test('one extra ES contract incurs two fees and two slippage charges', () => {
  const opts = {fee: 1, slip: 1};
  const expense = hedge => runBacktest(tape({hedge}), opts).trades[0].cost;
  assert.equal(expense(0), 12);
  assert.equal(expense(3) - expense(2), 27);
});


test('the full hour is required even when entry and exit exist', () => {
  const rows = tape({}, 14);
  assert.equal(runBacktest(rows, {hold: 60}).trades[0].exit, rows[13].time);
  rows[7].es = 0;
  assert.equal(runBacktest(rows, {hold: 60}).skippedMissing, 1);
});


test('hedge effectiveness preserves negative values and is invariant to dollar units', () => {
  for (const scale of [1, 100]) {
    const risk = hedgeRisk([-1, 0, 1].map(x => ({net: 2 * x * scale, unhedged: x * scale})));
    assert.equal(risk.varianceReduction, -300);
    assert.equal(risk.hedgedSD, 2 * scale);
  }
});


test('a no-fill period has no observed means, success rate or hedge interval', () => {
  const summary = summarizeTrades([]);
  assert.equal(summary.days, 0);
  for (const name of ['mean', 'winRate', 'interval', 'delta']) {
    assert.equal(summary[name], null);
  }
});


test('resampling whole sessions preserves identical paired effects', () => {
  const trades = Array.from({length: 5}, (_, i) => ({
    signal: '2024-01-0' + (i + 1), net: i + 3, unhedged: i, gross: i + 3, cost: 0
  }));
  assert.deepEqual(summarizeTrades(trades).interval, [3, 3]);
});
