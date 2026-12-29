// The daily research view has its own origin. Only previously issued estimates
// cross the boundary into the intraday study, indexed by the exact target date.
const rangeNames={naive:'Prior range',mean:'20-session mean',ar:'Range AR(1)',har:'HAR volatility',vxn:'HAR + VXN'};
const rangeKeys=Object.keys(rangeNames);
let daily=[], forecasts=[], priorByDate=new Map(), origin=-1, model='vxn', span=63;
let dailySource='', dailyUpload=null, selectedContract='NQ', inspected=0;
const rNumber=(n,d=1)=>Number.isFinite(n)?fmt(n,d):'—';
const pts=n=>Number.isFinite(n)?fmt(n,1)+' pts':'—';
const usd=n=>'$'+fmt(n);
const hasTape=()=>!!valid?.length;
const isLinked=()=>!feed.simulation && hasTape() && (dailyUpload || feed===report);
const targetLabel=i=>forecasts[i].target?labelDate(forecasts[i].target,true):'Next session';
function refreshLinks(){
  priorByDate=isLinked()?priorForecasts(forecasts,model):new Map();
  for(const d of priorByDate.keys()){
    if(!sessions.get(d)?.ranked.length) priorByDate.delete(d);
  }
  $('testRegime').disabled=![...priorByDate.values()].some(f=>f.regime);
  if($('testRegime').disabled) $('testRegime').value='all';
}
function loadDays(data,source){
  const study=rangeStudy(data);
  daily=data; forecasts=study; dailySource=source;
  origin=data.length-1;
  model=rangeKeys.findLast(k=>study.at(-1)?.[k])||'naive';
  $('rDay').replaceChildren(...data.map((d,i)=>new Option(labelDate(d.date),i)));
  $('rModel').replaceChildren(...rangeKeys.map(k=>new Option(rangeNames[k],k)));
  $('testRegime').value='all';
  refreshLinks();
}
function rangeFeed(){
  const built=feed===report && report.dailyCSV;
  if(feed.simulation) loadDays([],'');
  else if(dailyUpload) loadDays(dailyUpload,'Daily CSV');
  else if(built){
    try{loadDays(parseRangeCSV(built),report.dailyProvider==='hourly'?'Yahoo Finance · Cboe':'Daily CSV')}
    catch(err){loadDays([],'');toast(err.message)}
  }
  else loadDays([],'');
}
function goOrigin(i){
  origin=clamp(i,0,daily.length-1);
  if(!forecasts[origin][model]){
    model=rangeKeys.findLast(k=>forecasts[origin][k]);
    toast('Insufficient inputs at this close. Switched to '+rangeNames[model]+'.');
  }
  refreshLinks();
  switchTab('range');
}
function showRange(){
  set('sourceNote',dailySource||'Local imports');
  set('cadence','Daily');
  $('rangeLoad').hidden=!daily.length;
  $('rangeEmpty').hidden=!!daily.length;
  $('rangeMain').hidden=!daily.length;
  $('export').disabled=!daily.length;
  if(!daily.length) return;
  $('sourceBox').title='Five-minute data · '+(feed.empty?'Import CSV':feed.source);
  const row=forecasts[origin], f=row[model], normal=row.mean?.point;
  const provider=dailySource==='Daily CSV'?'Daily CSV · Supplied sessions':'Yahoo Finance NQ=F · Cboe VXN · 09:00–16:00 ET';
  set('rangeSource',provider+' · '+(origin+1)+' sessions through '+labelDate(row.date));
  $('rDay').value=origin;
  set('rAsOf','As of '+labelDate(row.date));
  $('rPrev').disabled=origin<=0;
  $('rLatest').disabled=$('rNext').disabled=origin===daily.length-1;
  $('rModel').value=model;
  for(const o of $('rModel').options) o.disabled=!row[o.value];
  set('rTarget',row.target?'Range for '+labelDate(row.target,true):'Next eligible session');
  set('rPoint',pts(f.point));
  set('rBand',f.lo==null?'Pending':fmt(f.lo,1)+' – '+fmt(f.hi,1));
  set('rRelative',normal?signed(100*(f.point/normal-1),1)+'%':'—');
  const match=priorByDate.has(row.target);
  $('rReplay').hidden=!match;
  $('rTest').hidden=$('testRegime').disabled;
  $('rTest').title='Uses the selected model on each session in the Backtest sample';
  set('rMatch',match?'Prior-close estimate for the '+targetLabel(origin)+' replay.':
    priorByDate.size?priorByDate.size+' replay sessions have a prior '+rangeNames[model]+' forecast.':
    'No matching intraday sessions. Import aligned five-minute prices to link Replay.');
  const days=daily.slice(0,origin+1);
  drawRange();
  rangeScores();
  drawLag('rReturns','Log return',lagPairs(days,'return'));
  drawLag('rVol','Realized vol',lagPairs(days,'rv'));
  showSize();
}
function scoreRange(){
  const keys=rangeKeys.filter(k=>forecasts.slice(0,origin).some(r=>r[k]?.lo!=null));
  return rangeComparison(forecasts,keys,origin);
}
function rangeScores(){
  const s=scoreRange();
  const base=s.metrics.naive?.mae;
  set('rPeriodNote',s.count?s.count+' matched targets · '+labelDate(s.first)+' – '+labelDate(s.last)+
    ' · Errors in NQ points':'Each model needs 40 earlier forecast errors before its interval can be scored.');
  $('rRows').replaceChildren();
  for(const key of rangeKeys){
    const a=s.metrics[key];
    const improvement=base && a?.mae!=null?100*(1-a.mae/base):null;
    const available=!!forecasts[origin][key];
    const tr=document.createElement('tr');
    tr.classList.toggle('chosen',key===model);
    tr.innerHTML='<td><button aria-pressed="'+(key===model)+'">'+rangeNames[key]+'</button></td>'+
      '<td>'+rNumber(a?.mae,2)+'</td><td class="'+tone(improvement)+'">'+
      (key==='naive'||improvement==null?'—':signed(improvement,1)+'%')+'</td>'+
      '<td>'+(a?.coverage==null?'—':fmt(a.coverage,1)+'%')+'</td><td>'+rNumber(a?.bias,1)+'</td>';
    tr.querySelector('button').disabled=!available;
    if(available) tr.onclick=()=>chooseModel(key);
    else tr.title='Insufficient history or missing predictors at this close';
    $('rRows').append(tr);
  }
  const currentMetric=s.metrics[model];
  set('rExplain','MAE is mean absolute error. Positive improvement means lower error than the prior range. Bias is forecast minus actual. '+
    (currentMetric?.width!=null?'Mean band width for '+rangeNames[model]+' was '+pts(currentMetric.width)+'.':'Unscored models show a dash.'));
}
function chooseModel(key){
  if(!forecasts[origin]?.[key]) return;
  model=key;
  refreshLinks(); showRange();
}
