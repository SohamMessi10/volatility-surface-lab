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
