// The rows are the synchronized five-minute closes emitted by report_data.
// Keep this module independent of page state and of precomputed next-bar results.
function runBacktest(rows, opts = {}, prior = new Map()) {
  const {
    threshold = 90, fee = 2.5, slip = 0.5, hold = 5, delay = 5,
    rule = 'rank', hedge = 'model', start = '', end = '', window = 'all'
  } = opts;
  if (![5, 10, 15, 30, 60].includes(hold) || ![0, 5].includes(delay)) {
    throw new RangeError('Unsupported holding period or entry delay');
  }
  if (!['rank', 'full'].includes(rule) || !['model', 'none', 'two'].includes(hedge) ||
      !['all', 'open', 'later'].includes(window)) {
    throw new RangeError('Unknown signal rule, hedge or session window');
  }
  if (![threshold, fee, slip].every(Number.isFinite) || threshold < 0 || threshold > 100 ||
      fee < 0 || slip < 0) {
    throw new RangeError('Expected a percentile from 0 to 100 and nonnegative costs');
  }

  function qualifies(r) {
    if (!Number.isFinite(r.rank) || r.rank < threshold || !Number.isFinite(r.gap) || !r.gap) {
      return false;
    }
    // Each ISO timestamp already carries its Eastern date and clock, including DST.
    const day = r.time.slice(0, 10), time = r.time.slice(11, 16);
    if ((start && day < start) || (end && day > end)) return false;
    if (opts.regime && opts.regime !== 'all') {
      const forecast = prior.get(day);
      if (!forecast || !(forecast.origin < day) || forecast.regime !== opts.regime) return false;
    }
    if (window === 'open' && (time < '09:30' || time >= '10:30')) return false;
    if (window === 'later' && time < '10:30') return false;
    return rule === 'rank' || (
      r.news === false && Number.isFinite(r.queue) && r.queue * r.gap > 0 &&
      Number.isFinite(r.rmse) && Number.isFinite(r.depth_rmse) && r.depth_rmse < r.rmse
    );
  }

  function continuousPath(from, to) {
    if (to >= rows.length) return false;
    const day = rows[from].time.slice(0, 10);
    const first = Date.parse(rows[from].time);
    for (let i = from; i <= to; i++) {
      const r = rows[i];
      if (!r || !Number.isFinite(r.nq) || !Number.isFinite(r.es) || r.nq <= 0 || r.es <= 0 ||
          r.time.slice(0, 10) !== day || Date.parse(r.time) !== first + (i - from) * 300000) {
        return false;
      }
    }
    return true;
  }

  const trades = [];
  const nqCost = 2 * (fee + 5 * slip);
  const esCost = 2 * (fee + 12.5 * slip);
  let matched = 0, skippedBusy = 0, skippedMissing = 0;
  let available = 0, equity = 0, peak = 0;
  for (let index = 0; index < rows.length; index++) {
    const r = rows[index];
    if (!qualifies(r)) continue;
    matched++;
    // Reserve the pending entry too. The exit close can trigger a new signal.
    if (index < available) {
      skippedBusy++;
      continue;
    }
    const entryIndex = index + delay / 5;
    const exitIndex = entryIndex + hold / 5;
    if ((hedge === 'model' && !Number.isFinite(r.hedge)) || !continuousPath(index, exitIndex)) {
      skippedMissing++;
      continue;
    }
    const nqQty = -Math.sign(r.gap);
    // Freeze sizing at the signal. Math.round alone rounds negative ties toward zero.
    const ratio = hedge === 'model' ? r.hedge : hedge === 'two' ? 2 : 0;
    const esQty = -nqQty * Math.sign(ratio) * Math.floor(Math.abs(ratio) + 0.5) || 0;
    const entry = rows[entryIndex], exit = rows[exitIndex];
    const nq = nqQty * 20 * (exit.nq - entry.nq) || 0;
    const es = esQty * 50 * (exit.es - entry.es) || 0;
    const gross = nq + es;
    const cost = nqCost + Math.abs(esQty) * esCost;
    const net = gross - cost;
    equity += net;
    peak = Math.max(peak, equity);
    trades.push({
      index, signal: r.time, entry: entry.time, exit: exit.time,
      nqQty, esQty, nq, es, gross, cost, net,
      unhedged: nq - nqCost, equity, drawdown: equity - peak
    });
    available = exitIndex;
  }
  return {trades, matched, skippedBusy, skippedMissing};
}

function summarizeTrades(trades) {
  const count = trades.length;
  const sessions = new Map();
  let net = 0, gross = 0, cost = 0, unhedged = 0, wins = 0, peak = 0, maxDrawdown = 0;
  for (const t of trades) {
    net += t.net;
    gross += t.gross;
    cost += t.cost;
    unhedged += t.unhedged;
    if (t.net > 0) wins++;
    // Rebase to zero when summarizing a slice of the original trade history.
    peak = Math.max(peak, net);
    maxDrawdown = Math.min(maxDrawdown, net - peak);
    const day = t.signal.slice(0, 10);
    if (!sessions.has(day)) sessions.set(day, {delta: 0, count: 0});
    const group = sessions.get(day);
    group.delta += t.net - t.unhedged;
    group.count++;
  }
  const days = sessions.size;
  return {
    count, net, gross, cost,
    mean: count ? net / count : null,
    winRate: count ? 100 * wins / count : null,
    maxDrawdown, unhedged,
    delta: count ? (net - unhedged) / count : null,
    days, interval: days >= 5 ? pairedSessionInterval([...sessions.values()]) : null
  };
}

// Compare dispersions in dollars on the same entries and exits. No annualization.
function hedgeRisk(trades) {
  if (trades.length < 2) return null;
  function variance(key) {
    const mean = trades.reduce((sum, t) => sum + t[key], 0) / trades.length;
    return trades.reduce((sum, t) => sum + (t[key] - mean) ** 2, 0) / (trades.length - 1);
  }
  const hedged = variance('net'), alone = variance('unhedged');
  return {
    hedgedSD: Math.sqrt(hedged), aloneSD: Math.sqrt(alone),
    varianceReduction: alone > 0 ? 100 * (1 - hedged / alone) : null
  };
}

// Percentile bootstrap of the paired net improvement per trade. Resample whole
// active sessions to preserve intraday dependence and unequal session sizes.
function pairedSessionInterval(groups) {
  // Local xorshift32 seed makes repeated evaluations of the same sample identical.
  let seed = 0x9e3779b9;
  function draw() {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    return groups[Math.floor((seed >>> 0) / 4294967296 * groups.length)];
  }
  const samples = [];
  for (let i = 0; i < 2000; i++) {
    let delta = 0, count = 0;
    for (let j = 0; j < groups.length; j++) {
      const day = draw();
      delta += day.delta;
      count += day.count;
    }
    samples.push(delta / count);
  }
  samples.sort((a, b) => a - b);
  function quantile(p) {
    const pos = p * (samples.length - 1), lo = Math.floor(pos);
    return samples[lo] + (pos - lo) * (samples[lo + 1] - samples[lo]);
  }
  return [quantile(0.025), quantile(0.975)];
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {runBacktest, summarizeTrades, hedgeRisk};
}
