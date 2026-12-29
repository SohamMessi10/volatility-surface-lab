// Local report state. A second, simulated feed can accompany a personal report.
const $ = id => document.getElementById(id);
const all = (selector, root = document) => [...root.querySelectorAll(selector)];
const icons = {
  arrow:'M4 12h16m-7-7 7 7-7 7',
  pulse:'M2 12h5l3-8 4 16 3-8h5',
  chart:'M4 19V12m7 7V5m7 14V9M2 22h20',
  list:'M8 6h13M8 12h13M8 18h13M3 6h.3M3 12h.3M3 18h.3',
  flask:'M9 3h6M10 3v6L4 19q-.7 2 1.4 2h13.2q2.1 0 1.4-2L14 9V3M8 13h8',
  history:'M3 12a9 9 0 1 0 3-6.7L3 8m0-5v5h5m4-1v5l3 2',
  sun:'M7.5 12a4.5 4.5 0 1 0 9 0 4.5 4.5 0 1 0-9 0M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.4 1.4m11.2 11.2L19 19M5 19l1.4-1.4M17.6 6.4 19 5',
  moon:'M20 15A9 9 0 0 1 9 4a9 9 0 1 0 11 11Z',
  help:'M2.5 12a9.5 9.5 0 1 0 19 0 9.5 9.5 0 1 0-19 0M9 9a3 3 0 1 1 4.6 2.55Q12 12.5 12 14m0 3h.01',
  download:'M12 3v12m-5-5 5 5 5-5M4 15v4a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-4',
  info:'M2.5 12a9.5 9.5 0 1 0 19 0 9.5 9.5 0 1 0-19 0M12 11v5m0-9h.01',
  calendar:'M6 5h12a3 3 0 0 1 3 3v10a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3V8a3 3 0 0 1 3-3Z M7 3v4m10-4v4M3 10h18',
  sliders:'M3 7h4m5 0h9M3 17h10m5 0h3M7 7a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0M13 17a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0',
  reset:'M3 5v5h5m-5 0a9 9 0 1 1 1.5 7',
  layers:'M12 3 2 8l10 5 10-5z M2 12l10 5 10-5M2 16l10 5 10-5',
  expand:'M4 9V4h5m6 0h5v5M4 15v5h5m6 0h5v-5',
  shrink:'M4 9h5V4m6 0v5h5M4 15h5v5m6 0v-5h5',
  prev:'M6 5v14m13-13L9 12l10 6z',
  next:'M18 5v14M5 6l10 6-10 6z',
  play:'M7 4v16l13-8z',
  pause:'M6 5h4v14H6zM14 5h4v14h-4z',
  right:'m9 6 6 6-6 6',
  left:'m15 6-6 6 6 6',
  down:'m6 9 6 6 6-6',
  path:'M2 7h3c6 0 6 10 12 10h4m-3-3 3 3-3 3M2 17h3q2 0 4-2m6-7q1-1 3-1h3m-3-3 3 3-3 3',
  hedge:'m3 8 9-4 9 4M12 4v16m-4 0h8M6 7l-4 8h8L6 7Zm12 0-4 8h8l-4-8Z',
  jump:'m4 6 6 6-6 6m8-12 6 6-6 6M21 5v14',
  bookmark:'M6 4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v17l-6-4-6 4Z',
  coins:'M4 7a8 4 0 1 0 16 0 8 4 0 1 0-16 0m0 0v10a8 4 0 1 0 16 0V7M4 12a8 4 0 1 0 16 0',
  minus:'M5 12h14', plus:'M5 12h14M12 5v14',
  close:'M6 6l12 12M18 6 6 18',
  check:'m5 12 5 5L20 7',
  long:'M6 18 18 6M7 6h11v11',
  short:'M6 6l12 12M7 18h11V7',
  keyboard:'M4 5h16q2 0 2 2v10q0 2-2 2H4q-2 0-2-2V7q0-2 2-2ZM6 9h.1m4 0h.1m4 0h.1m4 0h.1M6 12h.1m4 0h.1m4 0h.1m4 0h.1M9 15h6'
};
function icon(name) {
  return '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="'+icons[name]+'"/></svg>';
}
all('i[data-icon]').forEach(node => node.innerHTML = icon(node.dataset.icon));

const set = (id, value) => $(id).textContent = value;
const sign = n => n<0 ? '−' : n>0 ? '+' : '';
const fmt = (n, decimals=2) => n.toLocaleString('en-US', {
  minimumFractionDigits:decimals, maximumFractionDigits:decimals
});
const signed = (n, decimals=2) => sign(n)+fmt(Math.abs(n),decimals);
const cash = n => sign(n)+'$'+fmt(Math.abs(n), Number.isInteger(n) ? 0 : 2);
const bp = (n, decimals=2) => signed(n,decimals)+' bp';
const tone = n => n>0 ? 'up' : n<0 ? 'down' : '';
const dateOf = r => r.time.slice(0,10);
const clock = r => r.time.slice(11,16);
const labelDate = (d,short=false) => new Date(d+'T12:00Z').toLocaleDateString('en-US',
  {month:'short',day:'numeric',year:short ? undefined : 'numeric',timeZone:'UTC'});
const isOutcome = r => r.remaining != null && r.gap!==0;
const narrowed = r => Math.abs(r.remaining)<Math.abs(r.gap);
const clamp = (n,a,b) => Math.min(b, Math.max(a,n));
const pct = (n,total) => total ? fmt(100*n/total,1)+'%' : '—';
const mean = (group,key) => group.reduce((sum,r)=>sum+key(r),0)/group.length;
function paint(id,text,color=''){
  set(id,text);
  $(id).classList.remove('up','down','warn','blue','muted');
  if (color) $(id).classList.add(color);
}
function press(group,field,value) {
  all('button',$(group)).forEach(b => b.setAttribute('aria-pressed',b.dataset[field]===String(value)));
}
let toastTimer;
function toast(message) {
  clearTimeout(toastTimer);
  set('toast',message);
  $('toast').hidden=false;
  toastTimer=setTimeout(()=>$('toast').hidden=true,2200);
}
const sessionValues=new Map();
function readLocal(key, fallback) {
  if(sessionValues.has(key)) return sessionValues.get(key);
  try { return JSON.parse(localStorage.getItem('vollens-stat-arb-'+key)) ?? fallback; }
  catch { return fallback; }
}
function saveLocal(key, value) {
  sessionValues.set(key,value);
  try { localStorage.setItem('vollens-stat-arb-'+key,JSON.stringify(value)); }
  catch { /* Offline files may have no local storage. Keep the current session usable. */ }
}

const report = JSON.parse($('payload').textContent);
const feeds = report.demo ? [report.demo, report] : [report];
const defaults = {threshold:90,fee:2.5,slip:0.5};
let params = {...defaults};
const instruments = {
  nq: {title:'Nasdaq-100', color:'var(--blue)', digits:2},
  es: {title:'S&P 500', color:'var(--up)', digits:2},
  zn: {title:'10Y Treasury', color:'var(--violet)', digits:4}
};
const price = (r,key) => fmt(r[key], instruments[key].digits);
let feed, rows, sessions, valid, outcomes, current, gapHistory;
const defaultZoom=()=>matchMedia('(max-width: 580px)').matches?37:0;
let tab='replay', symbol='nq', compare=false, estimates=true, zoom=defaultZoom(), override=null;
let saved=new Set(), saveKey, timer=null;
const selected = () => rows[current];
const session = () => sessions.get(dateOf(selected()));
const checkRank = r => r.rank>=params.threshold;
function checks(r) {
  return [checkRank(r), r.queue==null ? null : r.queue*r.gap>0,
    r.depth_rmse==null ? null : r.depth_rmse<r.rmse];
}
const complete = r => r.news!=null && !checks(r).includes(null);
const passed = r => r.news===false && checks(r).every(Boolean);
const allCovered = () => outcomes.some(complete);
const queueChange = r => r.depth_rmse==null || r.rmse===0 ? null : 100*(r.depth_rmse/r.rmse-1);
// A manual ES adjustment applies only to the selected close, never to sample statistics.
function mark(r, contracts=r.contracts, settings=params) {
  const es = contracts*r.es_unit;
  const gross = r.nq_pnl + es;
  const fees = 2*((1+Math.abs(contracts))*settings.fee + settings.slip*(5+Math.abs(contracts)*12.5));
  return {es,gross,fees,net:gross-fees};
}
function switchFeed(index) {
  stop();
  $('toast').hidden=true;
  feed=feeds[index];
  rows=feed.rows;
  gapHistory=feed.prior_gaps.slice();
  sessions=new Map();
  valid=[]; outcomes=[];
  for (const [i,r] of rows.entries()) {
    r.i=i;
    r.historyEnd=gapHistory.length;
    if(r.gap!=null) gapHistory.push(r.gap);
    const key=dateOf(r);
    if (!sessions.has(key)) sessions.set(key,{bars:[],ranked:[]});
    sessions.get(key).bars.push(r);
    if (r.rank!=null) {
      sessions.get(key).ranked.push(r);
      valid.push(r);
      if (isOutcome(r)) outcomes.push(r);
    }
  }
  $('date').replaceChildren();
  $('filterDate').replaceChildren(new Option('All sessions',''));
  for (const [day,group] of sessions) {
    if (!group.ranked.length) continue;
    for (const id of ['date','filterDate']) $(id).add(new Option(labelDate(day),day));
  }
  for(const btn of all('#tabs button')) btn.disabled=!valid.length && btn.dataset.tab!=='range';
  if(!valid.length){
    set('source','Import prices');
    $('sourceSelect').selectedIndex=-1;
    set('sourceNote','Local research');
    rangeFeed();
    return switchTab('range');
  }
  current=feed.focus;
  override=null;
  saveKey=feed===importedFeed?null:['saved',feed.source,feed.first,feed.last,rows.length,rows[0].nq].join('-');
  const previous=saveKey?readLocal(saveKey,[]):(feed.pins??[]);
  saved=new Set(Array.isArray(previous)?previous:[]);
  set('source',feed.simulation ? 'Simulation' : feed.source);
  $('sourceBox').classList.toggle('yahoo',feed.source==='Yahoo Finance');
  $('sourceGlyph').innerHTML=icon(feed.simulation?'flask':'history');
  $('sourceBox').classList.toggle('history',!feed.simulation);
  $('sourceSelect').value=String(index);
  $('sourceBox').title=feed.simulation?'Synthetic prices, book and events':feed.source+' · '+labelDate(feed.first)+' – '+labelDate(feed.last);
  const reset='Return to initial close';
  $('reset').title=reset;
  $('reset').setAttribute('aria-label',reset);
  set('sourceNote',feed.simulation?'Simulated data':feed.source+' · Personal research');
  logFilter='large'; logPage=0; binFilter=null; activeBin=null;
  $('sort').value='time';
  initStudy();
  rangeFeed();
  render();
}

function toggleSaved(r) {
  if(saved.has(r.time)) saved.delete(r.time);
  else saved.add(r.time);
  if(saveKey) saveLocal(saveKey,[...saved]);
  else feed.pins=[...saved];
  toast(saved.has(r.time)?'Saved in Signal log':'Removed from saved closes');
  if(tab==='log') showLog(); else showPin();
}

function exportCsv() {
  const file=valid.map(r=>{
    const {i,historyEnd,remaining,nq_pnl,es_unit,...fields}=r;
    const [rank,queue,error]=checks(r);
    const m=isOutcome(r) ? mark(r) : {};
    const a=factorBreakdown(rows[i-1],r);
    return {...fields,...forecastColumns(dateOf(r)),es_contribution_bp:a?.es,zn_contribution_bp:a?.zn,intercept_bp:a?.intercept,source:feed.source,simulation:feed.simulation,cutoff:params.threshold,
      rank_check:rank,queue_check:queue,error_check:error,screened:complete(r)?passed(r):null,
      fee_per_side:params.fee,ticks_per_fill:params.slip,next_remaining_bp:remaining,
      next_nq_pnl:nq_pnl,next_es_pnl:m.es,next_gross:m.gross,assumed_cost:m.fees,next_net:m.net,
      saved:saved.has(r.time)};
  });
  downloadRecords(file,feed.simulation?'simulated-residuals.csv':'residuals.csv');
  toast(file.length+' closes exported with the model hedge');
}
function downloadRecords(file,name){
  const keys=Array.from(new Set(file.flatMap(Object.keys)));
  const csv=[keys.join(','),...file.map(r=>keys.map(k=>r[k]??'').join(','))].join('\r\n');
  const a=document.createElement('a');
  a.download=name;
  a.href=URL.createObjectURL(new Blob([csv],{type:'text/csv'}));
  a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),1000);
}
