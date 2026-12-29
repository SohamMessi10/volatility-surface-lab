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
function drawLag(id,title,data){
  const {pairs,r,mx,my,slope}=data;
  const el=$(id);
  el.innerHTML='<div class="line">'+title+'<b>'+(r==null?'—':signed(r,3))+'</b></div>';
  if(r==null){el.innerHTML+='<p class="caption">Insufficient variation or history</p>';return}
  const vals=pairs.flat();
  const lo=Math.min(...vals), hi=Math.max(...vals);
  const x=v=>12+184*(v-lo)/(hi-lo),y=v=>142-130*(v-lo)/(hi-lo);
  const dots=pairs.map(([a,b])=>'M'+x(a).toFixed(2)+' '+y(b).toFixed(2)+'h.01').join('');
  let paths='';
  for(let i=0;i<=4;i++){
    paths+=svgLine(12+i*46,12,12+i*46,142,'var(--line)')+svgLine(12,12+32.5*i,196,12+32.5*i,'var(--line)');
  }
  el.innerHTML+='<svg viewBox="0 0 208 164" role="img" aria-label="'+title+' today against next session, correlation '+fmt(r,3)+'">'+
    paths+'<path d="'+dots+'" fill="none" stroke="var(--brand)" opacity=".48" stroke-linecap="round" stroke-width="3"/>'+
    svgLine(12,y(my+slope*(lo-mx)),196,y(my+slope*(hi-mx)),'var(--fg)',1.35)+
    textAt(12,158,fmt(lo,1),'start')+textAt(196,158,fmt(hi,1),'end')+'</svg>'+
    '<span>'+fmt(pairs.length,0)+' pairs · R² '+fmt(100*r*r,1)+'%</span>';
}
function drawRange(){
  const el=$('rPlot'), w=el.clientWidth,h=el.clientHeight;
  if(tab!=='range'||!daily.length||!w||!h) return;
  const start=Math.max(0,origin-span+1), n=origin-start;
  const visible=forecasts.slice(start,origin+1);
  const left=12, right=w-(w<530?47:68),bottom=h-31;
  const x=i=>n?left+(right-left)*(i-start)/n:right;
  const allValues=visible.flatMap((v,j)=>[j===n?null:v.actual,v[model]?.point,v[model]?.hi]).filter(Number.isFinite);
  const peak=Math.max(...allValues)*1.06;
  const y=v=>10+(bottom-10)*(1-v/peak);
  let svg='';
  const step=steppedRange([0,peak],5).step;
  for(let j=0;j<=6&&step*j<=peak;j++){
    const v=j*step;
    svg+=svgLine(left,y(v),right,y(v),'var(--grid)')+textAt(right+8,y(v)+4,fmt(v,Number.isInteger(step)?0:2),'start');
  }
  const ticks=Math.min(n,w<500?3:6);
  for(let j=0;j<=ticks;j++){
    const i=ticks?start+Math.round(j*n/ticks):origin;
    const name=i===origin&&!forecasts[i].target?'Next':targetLabel(i);
    svg+=textAt(x(i),h-6,name,j===ticks?'end':j===0?'start':'middle');
  }
  // Break the paths at missing values. Never display a realized outcome beyond the origin.
  let upper=[],lower=[],fc=[],actual=[];
  const band=()=>{
    if(upper.length) svg+='<polygon points="'+pathOf([...upper,...lower.reverse()])+'" fill="#527fff" opacity=".21"/>';
    upper=[];lower=[];
  };
  for(let i=start;i<=origin;i++){
    const f=forecasts[i][model];
    if(f?.lo!=null){upper.push([x(i),y(f.hi)]);lower.push([x(i),y(f.lo)])}else band();
  }
  band();
  for(let i=start;i<=origin;i++){
    const r=forecasts[i],f=r[model];
    if(i<origin) actual.push([x(i),y(r.actual)]);
    if(f) fc.push([x(i),y(f.point)]);
    else {svg+=trace(fc,'#729fff',2.1);fc=[]}
  }
  svg+=trace(actual,'#c6cfdd',1.45)+trace(fc,'#729fff',2.1);
  el.innerHTML='<svg aria-hidden="true">'+svg+'<g id="rMarker"></g></svg>';
  function mark(i){
    inspected=clamp(i,start,origin);
    const row=forecasts[inspected], f=row[model], cx=x(inspected), past=inspected<origin;
    $('rMarker').innerHTML=svgLine(cx,6,cx,bottom,'var(--axis)',1,'stroke-dasharray="3 4"')+
      (past?circle(cx,y(row.actual),3.6,'#eff2fb'):'')+(f?circle(cx,y(f.point),4,'#729fff'):'');
    set('rReadout',targetLabel(inspected)+' · Forecast '+pts(f?.point)+(past?' · Actual '+pts(row.actual):' · High − low'));
    $('rInspect').disabled=!f||!past;
  }
  const point=e=>mark(start+Math.round((e.clientX-el.getBoundingClientRect().left-left)*n/(right-left)));
  el.onpointerdown=el.onpointermove=point;
  el.onclick=e=>{point(e);$('rInspect').click()};
  el.onkeydown=e=>{
    if(e.key==='Enter'){e.preventDefault();$('rInspect').click()}
    if(['ArrowRight','ArrowLeft','Home','End'].includes(e.key)){
      e.preventDefault();mark(({Home:start,End:origin,ArrowRight:inspected+1,ArrowLeft:inspected-1})[e.key]);
    }
  };
  mark(origin);
}
function showSize(){
  if(origin<0) return;
  const f=forecasts[origin][model];
  const calc=point=>positionScenario(point,selectedContract,...['riskBudget','riskFraction','riskCost'].map(k=>$(k).valueAsNumber));
  const s=calc(f.point),stress=calc(f.hi);
  set('rSpecs',selectedContract+' · $'+(selectedContract==='NQ'?'20':'2')+' per point · 0.25-point tick');
  set('riskStop',s?fmt(s.stop)+' pts':'—');
  set('riskOne',s?usd(s.perContract):'—');
  set('riskQty',s?fmt(s.count,0):'—');
  set('riskTotal',s?usd(s.risk):'—');
  set('riskNote',!s?'Enter a positive budget, a stop up to 100% and nonnegative fees plus slippage.':
    !s.count?'One contract exceeds the budget.':stress?'At the upper range estimate the same budget fits '+stress.count+' contract'+(stress.count===1?'':'s')+'.':'The upper band is still calibrating.');
}
function exportRange(){
  const file=[];
  const scores=scoreRange();
  const eligible=new Set(scores.indices);
  for(let i=0;i<=origin;i++){
    const row=forecasts[i], d=daily[i];
    for(const key of rangeKeys){
      const f=row[key]; if(!f) continue;
      const actual=i===origin?null:row.actual;
      file.push({provider:dailySource,window_et:dailySource==='Daily CSV'?'user':'09:00-16:00',as_of:row.date,
        open:d.open,high:d.high,low:d.low,close:d.close,rv_daily_pct:d.rv,vxn_annual_pct:d.vxn,
        target:row.target,model:key,training:f.training,calibration:f.calibration,forecast_pts:f.point,
        low80:f.lo,high80:f.hi,actual_pts:actual,error_pts:actual==null?null:f.point-actual,
        matched:eligible.has(i)&&Object.hasOwn(scores.metrics,key)});
    }
  }
  downloadRecords(file,'nq-range-'+daily[origin].date+'.csv');
  toast('Forecasts through '+labelDate(daily[origin].date)+' exported');
}
$('rMethod').onclick=()=>{
  const d=daily[origin],f=forecasts[origin][model];
  info('NQ range methodology','<p><b>'+labelDate(d.date)+'</b> · High '+fmt(d.high)+' · Low '+fmt(d.low)+' · Close '+fmt(d.close)+'</p>'+
    '<p>Daily RV '+(d.rv==null?'unavailable':fmt(d.rv,3)+'%')+' · VXN '+(d.vxn==null?'unavailable':fmt(d.vxn)+'%')+'</p>'+
    (dailySource==='Daily CSV'?'<p>Imported sessions. Verify futures rolls, date alignment and publication times in the source file.</p>':
    '<p>Yahoo Finance NQ=F hourly bars from 09:00 to 16:00 ET. QQQ timestamps and volume identify full cash sessions. RV is the square root of summed squared hourly log returns from the open, in percent. Cboe VXN uses the previous trading day’s close. The generic futures series may roll.</p>')+
    '<p>The target is the high minus low of the next eligible session. Missing or shortened sessions can create gaps. This estimate carries no direction.</p>'+
    '<p>Baselines use the previous range and 20-session mean. AR fits log range relative to prior close using its last value. HAR uses logged 1, 5 and 22-session mean realized volatility. The extension adds log VXN. Regressions use 60–252 resolved observations and convert log forecasts back to points.</p>'+
    '<p>'+rangeNames[model]+' uses '+f.training+' observations. The 80% interval uses the 10th and 90th percentiles of earlier log errors ('+f.calibration+' available, 40 required, 126 maximum). Coverage measures the fraction of observed ranges inside the band.</p>'+
    '<p>Scores compare only dates with calibrated forecasts for every scored model. Choosing a model after reviewing results can overstate future performance.</p>');
};
$('riskMethod').onclick=()=>info('Sizing assumptions','<p>This user-defined scenario sizes a single NQ or MNQ position. It excludes the ES hedge and does not change the backtest.</p>'+
  '<p>Multiply the forecast by the selected stop percentage, round up to the next tick and multiply by dollars per point. Add round-trip fees and slippage per contract. Divide the budget by that cost and round down to whole contracts.</p>'+
  '<p>Stops can fill at worse prices. Margin, gaps and liquidity can change actual risk. Contract specifications from CME Group · <a target="_blank" rel="noopener" href="https://www.cmegroup.com/markets/equities/nasdaq/e-mini-nasdaq-100.contractSpecs.html">NQ</a> · <a target="_blank" rel="noopener" href="https://www.cmegroup.com/markets/equities/nasdaq/micro-e-mini-nasdaq-100.contractSpecs.html">MNQ</a></p>');
$('rInspect').onclick=()=>goOrigin(inspected);
$('rModel').onchange=e=>chooseModel(e.target.value);
$('rDay').onchange=e=>goOrigin(+e.target.value);
$('rPrev').onclick=()=>goOrigin(origin-1);
$('rNext').onclick=()=>goOrigin(origin+1);
$('rLatest').onclick=()=>goOrigin(daily.length-1);
$('rReplay').onclick=()=>{
  const day=forecasts[origin].target;
  if(day!==dateOf(selected())) current=sessions.get(day).ranked[0].i;
  override=null;switchTab('replay');
};
$('rTest').onclick=()=>{switchTab('backtest');$('regimePanel').scrollIntoView({block:'center'})};
all('#rContract button').forEach(b=>b.onclick=()=>{
  if(selectedContract!==b.dataset.contract) $('riskCost').value='';
  selectedContract=b.dataset.contract;press('rContract','contract',selectedContract);showSize();
});
all('.rSizer input').forEach(el=>el.oninput=showSize);
all('#rPeriod button').forEach(b=>b.onclick=()=>{span=+b.dataset.bars;press('rPeriod','bars',span);drawRange()});
new ResizeObserver(drawRange).observe($('rPlot'));
$('rangeLoad').onclick=$('emptyDaily').onclick=()=>{
  $('rFile').value='';set('rError','');$('rRestore').hidden=!dailyUpload;$('rangeImport').showModal();
};
$('emptyBars').onclick=openImport;
$('rFile').onchange=async e=>{
  const file=e.target.files[0]; if(!file) return;
  try{
    if(file.size>4*1024*1024) throw Error('Choose a file smaller than 4 MiB.');
    const data=parseRangeCSV(await file.text());
    if(!$('rangeImport').open) return;
    loadDays(data,'Daily CSV');dailyUpload=data;
    refreshLinks();$('rangeImport').close();showRange();
  }catch(err){set('rError',err.message)}
};
$('rRestore').onclick=()=>{dailyUpload=null;rangeFeed();$('rangeImport').close();showRange()};

function forecastColumns(day){
  const f=priorByDate.get(day);
  return {daily_source:f?dailySource:null,range_model:f?model:null,range_origin:f?.origin,
    forecast_pts:f?.point,range_low80:f?.low,range_high80:f?.high,range_mean20:f?.normal,range_regime:f?.regime};
}
function regimeTable(opts,days){
  const covered=days.filter(day=>priorByDate.get(day)?.regime);
  $('regimePanel').hidden=!covered.length;
  set('regimeNote',covered.length?rangeNames[model]+' · '+covered.length+' of '+days.length+' sessions matched.':'No prior forecasts with a 20-session baseline in this sample.');
  if(!covered.length) return;
  set('regimeText',rangeNames[model]+' versus the trailing 20-session mean at each prior close. '+covered.length+' of '+days.length+
    ' sessions matched. Both groups use the current rules and hypothetical fills. Small groups can give misleading results.');
  $('regimeRows').replaceChildren();
  for(const [regime,name] of [['wide','Above mean'],['normal','At or below mean']]){
    const group=runBacktest(rows,{...opts,regime},priorByDate).trades;
    const s=summarizeTrades(group);
    const tr=document.createElement('tr');
    const n=covered.filter(day=>priorByDate.get(day).regime===regime).length;
    tr.classList.toggle('chosen',opts.regime===regime);
    tr.innerHTML='<td><button>'+name+'</button></td><td>'+n+'</td><td>'+s.count+'</td><td>'+fixedCash(s.mean)+
      '</td><td>'+(s.count?cash(s.net):'—')+'</td><td>'+(s.count?cash(s.maxDrawdown):'—')+'</td>';
    tr.onclick=()=>{$('testRegime').value=regime;showBacktest();window.scrollTo(0,0)};
    $('regimeRows').append(tr);
  }
}
function showLinks(){
  const f=priorByDate.get(dateOf(selected()));
  set('replayRangeValue',f?pts(f.point):'Unavailable');
  $('replayRange').title=f?rangeNames[model]+' at the '+f.origin+' close':'Open NQ range';
}
$('replayRange').onclick=()=>{
  const f=priorByDate.get(dateOf(selected()));
  if(f) goOrigin(daily.findIndex(d=>d.date===f.origin)); else switchTab('range');
};
function showFactors(){
  const r=selected(),v=factorBreakdown(rows[current-1],r);
  if(!v) return;
  set('factorDate',labelDate(dateOf(r))+' · '+clock(r)+' ET');
  set('factorResult','NQ moved '+bp(v.actual)+'. ES and ZN with the intercept explain '+bp(v.actual-v.residual)+'. The remaining '+bp(v.residual)+' is the signal in Replay.');
  const peak=Math.max(Math.abs(v.es),Math.abs(v.zn),Math.abs(v.intercept),Math.abs(v.residual),.01);
  $('factorBars').innerHTML=[['ES',v.es,r.beta_es],['ZN',v.zn,r.beta_zn],['Intercept',v.intercept],['Residual',v.residual]]
    .map(([title,x,beta])=>'<div><span>'+title+(beta==null?'':' · β '+signed(beta,2))+'</span><i><i style="left:'+
      (50+Math.min(x,0)/peak*50)+'%;width:'+Math.abs(x)/peak*50+'%;background:'+
      (title==='Residual'?'var(--gold)':'var(--brand)')+'"></i></i><b>'+bp(x)+'</b></div>').join('');
  $('factorPrev').disabled=r===valid[0]; $('factorNext').disabled=r===valid.at(-1);
}
$('factorPrev').onclick=()=>move(-1);
$('factorNext').onclick=()=>move(1);
$('factorReplay').onclick=()=>switchTab('replay');
$('factorLink').onclick=()=>{switchTab('analysis');$('factors').scrollIntoView({block:'center'})};
$('regimeRange').onclick=()=>switchTab('range');
