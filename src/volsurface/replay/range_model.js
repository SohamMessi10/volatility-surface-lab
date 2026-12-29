// Each row is a forecast origin, after that session's close. Its target and
// actual are labels for evaluation only, filled when the following row arrives.
function rangeStudy(rows) {
  const MAX_FIT = 252, MIN_FIT = 60, MAX_ERRORS = 126, MIN_ERRORS = 40;
  const keys = ['naive', 'mean', 'ar', 'har', 'vxn'];
  const fits = {ar: [], har: [], vxn: []};
  const calibration = Object.fromEntries(keys.map(key => [key, {fifo: [], sorted: []}]));
  const positive = x => Number.isFinite(x) && x > 0;
  const study = [], ranges = [];
  let previous = null;

  // Project the centered response onto an orthonormal basis of the predictors.
  // Apply the same operations to the query. Two passes of modified Gram-Schmidt
  // guard against cancellation in overlapping RV windows. Never form X'X or
  // silently substitute a smaller model when a predictor is singular.
  const basis = Array.from({length: 4}, () => new Float64Array(MAX_FIT));
  const query = new Float64Array(4);
  function predict(sample, x) {
    const n = sample.length;
    let meanY = 0;
    for (const row of sample) meanY += row.y;
    meanY /= n;
    let fitted = meanY;
    for (let j = 0; j < x.length; j++) {
      const col = basis[j];
      let center = 0;
      for (const row of sample) center += row.x[j];
      center /= n;
      let ss = 0;
      for (let i = 0; i < n; i++) {
        col[i] = sample[i].x[j] - center;
        ss += col[i] * col[i];
      }
      if (Math.sqrt(ss / n) <= 1e-12 * Math.max(1, Math.abs(center))) return null;
      let value = x[j] - center;
      for (let pass = 0; pass < 2; pass++) {
        for (let k = 0; k < j; k++) {
          const q = basis[k];
          let projection = 0;
          for (let i = 0; i < n; i++) projection += col[i] * q[i];
          for (let i = 0; i < n; i++) col[i] -= projection * q[i];
          value -= projection * query[k];
        }
      }
      let residual = 0;
      for (let i = 0; i < n; i++) residual += col[i] * col[i];
      if (residual <= 1e-20 * ss) return null;
      const norm = Math.sqrt(residual);
      query[j] = value / norm;
      let slope = 0;
      for (let i = 0; i < n; i++) {
        col[i] /= norm;
        slope += col[i] * (sample[i].y - meanY);
      }
      fitted += slope * query[j];
    }
    return fitted;
  }

  // Retain signed log errors separately for each model. These are errors of
  // genuinely earlier forecasts, including the one resolved at today's close.
  function recordError(key, error) {
    const {fifo, sorted} = calibration[key];
    if (fifo.length === MAX_ERRORS) sorted.splice(sorted.indexOf(fifo.shift()), 1);
    fifo.push(error);
    let j = sorted.length;
    while (j > 0 && sorted[j - 1] > error) j--;
    sorted.splice(j, 0, error);
  }
  function forecast(key, point, training) {
    if (!positive(point)) return null;
    const {sorted} = calibration[key];
    const n = sorted.length;
    const result = {point, lo: null, hi: null, training, calibration: n};
    if (n >= MIN_ERRORS) {
      const bound = p => {
        const pos = (n - 1) * p, i = Math.floor(pos);
        return point * Math.exp(sorted[i] + (pos - i) * (sorted[i + 1] - sorted[i]));
      };
      const lo = bound(0.1), hi = bound(0.9);
      if (positive(lo) && positive(hi)) Object.assign(result, {lo, hi});
    }
    return result;
  }

  // An RV feature requires 22 consecutive, observed daily volatilities.
  function rvFeatures(i) {
    if (i < 21) return null;
    let total = 0, week;
    for (let lag = 0; lag < 22; lag++) {
      const rv = rows[i - lag].rv;
      if (!positive(rv)) return null;
      total += rv;
      if (lag === 4) week = total / 5;
    }
    if (!Number.isFinite(total)) return null;
    return [Math.log(rows[i].rv), Math.log(week), Math.log(total / 22)];
  }

  for (let i = 0; i < rows.length; i++) {
    const {date, high, low, close, vxn} = rows[i];
    if (i && date <= rows[i - 1].date) throw new RangeError('Session dates must increase');
    const range = Number.isFinite(high) && Number.isFinite(low) && positive(high - low)
      ? high - low : null;
    ranges.push(range);
    const priorClose = i ? rows[i - 1].close : null;
    const y = range != null && positive(priorClose) ? Math.log(range) - Math.log(priorClose) : null;
    if (i) {
      const resolved = study[i - 1];
      resolved.target = date;
      resolved.actual = range;
      if (range != null) {
        for (const key of keys) {
          if (resolved[key]) recordError(key, Math.log(range) - Math.log(resolved[key].point));
        }
      }
      // Pair yesterday's known features with the outcome just observed.
      for (const key of Object.keys(fits)) {
        if (y == null || !previous[key]) continue;
        const sample = fits[key];
        if (sample.length === MAX_FIT) sample.shift();
        sample.push({x: previous[key], y});
      }
    }

    const har = rvFeatures(i);
    const features = {
      ar: y == null ? null : [y],
      har,
      vxn: har && positive(vxn) ? [...har, Math.log(vxn)] : null
    };
    const trailing = ranges.slice(-20);
    const mean = trailing.length === 20 && trailing.every(positive)
      ? trailing.reduce((sum, r) => sum + r, 0) / 20 : null;
    const row = {
      date, target: null, actual: null,
      naive: forecast('naive', range, 1), mean: forecast('mean', mean, 20)
    };
    for (const key of Object.keys(fits)) {
      const sample = fits[key];
      const logRange = sample.length >= MIN_FIT && features[key] && positive(close)
        ? predict(sample, features[key]) : null;
      const point = logRange == null ? null : Math.exp(Math.log(close) + logRange);
      row[key] = forecast(key, point, sample.length);
    }
    study.push(row);
    previous = features;
  }
  return study;
}

// Evaluate identical, fully calibrated target sessions for every selected model.
// A forecast issued at endIndex cannot yet have a known target at that close.
function rangeComparison(study, keys, endIndex = study.length - 1) {
  const models = [...new Set(keys)];
  const indices = [];
  const complete = f => f && [f.point, f.lo, f.hi].every(Number.isFinite);
  for (let i = 0; i < Math.min(endIndex, study.length - 1); i++) {
    const row = study[i];
    if (models.length && row.target && Number.isFinite(row.actual) &&
        models.every(key => complete(row[key]))) indices.push(i);
  }
  const count = indices.length;
  const metrics = Object.fromEntries(models.map(key => {
    let abs = 0, sq = 0, bias = 0, hits = 0, width = 0;
    for (const i of indices) {
      const {actual} = study[i], {point, lo, hi} = study[i][key];
      const error = point - actual;
      abs += Math.abs(error);
      sq += error * error;
      bias += error;
      width += hi - lo;
      if (lo <= actual && actual <= hi) hits++;
    }
    return [key, {
      count, mae: count ? abs / count : null, rmse: count ? Math.sqrt(sq / count) : null,
      bias: count ? bias / count : null, coverage: count ? 100 * hits / count : null,
      width: count ? width / count : null
    }];
  }));
  return {
    count, indices, metrics,
    first: count ? study[indices[0]].target : null,
    last: count ? study[indices[count - 1]].target : null
  };
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {rangeStudy, rangeComparison};
}
