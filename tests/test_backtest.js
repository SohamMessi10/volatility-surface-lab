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
