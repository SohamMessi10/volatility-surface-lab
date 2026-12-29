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
