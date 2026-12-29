// A backtest uses a single, non-overlapping book. Replay and Analytics keep their
// five-minute, signal-close semantics even when a different experiment is active.
let studyResult=null, testIndex=0, riskMode=false, activeDates=[];
let importedFeed=null;
const holds=[5,10,15,30,60];
const etTime=iso=>iso.slice(11,16);
const fixedCash=n=>n==null?'—':sign(n)+'$'+fmt(Math.abs(n));
const sampleLabel=()=>feed.simulation?'Simulation':feed===importedFeed?'Imported CSV':feed.source;

function initStudy() {
  activeDates=[...sessions].filter(([,d])=>d.ranked.length).map(([day])=>day);
  for(const id of ['testStart','testEnd']){
    const options=activeDates.map(day=>new Option(labelDate(day),day));
    $(id).replaceChildren(...options);
  }
  $('testEnd').value=activeDates.at(-1);
  const split=Math.min(activeDates.length-1,Math.max(1,Math.floor(.7*activeDates.length)));
  for(const [i,name,n] of [[1,'First',split],[2,'Last',activeDates.length-split]]){
    const option=$('testPeriod').options[i];
    option.disabled=activeDates.length<2;
    option.textContent=name+' '+n+(n===1?' session':' sessions');
  }
  $('testPeriod').value='all';
  const covered=valid.some(complete);
  $('testRule').options[1].disabled=!covered;
  if(!covered) $('testRule').value='rank';
  const missing=[];
  if(!valid.some(r=>r.queue!=null && r.depth_rmse!=null)) missing.push('depth history');
  if(!valid.some(r=>r.news!=null)) missing.push('a news calendar');
  set('testCoverage',covered?'Full filter excludes scheduled news windows.':'Full filter needs '+missing.join(' and ')+'.');
  studyResult=null;
}

function studyOptions(settings=params) {
  const period=$('testPeriod').value;
  const split=Math.min(activeDates.length-1,Math.max(1,Math.floor(.7*activeDates.length)));
  const start=period==='late'?activeDates[split]:period==='custom'?$('testStart').value:activeDates[0];
  const end=period==='early'?activeDates[split-1]:period==='custom'?$('testEnd').value:activeDates.at(-1);
  return {...settings,start,end,regime:$('testRegime').value,window:$('testWindow').value,rule:$('testRule').value,
    hedge:$('testHedge').value,hold:+$('testHold').value,delay:+$('testDelay').value};
}

function showBacktest(){
  const opts=studyOptions();
  const result=runBacktest(rows,opts,priorByDate);
  const stats=summarizeTrades(result.trades);
  const {matched,skippedBusy,skippedMissing,trades}=result;
  const days=activeDates.filter(day=>day>=opts.start&&day<=opts.end);
  const range=labelDate(opts.start)+(opts.start===opts.end?'':' – '+labelDate(opts.end));
  set('testSource',sampleLabel()+' · '+range+' · '+days.length+' ranked session'+(days.length===1?'':'s')+' · Eastern time');
  $('testDates').hidden=$('testPeriod').value!=='custom';
  $('testCut').value=opts.threshold;
  set('testCutValue',opts.threshold+'%');
  set('costText','$'+fmt(opts.fee)+' per side + '+opts.slip+' ticks per fill');
  set('testCount',fmt(stats.count,0));
  for(const [id,value] of Object.entries({testTotal:stats.net,testMean:stats.mean,testGross:stats.gross,
      testNet:stats.net,testCost:-stats.cost,testDD:stats.maxDrawdown,testDelta:stats.delta})){
    const v=stats.count?value:null;
    paint(id,v==null?'—':id==='testMean'||id==='testDelta'?fixedCash(v):cash(v),
      ['testCost','testGross','testDD','testMean'].includes(id)?'':tone(v));
  }
  set('testWin',stats.winRate==null?'—':fmt(stats.winRate,1)+'%');
  set('skipNote',matched+' signals · '+skippedBusy+' skipped during other trades · '+skippedMissing+' with incomplete prices');
  set('testCaveat',(feed.simulation?'Simulated prices include two deliberately chosen moves. ':'')+
    (opts.delay===0?'Signal-close execution assumes an immediate fill at a price already used in the signal. ':'Orders use the close five minutes after the signal. ')+
    'Closing prices are hypothetical fills. Repeated comparisons on the same dates can overstate performance.');
  let total=0,peak=0;
  const points=[{net:0,bench:0,dd:0,benchDD:0}];
  for(const trade of trades){
    total+=trade.unhedged;
    peak=Math.max(peak,total);
    points.push({net:trade.equity,bench:total,dd:trade.drawdown,benchDD:total-peak});
  }
  const keep=studyResult && JSON.stringify(studyResult.opts)===JSON.stringify(opts);
  studyResult={opts,stats,points,trades};
  if(!keep) testIndex=trades.length;
  $('export').disabled=!trades.length;
  regimeTable(opts,days);
  showContribution(stats,opts);
  drawStudy();
  drawMatrix();
}

function showContribution(s,opts){
  const band=$('testRange');
  band.replaceChildren();
  const risk=opts.hedge==='none'?null:hedgeRisk(studyResult.trades);
  $('testRisk').hidden=!risk;
  if(risk) {
    set('riskValue',risk.varianceReduction==null?'—':fmt(risk.varianceReduction,1)+'%');
    $('testRisk').onclick=()=>info('Variance reduction',
      '<p>Compare the sample standard deviation of net P&amp;L per trade at identical entry and exit times.</p>'+
      '<div class="line">NQ only<b>$'+fmt(risk.aloneSD)+'</b></div>'+
      '<div class="line">With ES hedge<b>$'+fmt(risk.hedgedSD)+'</b></div>'+
      '<p>Variance reduction equals 1 − (hedged standard deviation / NQ-only standard deviation)². '+
      'A negative value means the hedge increased variability. The ratio is undefined when the NQ-only variance is zero.</p>'+
      '<p>These values describe completed trades and exclude losses between closing marks.</p>');
  }
  const days=s.days+(s.days===1?' active session. ':' active sessions. ');
  if(!s.count) return set('evidence','No completed trades. Adjust the sample or the trade rules.');
  if(opts.hedge==='none') return set('evidence','NQ alone is the benchmark. Select an ES hedge to measure its effect.');
  if(!s.interval) return set('evidence',days+'An interval needs at least five active sessions.');
  const [a,b]=s.interval;
  const bound=Math.max(1,Math.abs(a),Math.abs(b),Math.abs(s.delta))*1.08;
  const at=v=>50+50*v/bound;
  band.innerHTML='<div class="scaleTrack"><span style="left:'+at(a)+'%;width:'+(at(b)-at(a))+'%"></span>'+
    '<i style="left:'+at(s.delta)+'%"></i></div><div class="line"><span>'+fixedCash(a)+'</span>95% interval<span>'+fixedCash(b)+'</span></div>';
  const reading=a<=0&&b>=0?'The interval spans zero. The sample does not establish a consistent hedge benefit.':
    'The interval is '+(a>0?'above':'below')+' zero in this sample. Check stability on fresh sessions.';
  set('evidence',days+reading);
}

// Recompute the same trade policy for each cell. Never optimize the default selection.
function drawMatrix() {
  const {opts}=studyResult;
  const cuts=[...new Set([80,85,90,95,99,opts.threshold])].sort((a,b)=>a-b);
  const cells=cuts.flatMap(threshold=>holds.map(hold=>{
    const selected=threshold===opts.threshold && hold===opts.hold;
    const ts=selected?studyResult.trades:runBacktest(rows,{...opts,threshold,hold},priorByDate).trades;
    return {threshold,hold,selected,n:ts.length,mean:ts.length?mean(ts,t=>t.net):null};
  }));
  const scale=Math.max(1,...cells.map(c=>Math.abs(c.mean)));
  const grid=$('testGrid');
  grid.innerHTML='<span>Rank</span>'+holds.map(h=>'<span>'+h+' min</span>').join('');
  let selected;
  const explain=c=>set('gridStatus','Rank ≥ '+c.threshold+'% · '+c.hold+' min · '+c.n+' trades · '+fixedCash(c.mean)+' mean net');
  for(const c of cells){
    if(c.selected) selected=c;
    if(c.hold===holds[0]){
      const label=document.createElement('span');
      label.textContent=c.threshold+'%';
      grid.append(label);
    }
    const button=document.createElement('button');
    button.textContent=c.n?cash(Math.round(c.mean)):'—';
    button.setAttribute('aria-pressed',String(c.selected));
    button.setAttribute('aria-label','Rank at least '+c.threshold+'%, '+c.hold+' min, '+c.n+' trades, mean net '+fixedCash(c.mean));
    button.style.setProperty('--shade',c.mean>=0?'var(--up)':'var(--down)');
    button.style.setProperty('--weight',c.n?5+20*Math.sqrt(Math.abs(c.mean)/scale)+'%':'0%');
    button.onfocus=button.onpointerenter=()=>explain(c);
    button.onblur=button.onpointerleave=()=>explain(selected);
    button.onclick=()=>{
      params={...params,threshold:c.threshold};
      $('testHold').value=c.hold;
      logPage=0;
      showBacktest();
      grid.querySelector('[aria-pressed=true]').focus({preventScroll:true});
    };
    grid.append(button);
  }
  explain(selected);
}

function drawStudy(){
  if(tab!=='backtest'||!studyResult) return;
  const el=$('testPlot'), w=el.clientWidth,h=el.clientHeight;
  if(!w||!h) return;
  const {opts,points,trades}=studyResult;
  const hedged=opts.hedge!=='none', n=trades.length;
  set('testChartName',riskMode?'Drawdown':'Cumulative P&L');
  set('testLegendName',hedged?opts.hedge==='model'?'Model hedge':'Fixed 2 ES':'NQ only');
  $('benchmarkKey').hidden=!hedged;
  $('tradeCursor').hidden=$('testLegend').hidden=!n;
  el.tabIndex=n?0:-1;
  if(!n){
    el.onpointermove=el.onpointerdown=el.onclick=el.onkeydown=null;
    el.innerHTML='<p>No completed trades for these rules.<br>Try a wider date range or a lower cutoff.</p>';
    return;
  }
  const primary=riskMode?'dd':'net', benchmark=riskMode?'benchDD':'bench';
  const values=points.flatMap(pt=>[pt[primary],pt[benchmark]]);
  const {lo,hi,ticks,step}=steppedRange(values,5);
  const left=12,right=w-(w>500?89:72),bottom=h-32;
  const x=i=>left+i*(right-left)/n;
  const y=v=>12+(bottom-12)*(hi-v)/(hi-lo);
  let svg='';
  for(const tick of ticks){
    const v=Math.abs(tick)<step*1e-7?0:tick;
    svg+=svgLine(left,y(v),right,y(v),v===0?'var(--hair)':'var(--grid)')+
      textAt(right+9,y(v)+4,(v<0?'−':'')+'$'+fmt(Math.abs(v),Number.isInteger(step)?0:2),'start');
  }
  const intervals=Math.min(n,w<470?3:6);
  for(let j=0;j<=intervals;j++){
    const i=Math.round(n*j/intervals);
    svg+=textAt(x(i),h-6,i===0?'Start':fmt(i,0),j===0?'start':j===intervals?'end':'middle');
  }
  svg+=textAt(w-5,h-6,'Trades','end');
  const line=(k,color,width)=>trace(points.map((pt,i)=>[x(i),y(pt[k])]),color,width);
  if(hedged) svg+=line(benchmark,'#a5afbf',1.45);
  svg+=line(primary,'#699aff',2.15);
  el.innerHTML='<svg aria-hidden="true">'+svg+'<g id="studyCursor"></g></svg>';
  function highlight(i){
    testIndex=clamp(i,1,n);
    const pt=points[testIndex],cx=x(testIndex);
    const dot=(k,c)=>circle(cx,y(pt[k]),4.3,c,'stroke="#0b0d11" stroke-width="1.5"');
    $('studyCursor').innerHTML=svgLine(cx,6,cx,bottom,'var(--muted)',1,'stroke-dasharray="3 4"')+
      (hedged?dot(benchmark,'#a5afbf'):'')+dot(primary,'#699aff');
    set('testMark',cash(pt[primary]));
    set('benchMark',cash(pt[benchmark]));
    const t=trades[testIndex-1];
    set('tradeDetail','#'+testIndex+' · '+labelDate(t.signal.slice(0,10),true)+' · '+etTime(t.entry)+'–'+etTime(t.exit)+' ET · '+cash(t.net)+' net');
  }
  const select=e=>highlight(Math.round((e.clientX-el.getBoundingClientRect().left-left)*n/(right-left)));
  el.onpointermove=el.onpointerdown=select;
  el.onclick=e=>{select(e);viewTrade()};
  el.onkeydown=e=>{
    const targets={ArrowRight:testIndex+1,ArrowLeft:testIndex-1,Home:1,End:n};
    if(Object.hasOwn(targets,e.key)){e.preventDefault();highlight(targets[e.key])}
    if(e.key==='Enter'){e.preventDefault();viewTrade()}
  };
  highlight(testIndex);
}

function viewTrade(){
  const t=studyResult?.trades[testIndex-1];
  if(!t) return;
  const r=rows[t.index];
  const row=(name,value)=>'<div class="line">'+name+'<b>'+value+'</b></div>';
  const range=priorByDate.get(dateOf(r));
  info('Trade '+testIndex+' · '+labelDate(dateOf(r)),row('Signal',clock(r)+' ET · '+bp(r.gap))+
    (range?row('Prior NQ forecast',range.origin+' · '+pts(range.point)):'')+
    row('Entry to exit',etTime(t.entry)+' – '+etTime(t.exit)+' ET')+
    row(position(t.nqQty)+' NQ',cash(t.nq))+row(position(t.esQty)+' ES',cash(t.es))+
    row('Fees and slippage',cash(-t.cost))+row('Net',cash(t.net))+row('Same trade without ES',cash(t.unhedged))+
    '<p>Replay shows the signal close and its five-minute outcome using the model hedge.</p>'+
    '<button id="tradeReplay" class="btn">View signal in Replay</button>');
  $('tradeReplay').onclick=()=>{
    $('guide').close(); current=t.index; override=null; switchTab('replay');
  };
}

$('inspectTrade').onclick=viewTrade;
$('testInterval').onclick=()=>info('Paired interval',
  '<p>For each trade, subtract the net P&L of the same NQ position without ES. The difference includes the cost of hedging.</p>'+
  '<p>Resample whole active trading days with replacement 2,000 times. Divide each draw’s total difference by its trade count. The 2.5th and 97.5th percentiles give the interval.</p>'+
  '<p>This keeps trades from the same day together. Few days, dependence between days and repeated parameter searches can all make it unreliable.</p>');
$('testMethod').onclick=()=>info('Backtest method',
  '<p>The model fits the previous 120 valid five-minute returns, excluding the current close. The absolute gap is ranked against 663 earlier gaps. The strategy buys one NQ below the estimate or sells one above it, freezing hedge size at the signal. ZN is unhedged.</p>'+
  '<p>Reserve one position from signal to exit. A new signal is allowed at the exit close. Exclude paths with missing bars or a change of Eastern calendar date. Filters use signal times, with 10:30 ET included in the later window.</p>'+
  '<p>Trades use closing prices with fees and slippage on both legs. Drawdown measures the decline from the highest cumulative net result at completed exits, starting at zero. Intratrade losses may be larger.</p>'+
  '<p>Earlier and later periods split ranked sessions chronologically near 70%. A later period used to choose settings is no longer an independent test. The sensitivity table rounds mean net dollars and can change the trade count.</p>');

$('testFees').onclick=()=>settings(true);
$('testCut').oninput=()=>set('testCutValue',$('testCut').value+'%');
$('testRules').onchange=e=>{
  if(e.target===$('testCut')){
    params={...params,threshold:Number(e.target.value)};
    logPage=0;
  }
  if($('testStart').value>$('testEnd').value){
    const opposite=e.target===$('testStart')?'testEnd':'testStart';
    $(opposite).value=e.target.value;
  }
  showBacktest();
};
$('testReset').onclick=()=>{
  for(const el of all('select',$('testRules'))) el.selectedIndex=0;
  params={...defaults}; logPage=0;
  initStudy();
  showBacktest();
};
all('#testMode button').forEach(b=>b.onclick=()=>{
  riskMode=b.dataset.mode==='drawdown';
  press('testMode','mode',b.dataset.mode);
  drawStudy();
});
new ResizeObserver(drawStudy).observe($('testPlot'));

// Only built-in feeds are included in the HTML. Local imports live in this tab.
const sourceSelect=$('sourceSelect');
function populateSources(){
  sourceSelect.replaceChildren();
  feeds.forEach((f,i)=>{
    if(f.empty) return;
    const name=f===importedFeed?'Imported CSV':f.simulation?'Simulation':f.source+' · Historical';
    sourceSelect.add(new Option(name,String(i)));
  });
  sourceSelect.add(new Option('Import five-minute CSV…','import'));
  $('sourceBox').classList.add('switch');
  $('sourceBox').querySelector('.chev').hidden=sourceSelect.hidden=false;
}
function openImport(){
  stop();
  $('priceFile').value='';
  set('importStatus','');
  $('importDialog').showModal();
}
sourceSelect.onchange=()=>{
  if(sourceSelect.value==='import'){
    sourceSelect.value=String(feeds.indexOf(feed));
    openImport();
  }else switchFeed(Number(sourceSelect.value));
};
$('uploadAction').onclick=openImport;
let importSerial=0;
async function readPrices(selection){
  const files=Array.from(selection);
  if(!files.length) return;
  const id=++importSerial;
  try{
    if(files.length>2) throw Error('Select one price file and optionally one news calendar.');
    if(files.some(f=>f.size>8*1024*1024)) throw Error('Each CSV must be no larger than 8 MiB.');
    paint('importStatus','Fitting rolling models…');
    const contents=await Promise.all(files.map(file=>file.text()));
    if(contents.length===2 && !contents[0].split(/[\r\n]/,1)[0].includes(',')) contents.reverse();
    await new Promise(resolve=>setTimeout(resolve,40));
    if(id!==importSerial || !$('importDialog').open) return;
    const result=buildPriceFeed(...contents);
    if(importedFeed) feeds.pop();
    importedFeed=result;
    feeds.push(result);
    populateSources();
    $('importDialog').close();
    const first=!hasTape();
    switchFeed(feeds.length-1);
    if(first) switchTab('replay');
    toast('Imported '+fmt(valid.length,0)+' ranked closes');
  }catch(err){
    if(id===importSerial) paint('importStatus',err.message,'down');
  }
}
$('importDialog').addEventListener('close',()=>{importSerial++});
$('priceFile').onchange=e=>readPrices(e.target.files);
$('dropTarget').ondragover=e=>e.preventDefault();
$('dropTarget').ondrop=e=>{e.preventDefault();readPrices(e.dataTransfer.files)};

function exportStudy() {
  const {opts,trades}=studyResult;
  if(!trades.length) return;
  const records=trades.map((t,i)=>{
    const r=rows[t.index];
    return {source:sampleLabel(),...opts,...forecastColumns(dateOf(r)),trade:i+1,signal_et:t.signal,entry_et:t.entry,exit_et:t.exit,
      gap_bp:r.gap,percentile:r.rank,beta_es:r.beta_es,beta_zn:r.beta_zn,hedge_ratio:r.hedge,
      nq_contracts:t.nqQty,es_contracts:t.esQty,nq_pnl:t.nq,es_pnl:t.es,gross:t.gross,cost:t.cost,
      net:t.net,unhedged_net:t.unhedged,hedge_effect:t.net-t.unhedged,cumulative_net:t.equity,drawdown:t.drawdown};
  });
  downloadRecords(records,(feed.simulation?'simulated-':'')+'backtest.csv');
  toast(trades.length+' completed trades exported');
}
