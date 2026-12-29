// Run with node --test tests/test_backtest.js. No browser or network required.
const test = require('node:test');
const assert = require('node:assert/strict');
const {runBacktest, summarizeTrades, hedgeRisk} = require('../src/volsurface/replay/backtest.js');

function bar(clock, fields = {}, date = '2026-02-26') {
  return {time: date + 'T' + clock + '-05:00', es: 6000, nq: 23062.5, ...fields};
}
const signal = {rank: 90, gap: -5, hedge: 1.89};
const full = {...signal, queue: -0.04, rmse: 2.75, depth_rmse: 2.43, news: false};

test('same-close fills, two legs, round-trip costs and NQ-only benchmark', () => {
  const rows = [bar('14:20', full), bar('14:25', {nq: 23044.5, es: 5993.75})];
  const result = runBacktest(rows, {delay: 0, rule: 'full'});
  assert.deepEqual(result, {
    matched: 1, skippedBusy: 0, skippedMissing: 0,
    trades: [{
      index: 0, signal: rows[0].time, entry: rows[0].time, exit: rows[1].time,
      nqQty: 1, esQty: -2, nq: -360, es: 625, gross: 265, cost: 45, net: 220,
      unhedged: -370, equity: 220, drawdown: 0
    }]
  });
  const unhedged = runBacktest(rows, {delay: 0, hedge: 'none'}).trades[0];
  assert.equal(unhedged.esQty, 0);
  assert.equal(unhedged.cost, 10);
  assert.equal(unhedged.net, result.trades[0].unhedged);
});

test('delayed entry freezes the signal side and ratio, ignores future outcome fields', () => {
  const rows = Object.freeze([
    bar('10:00', {...signal, gap: 3, hedge: -1.5, contracts: 10, nq_pnl: 999, es_unit: 888}),
    bar('10:05', {nq: 23000, es: 6010, gap: -9, hedge: 0}),
    bar('10:10', {nq: 22998, es: 6011})
  ].map(Object.freeze));
  const [trade] = runBacktest(rows).trades;
  assert.equal(trade.entry, rows[1].time);
  assert.equal(trade.nqQty, -1);
  assert.equal(trade.esQty, -2);
  assert.equal(trade.nq, 40);
  assert.equal(trade.es, -100);
  assert.equal(trade.net, -105);
  assert.equal(trade.drawdown, -105);
  const fixed = runBacktest(rows, {hedge: 'two', fee: 1, slip: 0.25}).trades[0];
  assert.equal(fixed.esQty, 2);
  assert.equal(fixed.cost, 21);
  assert.equal(fixed.net, 119);
  assert.equal(fixed.unhedged, 35.5);
});

test('a pending order and open position block signals, the exit bar permits a new order', () => {
  const rows = ['10:00', '10:05', '10:10', '10:15', '10:20', '10:25', '10:30']
    .map(clock => bar(clock, signal));
  const result = runBacktest(rows, {hold: 10});
  assert.deepEqual(result.trades.map(t => t.index), [0, 3]);
  assert.equal(result.trades[0].exit, result.trades[1].signal);
  assert.equal(result.matched, 7);
  assert.equal(result.skippedBusy, 4);
  assert.equal(result.skippedMissing, 1);
  assert.deepEqual(result.trades.map(t => t.equity), [-45, -90]);
  assert.deepEqual(result.trades.map(t => t.drawdown), [-45, -90]);
});

test('the full rule requires all checks and an explicitly clear news window', () => {
  const variants = [
    full, {...full, rank: null}, {...full, gap: 0}, {...full, rank: 89.99},
    {...full, queue: 0}, {...full, queue: 0.04}, {...full, depth_rmse: 2.75},
    {...full, depth_rmse: null}, {...full, news: null}, {...full, news: true},
    {...full, gap: 4, queue: 0.04}
  ];
  const rows = variants.map((v, i) => bar('10:' + String(i * 5).padStart(2, '0'), v));
  rows.push(bar('10:55'));
  assert.equal(runBacktest(rows).matched, 8);
  const result = runBacktest(rows, {rule: 'full', delay: 0});
  assert.deepEqual(result.trades.map(t => t.index), [0, 10]);
});

test('date and time filters apply to the signal, including the start and end date', () => {
  const rows = ['2026-02-25', '2026-02-26', '2026-02-27'].flatMap(day =>
    ['09:25', '09:30', '09:35', '09:40', '10:25', '10:30', '10:35', '10:40']
      .map(clock => bar(clock, signal, day)));
  const dates = {start: '2026-02-26', end: '2026-02-26'};
  const open = runBacktest(rows, {...dates, window: 'open'});
  assert.deepEqual(open.trades.map(t => t.index), [9, 12]);
  assert.equal(open.trades[1].entry, rows[13].time);
  const later = runBacktest(rows, {...dates, window: 'later'});
  assert.deepEqual(later.trades.map(t => t.index), [13]);
});

test('missing entry, interior bar, invalid price, missing ratio and midnight invalidate the path', () => {
  const samples = [
    [bar('09:30', signal), bar('09:40'), bar('09:45')],
    [bar('10:00', signal), bar('10:05'), bar('10:15')],
    [bar('10:00', signal), bar('10:05', {es: null}), bar('10:10')],
    [bar('10:00', {...signal, hedge: null}), bar('10:05'), bar('10:10')],
    [bar('23:50', signal), bar('23:55'), bar('00:00', {}, '2026-02-27')]
  ];
  for (const rows of samples) {
    assert.deepEqual(runBacktest(rows, {delay: 0, hold: 10}), {
      matched: 1, skippedBusy: 0, skippedMissing: 1, trades: []
    });
  }
});

test('cumulative drawdown is measured from the running peak, including starting equity', () => {
  const trades = [-10, 5, 25, -14, 0].map((net, i) => ({
    signal: '2026-01-0' + (i + 1) + 'T10:00-05:00', net, gross: net + 1,
    cost: 1, unhedged: net - 3
  }));
  assert.deepEqual(summarizeTrades(trades), {
    count: 5, net: 6, gross: 11, cost: 5, mean: 1.2, winRate: 40,
    maxDrawdown: -14, unhedged: -9, delta: 3, days: 5, interval: [3, 3]
  });
  assert.equal(summarizeTrades(trades.slice(0, 4)).interval, null);
  assert.deepEqual(summarizeTrades([]), {
    count: 0, net: 0, gross: 0, cost: 0, mean: null, winRate: null,
    maxDrawdown: 0, unhedged: 0, delta: null, days: 0, interval: null
  });
});

test('hedge effectiveness measures net dollar variance on matched trades', () => {
  const pairs = [0, 2, 4].map(unhedged => ({net: unhedged / 2 - 25, unhedged}));
  assert.deepEqual(hedgeRisk(pairs), {hedgedSD: 1, aloneSD: 2, varianceReduction: 75});
  assert.equal(hedgeRisk(pairs.map(t => ({unhedged:t.net, net:t.unhedged}))).varianceReduction,-300);
  assert.equal(hedgeRisk([pairs[0], pairs[0]]).varianceReduction, null);
  assert.equal(hedgeRisk([pairs[0]]), null);
});

test('bootstrap samples whole days and weights the paired effect by executed trades', () => {
  const trades = [1, 2, 3, 4, 5].flatMap(day =>
    [100, -100].map(net => ({
      signal: '2026-01-0' + day + 'T' + (net > 0 ? '10' : '11') + ':00-05:00',
      net, gross: net, cost: 0, unhedged: 0
    })));
  // Each day's paired effects sum to zero. Resampling individual trades would spread them.
  assert.deepEqual(summarizeTrades(trades).interval, [0, 0]);
  const unequal = trades.slice(0, -1);
  const first = summarizeTrades(unequal);
  assert.equal(first.delta, 100 / 9);
  assert.deepEqual(first.interval, summarizeTrades(unequal).interval);
  assert.equal(first.interval[0], 0);
  assert.equal(first.interval[1], 300 / 7);
});
