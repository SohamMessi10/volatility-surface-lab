// Browser equivalent of futures.read_bars and residuals.report_data. Input never leaves the page.
function buildPriceFeed(csvText, calendarText = null) {
  const FIT = 120, HISTORY = 663, STEP = 300000, PATH = 12, BP = 10000;
  const required = ['timestamp', 'es', 'nq', 'zn'];
  const allowed = [...required, 'bid_size', 'ask_size'];
  const et = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZoneName: 'longOffset'
  });

  function eastern(ms) {
    const p = {};
    for (const part of et.formatToParts(ms)) p[part.type] = part.value;
    const offset = p.timeZoneName.slice(3); // Remove "GMT", keeping the offset for this instant.
    return p.year.padStart(4, '0')+'-'+p.month+'-'+p.day+'T'+p.hour+':'+p.minute+offset;
  }

  function timestamp(s, line) {
    const parts = /^(\d{4}-\d\d-\d\d)[T ](\d\d:\d\d)(?::00(?:\.0+)?)?(Z|[+-]\d\d(?::?\d\d)?)$/.exec(s);
    if (!parts) throw Error('Line '+line+': use ISO five-minute closes with a UTC offset or Z.');
    const wall = parts[1]+'T'+parts[2];
    // Date.parse alone silently accepts invalid dates such as Feb 30 and times like 24:00.
    const check = Date.parse(wall+'Z');
    if (!Number.isFinite(check) || wall.startsWith('0000') || new Date(check).toISOString().slice(0,16)!==wall)
      throw Error('Line '+line+': invalid calendar date or time.');
    const zone = parts[3].length===3 ? parts[3]+':00' : parts[3];
    const ms = Date.parse(wall+zone);
    if (!Number.isFinite(ms) || ms%STEP!==0)
      throw Error('Line '+line+': check the UTC offset and five-minute boundary.');
    return ms;
  }

  // None of the accepted field types can contain embedded commas, quotes or newlines.
  function fields(line, number) {
    if (line.length>1024) throw Error('Line '+number+': expected up to six short CSV fields.');
    return line.split(',').map(cell=>{
      const value = cell.trim();
      if (!value.includes('"')) return value;
      if (!/^"[^"]*"$/.test(value)) throw Error('Line '+number+': malformed CSV field.');
      return value.slice(1,-1).trim();
    });
  }
  function positive(value, key, line) {
    const n = Number(value);
    if (!/^\+?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(value) || !Number.isFinite(n) || n<=0)
      throw Error('Line '+line+': '+key+' must be a positive finite decimal.');
    return n;
  }
  const bars = [], times = [];
  function parseBars() {
    if (typeof csvText!=='string' || csvText.length>8*1024*1024)
      throw Error('Choose a UTF-8 CSV no larger than 8 MiB.');
    const lines = csvText.split(/\r\n?|\n/,50003);
    if (lines.length>50002) throw Error('Select at most 50,000 closes per import.');
    const header = fields(lines[0],1).map(s=>s.toLowerCase());
    if (!required.every(k=>header.includes(k)))
      throw Error('Required CSV columns are timestamp,es,nq,zn.');
    if (new Set(header).size!==header.length || header.some(k=>!allowed.includes(k)))
      throw Error('Remove duplicate or extra columns. Only bid_size and ask_size are optional.');
    const idx = Object.fromEntries(header.map((k,i)=>[k,i]));
    if (('bid_size' in idx)!==('ask_size' in idx))
      throw Error('Supply bid_size and ask_size together.');
    for (let i=1; i<lines.length; i++) {
      if (lines[i]==='') continue;
      if (bars.length>=50000) throw Error('Select at most 50,000 closes per import.');
      const line = i+1, cells = fields(lines[i],line);
      if (cells.length!==header.length) throw Error('Line '+line+': wrong number of columns.');
      const ms = timestamp(cells[idx.timestamp],line);
      if (times.length && ms<=times[times.length-1])
        throw Error('Line '+line+': close timestamps must be unique and increasing.');
      const price = key=>positive(cells[idx[key]],key,line);
      let queue = null;
      if (cells[idx.bid_size] || cells[idx.ask_size]) {
        const bid = price('bid_size'), ask = price('ask_size');
        if (!Number.isFinite(bid+ask)) throw Error('Line '+line+': queue sizes are too large.');
        queue = (bid-ask)/(bid+ask);
      }
      bars.push({time:eastern(ms), es:price('es'), nq:price('nq'), zn:price('zn'), queue, ofi:null});
      times.push(ms);
    }
  }

  function newsWindows(text) {
    if (text == null) return null;
    if (typeof text !== 'string' || text.length > 8*1024*1024)
      throw Error('Choose a UTF-8 calendar no larger than 8 MiB.');
    const lines = text.split(/\r\n?|\n/,50003);
    if (!/^\s*(?:timestamp|"timestamp")\s*$/i.test(lines[0]))
      throw Error('The second CSV must be a news calendar with only a timestamp column.');
    if (lines.length>50002) throw Error('Select at most 50,000 scheduled events.');
    const blocked = new Set();
    let previous = -Infinity, events = 0;
    for (let i=1; i<lines.length; i++) {
      if (!lines[i].trim()) continue;
      const cells = fields(lines[i],i+1);
      if (cells.length!==1) throw Error('Calendar line '+(i+1)+': expected one timestamp.');
      const ms = timestamp(cells[0],i+1);
      if (ms<previous) throw Error('Sort the news calendar by release time.');
      if (++events>50000) throw Error('Select at most 50,000 scheduled events.');
      previous = ms;
      for (let k=-1; k<=3; k++) blocked.add(ms+k*STEP);
    }
    if (events && !times.some(t=>blocked.has(t)))
      throw Error('No news windows overlap these closes. Check the calendar dates and time zone.');
    return blocked;
  }

  // Householder QR solves the small least-squares problem without forming X'X.
  // Reuse the work arrays. Never include the target row in its own regression.
  const work = Array.from({length:5},()=>new Float64Array(FIT));
  const returns = [];
  function fit(p) {
    const n = returns.length;
    let scale = 0;
    for (let k=0; k<=p; k++) {
      const column = work[k];
      let sq = 0;
      for (let i=0; i<FIT; i++) {
        const value = returns[n-FIT+i][k===p ? 4 : k];
        if (value==null) return null; // Missing snapshots invalidate only the augmented fit.
        column[i] = value;
        sq += value*value;
      }
      if (k<p) scale = Math.max(scale, Math.sqrt(sq));
    }
    for (let k=0; k<p; k++) {
      const v = work[k];
      let sq = 0;
      for (let i=k; i<FIT; i++) sq += v[i]*v[i];
      const norm = Math.sqrt(sq);
      if (norm<=Number.EPSILON*FIT*scale) return null;
      const diag = v[k]>=0 ? -norm : norm;
      v[k] -= diag;
      const factor = -1/(diag*v[k]);
      for (let j=k+1; j<=p; j++) {
        const c = work[j];
        let dot = 0;
        for (let i=k; i<FIT; i++) dot += v[i]*c[i];
        const d = factor*dot;
        for (let i=k; i<FIT; i++) c[i] -= d*v[i];
      }
      v[k] = diag;
    }
    const beta = work[p].slice(0,p);
    for (let k=p-1; k>=0; k--) {
      for (let j=k+1; j<p; j++) beta[k] -= work[j][k]*beta[j];
      beta[k] /= work[k][k];
    }
    return beta;
  }

  function signedArea(i) {
    if (times[i]-times[i-PATH]!==PATH*STEP) return null;
    const start = bars[i-PATH];
    let area = 0, x = 0, y = 0;
    for (let j=i-PATH+1; j<=i; j++) {
      const es = BP*Math.log(bars[j].es/start.es);
      const nq = BP*Math.log(bars[j].nq/start.nq);
      area += x*nq-y*es;
      x = es;
      y = nq;
    }
    return area/2;
  }

  parseBars();
  const blocked = newsWindows(calendarText);
  const errors = [], depthErrors = [];
  let first = -1, last = -1, focus = -1;
  for (let i=1; i<bars.length; i++) {
    if (times[i]-times[i-1]!==STEP) continue;
    const b = bars[i], prev = bars[i-1];
    const change = key=>BP*(b[key]-prev[key])/prev[key];
    const es = change('es'), zn = change('zn'), nq = change('nq');
    if (![es,zn,nq].every(Number.isFinite)) throw Error('Price change out of range at '+b.time+'.');
    const beta = returns.length>=FIT ? fit(3) : null;
    const depth = beta && b.queue!=null ? fit(4) : null;
    returns.push([1,es,zn,b.queue,nq]);
    if (!beta) continue;
    const estimate = v=>v[0]+v[1]*es+v[2]*zn;
    const expected = estimate(beta);
    const gap = nq-expected;
    const depthError = depth ? nq-estimate(depth)-depth[3]*b.queue : null;
    Object.assign(b, {
      fair:prev.nq*(1+expected/BP), gap, beta_es:beta[1], beta_zn:beta[2],
      hedge:beta[1]*b.nq*20/(50*b.es), area:signedArea(i),
      rank:null, rmse:null, depth_rmse:null, news:blocked?.has(times[i]) ?? null
    });

    if (errors.length>=HISTORY) {
      let count = 0, sum = 0, aug = 0, complete = true;
      for (let j=errors.length-HISTORY; j<errors.length; j++) {
        if (Math.abs(errors[j])<Math.abs(gap)) count++;
        sum += errors[j]**2;
        if (depthErrors[j]==null) complete = false;
        else aug += depthErrors[j]**2;
      }
      b.rank = 100*(count/HISTORY);
      if (complete) {
        b.rmse = Math.sqrt(sum/HISTORY);
        b.depth_rmse = Math.sqrt(aug/HISTORY);
      }
      if (first<0) first = i;
      last = i;
      // Forward marks are display fields only and never enter the fits or the rank.
      if (times[i+1]-times[i]===STEP) {
        focus = i;
        const end = bars[i+1], side = -Math.sign(gap);
        const dn = end.nq-b.nq, ds = end.es-b.es, dz = end.zn-b.zn;
        const factor = b.nq*(b.beta_es*ds/b.es+b.beta_zn*dz/b.zn);
        b.remaining = gap+BP*(dn-factor)/prev.nq;
        b.nq_pnl = side*20*dn;
        b.es_unit = -side*50*ds;
        b.contracts = side ? Math.sign(b.hedge)*Math.round(Math.abs(b.hedge)) : 0;
      }
    }
    if (Object.values(b).some(x=>typeof x==='number' && !Number.isFinite(x)) ||
        (depthError!=null && !Number.isFinite(depthError)))
      throw Error('Numerical range exceeded at '+b.time+'. Please check the prices and units.');
    errors.push(gap);
    depthErrors.push(depthError);
  }
  if (first<0)
    throw Error('Need at least 784 adjacent five-minute returns with independent ES and ZN moves.');
  const start = Math.max(0,first-78);
  const prior = bars.slice(0,start).filter(r=>r.gap!=null).map(r=>r.gap);
  return {
    rows:bars.slice(start), prior_gaps:prior.slice(-HISTORY), focus:(focus<0?last:focus)-start,
    source:'CSV', simulation:false, fit:FIT, history:HISTORY,
    first:bars[0].time.slice(0,10), last:bars[bars.length-1].time.slice(0,10)
  };
}

if (typeof module!=='undefined' && module.exports) module.exports = {buildPriceFeed};
