function showChecks(r) {
  const list=checks(r), n=list.filter(Boolean).length;
  const missing=list.includes(null);
  const direction=r.gap<0?'below':'above';
  const move=r.gap===0?'at':Math.abs(r.gap).toFixed(2)+' bp '+direction;
  $('lede').innerHTML='At '+clock(r)+' ET, NQ closed <strong>'+move+'</strong> the estimate from S&amp;P 500 and 10-year Treasury futures.';
  $('status').innerHTML=missing?'Incomplete':n+' of 3 passed';
  drawDistribution(r);
  ['rankCheck','queueCheck','errorCheck'].forEach((id,i)=>{
    const v=list[i];
    $(id).className=v==null?'':v?'up':'down';
    $(id).innerHTML=icon(v==null?'minus':v?'check':'close');
    $(id).setAttribute('aria-label',v==null?'Unavailable':v?'Passed':'Failed');
  });
  set('cut','≥ '+params.threshold+'%');
  set('queue',r.queue==null?'—':signed(r.queue));
  const diff=queueChange(r);
  set('error',diff==null?'—':signed(diff,1)+'%');
  set('lead',r.area==null?'Unavailable':r.area===0?'Flat':r.area>0?'ES first':'NQ first');
  paint('news',r.news==null?'No calendar':r.news?'Blocked':'Clear',r.news?'warn':'');
  set('hedge',fmt(r.hedge)+' ES');
  $('jump').disabled=!valid.some(d=>d!==r && checkRank(d));
}
function showPin() {
  const pin=saved.has(selected().time);
  $('pin').setAttribute('aria-pressed',pin);
  $('pin').setAttribute('aria-label',pin?'Unsave close':'Save close');
  $('pin').title=(pin?'Unsave this close':'Save this close to the signal log')+' (B)';
  $('pin').querySelector('span').textContent=pin?'Saved':'Save close';
}
const position=n=>n>0?'Long '+n:n<0?'Short '+(-n):'Flat';
function showOutcome() {
  const r=selected(), has=isOutcome(r);
  showPin();
  $('legs').hidden=$('breakdown').hidden=!has;
  $('emptyOutcome').hidden=has;
  if(!has) {
    set('interval',clock(r)+' ET');
    set('emptyOutcome',r.gap===0?'No gap at this close.':'No adjacent close five minutes later. Select an earlier bar.');
    return;
  }
  const end=rows[current+1], s=-Math.sign(r.gap);
  const contracts=override??r.contracts;
  const m=mark(r,contracts);
  set('interval',clock(r)+' – '+clock(end)+' ET');
  for(const [key,qty] of [['nq',s],['es',-s*contracts]]){
    set(key+'Side',position(qty)+' '+key.toUpperCase());
  }
  $('minus').disabled=contracts===0;
  $('plus').disabled=Math.abs(contracts)>=Math.max(20,Math.abs(r.contracts));
  $('auto').hidden=override==null;
  set('manualNote',override==null?'':'Manual hedge · this close only');
  for(const [id,v] of Object.entries({nqPnl:r.nq_pnl,esPnl:m.es,gross:m.gross,net:m.net})) paint(id,cash(v),tone(v));
  set('fees',cash(-m.fees));
  const flag=passed(r)?'All checks passed.':r.news?'The news window blocks this setup.':
    !complete(r)?'Missing data prevents a full evaluation.':'The full screen did not pass.';
  const comment=r.gap*r.remaining<0 && !narrowed(r)?
    'The spread crossed zero and finished farther away on the other side.':
    'The gap '+(narrowed(r)?'narrowed':'did not narrow')+' with the original exposures held fixed.';
  $('math').innerHTML='<b>NQ</b> &nbsp; '+signed(end.nq-r.nq)+' points × $20 × '+signed(s,0)+' = '+cash(r.nq_pnl)+
    '<br><b>ES</b> &nbsp; '+signed(end.es-r.es)+' points × $50 × '+signed(-s*contracts,0)+' = '+cash(m.es)+
    '<br><b>Costs</b> &nbsp; '+(2*(1+Math.abs(contracts)))+' contract sides at $'+fmt(params.fee)+' each plus '+
    params.slip+' ticks per fill = $'+fmt(m.fees)+
    '<br><b>'+flag+'</b> '+comment+' ZN affects the estimate and remains unhedged. Closing prices are hypothetical fills.';
}
function adjustHedge(amount) {
  stop();
  const r=selected();
  if(!isOutcome(r)) return;
  const side=Math.sign(r.hedge)||1;
  const qty=Math.max(0,Math.abs(override??r.contracts)+amount);
  override=side*qty===r.contracts?null:side*qty;
  showOutcome();
}

function timeline(reset) {
  const r=selected(), day=session().ranked, n=day.length;
  const idx=day.indexOf(r);
  const location=i=>100*i/Math.max(1,n-1)+'%';
  set('sessionName',labelDate(dateOf(r)));
  set('clock',clock(r)+' ET');
  $('date').value=dateOf(r);
  $('prev').disabled=r===valid[0];
  $('next').disabled=r===valid.at(-1);
  $('scrub').disabled=$('play').disabled=n<2;
  $('scrub').max=n-1;
  $('scrub').value=idx;
  $('scrub').setAttribute('aria-valuetext',clock(r)+' Eastern');
  $('played').style.width=location(idx);
  if(reset) $('ticks').innerHTML=day.map((d,i)=>checkRank(d)?'<span style="left:'+location(i)+'"></span>':'').join('');
}
function render(reset=true) {
  if(tab==='range') return showRange();
  if(tab==='backtest') return showBacktest();
  if(tab==='analysis'){showFactors();return showAnalysis()}
  if(tab==='log') return showLog();
  timeline(reset);
  draw(reset);
  showChecks(selected());
  showLinks();
  showOutcome();
}
function seek(r,autoplay=false,reset=false) {
  if(!r || r.rank==null) return;
  if(!autoplay) stop();
  reset=reset||dateOf(r)!==dateOf(selected());
  if(r.i!==current) override=null;
  current=r.i;
  render(reset);
}
function move(n) {
  seek(valid[valid.indexOf(selected())+n]);
}
function jump() {
  const matches=valid.filter(checkRank);
  const r=matches.find(d=>d.i>current)??matches[0];
  if(!r || r===selected()) return toast('No other closes meet this cutoff');
  const wrapped=r.i<current;
  seek(r,false,true);
  if(wrapped) toast('Back to the first large gap');
}
function stop() {
  if(timer==null) return;
  clearInterval(timer); timer=null;
  $('play').innerHTML=icon('play');
  $('play').setAttribute('aria-label','Play replay');
}
function play() {
  if(timer!=null) return stop();
  const bars=session().ranked;
  if(bars.length<2) return;
  if(selected()===bars.at(-1)) seek(bars[0]);
  $('play').innerHTML=icon('pause');
  $('play').setAttribute('aria-label','Pause replay');
  timer=setInterval(()=>{
    const next=bars[bars.indexOf(selected())+1];
    if(next) seek(next,true);
    if(!next || next===bars.at(-1)) stop();
  },1100/Number($('speed').value));
}
let lastStudyTab='replay';
function switchTab(nextTab) {
  stop();
  if(nextTab!=='range') lastStudyTab=nextTab;
  const changed=(tab==='range')!==(nextTab==='range');
  tab=nextTab;
  if(changed && document.documentElement.classList.contains('inWorkspace')){
    window.parent.postMessage('vollens:view:'+(tab==='range'?'range':'stat-arb'),'*');
  }
  document.body.classList.toggle('dailyView',tab==='range');
  if(tab!=='range'){
    set('sourceNote',feed.simulation?'Simulated data':feed.source+' · Personal research');
    set('cadence','5 min');
  }
  $('settings').hidden=tab==='range';
  $('rangeLoad').hidden=tab!=='range'||!daily.length;
  $('shortcuts').hidden=tab==='range';
  all('#tabs button').forEach(btn=>{
    const active=btn.dataset.tab===tab;
    if(active) btn.setAttribute('aria-current','page');
    else btn.removeAttribute('aria-current');
    $(btn.dataset.tab).hidden=!active;
  });
  set('pageTitle',{replay:'Statistical arbitrage',range:'NQ range forecast',analysis:'Analytics',backtest:'Backtest',log:'Signal log'}[tab]);
  $('intro').hidden=document.querySelector('.inspector').hidden=tab!=='replay';
  document.querySelector('.workspace').classList.toggle('reporting',tab!=='replay');
  $('export').disabled=false;
  $('export').title=tab==='range'?'Export forecasts through this close':tab==='backtest'?'Export these trades and settings':'Export all ranked closes as CSV';
  window.scrollTo(0,0);
  render();
}

// Parameters are staged in a dialog. Analytics and the log share one applied cutoff.
function draft() {
  return {fee:clamp(Number($('fee').value)||0,0,1000),slip:Number($('slip').value),threshold:Number($('threshold').value)};
}
function preview() {
  const r=selected(), settings=draft();
  set('rankValue',settings.threshold+'%');
  if(tab==='backtest'){
    const ts=runBacktest(rows,studyOptions(settings),priorByDate).trades;
    const net=ts.length?mean(ts,t=>t.net):null;
    $('preview').innerHTML='<div class="line">Completed trades<b>'+ts.length+'</b></div>'+
      '<div class="line">Mean net per trade<b class="'+tone(net)+'">'+fixedCash(net)+'</b></div>';
    return;
  }
  const large=outcomes.filter(d=>d.rank>=settings.threshold);
  const average=large.length?mean(large,d=>mark(d,d.contracts,settings).net):null;
  const demoNet=isOutcome(r)?mark(r,override??r.contracts,settings).net:null;
  $('preview').innerHTML='<div class="line">Large gaps with outcomes <b>'+large.length+' of '+outcomes.length+'</b></div>'+
    '<div class="line">Mean net on large gaps <b class="'+tone(average)+'">'+(average==null?'—':cash(average))+'</b></div>'+
    (tab==='replay'?'<div class="line">This close · '+clock(r)+' ET <b class="'+tone(demoNet)+'">'+(demoNet==null?'—':cash(demoNet))+'</b></div>':'');
}
function fillSettings(values) {
  $('threshold').value=values.threshold;
  $('slip').value=values.slip;
  $('fee').value=values.fee.toFixed(2);
  preview();
}
function settings(costs=false) {
  stop();
  fillSettings(params);
  $('parameters').showModal();
  $(costs?'fee':'threshold').focus();
}
$('paramForm').oninput=preview;
$('paramForm').onsubmit=e=>{
  e.preventDefault();
  params=draft(); logPage=0;
  $('parameters').close();
  render();
  toast('Updated cutoff and trading costs');
};
$('defaults').onclick=()=>fillSettings(defaults);
$('settings').onclick=()=>settings();
$('editCosts').onclick=()=>settings(true);
$('meter').onclick=()=>settings();

function info(title,html) {
  stop();
  set('guideTitle',title);
  $('guideText').innerHTML=html;
  $('guide').showModal();
  $('guide').scrollTop=0;
}
function detail(kind) {
  const r=selected();
  const rankCount=Math.round(r.rank*feed.history/100);
  const queueInfo=r.queue==null?'No NQ queue snapshot was supplied.':
    r.queue===0?'The queues have the same size.':(r.queue<0?'More contracts rest at the ask. ':'More contracts rest at the bid. ')+
    (checks(r)[1]?'The sign matches the gap.':'The sign opposes the gap.');
  const items={
    rank:['Gap percentile',rankCount+' of '+feed.history+' gaps were smaller',
      'The histogram shows signed NQ gaps at the previous '+feed.history+' closes. Rank compares absolute gaps. This one '+(checkRank(r)?'meets':'falls below')+' the '+params.threshold+
      '% cutoff. Rank measures rarity. The probability of convergence is a separate question.'],
    queue:['Queue imbalance',queueInfo,
      'Subtract ask size from bid size and divide by their sum. A matching sign describes pressure at the current close. That pressure could persist. '+
      (r.ofi==null?'Order-flow imbalance needs a full sequence of best-quote events.':'Order-flow imbalance for this bar is '+signed(r.ofi,0)+' contracts, summed across best-quote events.')],
    depth:['Depth error change',r.depth_rmse==null?'Queue history unavailable':fmt(r.rmse)+' bp without depth, '+fmt(r.depth_rmse)+' bp with depth',
      'The check compares root mean squared errors from two rolling NQ models over the same '+feed.history+
      ' prior closes. It passes if adding the closing queue reduced error. The models explain the same bar, so a better fit alone cannot establish reversion.'],
    path:['Lead–lag',r.area==null?'An uninterrupted hour is required':'Signed area '+signed(r.area)+' bp²',
      'The signed area of the ES and NQ log-price path over the past hour captures the order of moves. Positive values are consistent with ES moving first for co-moving prices. This cannot identify causality or the order within a bar.'],
    news:['News window',r.news==null?'No release calendar':r.news?'Inside a release window':'Outside release windows',
      'The full screen excludes closes from five minutes before through 15 minutes after a scheduled release. Without a calendar, the news check stays unknown.'],
    hedge:['Hedge ratio',fmt(r.hedge)+' ES per NQ',
      'Multiply the ES return coefficient ('+fmt(r.beta_es,3)+') by the ratio of NQ and ES contract values. For NQ use $20 per point and for ES $50. Round the result to the nearest whole ES. ZN is a model input only. Use the − and + buttons to try other hedge sizes for this close.'],
    held:['Original gap',bp(r.gap)+' at entry, '+(isOutcome(r)?bp(r.remaining)+' five minutes later':'no adjacent outcome'),
      'The gold diamond marks the original gap after five minutes with entry exposures held fixed. The next colored bar uses a fresh estimate. A spread can cross zero and finish farther away on the other side.']
  };
  const [title,metric,description]=items[kind];
  info(title,'<p class="reading">'+metric+'</p><p>'+description+'</p>'+
    (kind==='rank'?'<button class="btn" id="adjustRank">Adjust cutoff</button>':''));
  if(kind==='rank') $('adjustRank').onclick=()=>{$('guide').close();settings()};
}
function notes() {
  const r=selected();
  const provenance=feed.simulation?'Prices, queue sizes and news are simulated. Seed 136 and two price moves were selected to match the illustrated trade.':
    (feed.source==='Yahoo Finance'?'Yahoo Finance front-month ES=F, NQ=F and ZN=F, 09:30–16:00 ET. Check for contract rolls and stale quotes. Personal use only.':'Prices came from a local CSV. Check data alignment and contract rolls.');
  const section=(name,body)=>'<details><summary>'+name+icon('down')+'</summary><p>'+body+'</p></details>';
  info('Model notes','<p><b>'+fmt(r.nq)+' NQ</b> at '+clock(r)+' ET. The estimate was <b>'+fmt(r.fair)+'</b>, a gap of <b>'+bp(r.gap)+'</b>.</p>'+
    '<p>'+provenance+' The replay is for research. It never sends orders.</p>'+
    section('How to read the chart','Choose a contract or use Compare to see all three moves in basis points from the first visible close. Blue ticks mark estimates for NQ. The lower bars always show the new NQ gaps. The gold diamond follows the selected gap for one more bar. Dimmed closes provide context before ranking is available.')+
    section('How the model fits','The model fits five-minute NQ returns to an intercept, ES and ZN returns using the previous '+feed.fit+
      ' valid returns. It applies those coefficients to the current ES and ZN moves. The blue tick estimates this close using the previous NQ close as its base. The ES coefficient here is '+signed(r.beta_es,3)+' and ZN is '+signed(r.beta_zn,3)+'.')+
    section('Checks and selection','The gap must meet the rank cutoff, match the sign of the queue, and have lower prior estimation error with depth. The full screen also needs a clear news window. Click any check to examine it. The blue timeline marks show large gaps regardless of other checks.')+
    section('Costs and outcomes','The rule buys one NQ below the estimate and sells one above it. The ES leg offsets rounded ES exposure. ZN stays unhedged. Each side incurs the chosen fee and slippage. The scenario uses closing marks. Actual fills, latency and passive impact are unknown. A manual hedge changes only the selected outcome. Analytics uses the model hedge. Backtest uses its selected hedge.')+
    section('Replay and exports','Replay moves through ranked closes on the selected date. Estimates use past data. You can see later results because the session is prerecorded. Backtest exports its completed trades. Other views export all ranked closes and next-bar outcomes. Keep next-bar fields out of training data.'));
}
function shortcuts() {
  if(tab==='range') return $('rMethod').click();
  const items=[['Play or pause','Space'],['Step through ranked closes','←  →'],['Next large gap','G'],['Save or unsave close','B'],
    ['Expand or restore chart','F'],['Show keyboard shortcuts','?'],['Close dialog or chart','Esc']];
  info('Replay shortcuts',items.map(([action,key])=>'<div class="line">'+action+'<kbd>'+key+'</kbd></div>').join('')+
    '<p>Drag along a chart or the timeline to scrub. Select ES or ZN to inspect the price that contributed to the NQ estimate.</p>');
}
all('dialog').forEach(dialog=>{
  dialog.querySelector('[data-close]').onclick=()=>dialog.close();
  dialog.addEventListener('click',event=>{
    const rect=dialog.getBoundingClientRect();
    if(event.target===dialog && (event.clientX<rect.left || event.clientX>rect.right || event.clientY<rect.top || event.clientY>rect.bottom)) dialog.close();
  });
});
all('[data-detail]').forEach(button=>button.onclick=()=>detail(button.dataset.detail));
$('held').onclick=()=>detail('held');
$('notesLink').onclick=()=>tab==='range'?$('rMethod').click():notes();
$('shortcuts').onclick=shortcuts;
$('export').onclick=()=>tab==='range'?exportRange():tab==='backtest'?exportStudy():exportCsv();

function focusChart() {
  const expanded=document.body.classList.toggle('focus');
  $('expand').innerHTML=icon(expanded?'shrink':'expand');
  const label=expanded?'Restore chart':'Expand chart';
  $('expand').setAttribute('aria-label',label);
  $('expand').title=label+' (F)';
  all('header, .heading, .inspector, .payoff, footer').forEach(el=>el.inert=expanded);
  $('expand').focus({preventScroll:true});
  draw();
}
function theme(light) {
  document.documentElement.classList.toggle('light',light);
  $('theme').innerHTML=icon(light?'moon':'sun');
  $('theme').setAttribute('aria-label',light?'Switch to dark theme':'Switch to light theme');

}
$('theme').onclick=()=>{
  const light=!document.documentElement.classList.contains('light');
  theme(light);
  saveLocal('light',light);
};
$('expand').onclick=focusChart;
$('compare').onclick=()=>{compare=!compare; draw()};
$('estToggle').onclick=()=>{estimates=!estimates; draw()};
$('minus').onclick=()=>adjustHedge(-1);
$('plus').onclick=()=>adjustHedge(1);
$('auto').onclick=()=>{override=null; showOutcome()};
$('pin').onclick=()=>toggleSaved(selected());
$('jump').onclick=jump;
$('prev').onclick=()=>move(-1);
$('next').onclick=()=>move(1);
$('play').onclick=play;
$('speed').onchange=()=>{
  set('speedLabel',$('speed').selectedOptions[0].textContent);
  if(timer!=null){stop();play()}
};
$('date').onchange=()=>{
  const session=sessions.get($('date').value).ranked;
  const same=session.find(d=>clock(d)===clock(selected()));
  seek(same||session[0],false,true);
};
$('reset').onclick=()=>{
  symbol='nq';compare=false;estimates=true;zoom=defaultZoom();override=null;
  seek(rows[feed.focus],false,true);
  toast('Initial close restored');
};
$('scrub').oninput=()=>seek(session().ranked[Number($('scrub').value)]);
$('scrub').onpointerdown=stop;
$('scrub').onpointermove=event=>{
  const rect=$('scrub').getBoundingClientRect();
  const t=clamp((event.clientX-rect.left-7)/Math.max(1,rect.width-14),0,1);
  const day=session().ranked;
  set('timeTip',clock(day[Math.round(t*(day.length-1))]));
  $('timeTip').style.left=t*100+'%';
  $('timeTip').hidden=false;
};
$('scrub').onpointerleave=()=>$('timeTip').hidden=true;
all('#tabs button').forEach(button=>button.onclick=()=>switchTab(button.dataset.tab));
all('#zoom button').forEach(button=>button.onclick=()=>{zoom=Number(button.dataset.zoom);draw(true)});
document.addEventListener('keydown',e=>{
  if(e.altKey||e.ctrlKey||e.metaKey||document.querySelector('dialog[open]')) return;
  if(e.key==='Escape' && document.body.classList.contains('focus')) return focusChart();
  if(['SELECT','INPUT'].includes(e.target.tagName)) return;
  if(e.key==='?') return shortcuts();
  if(tab!=='replay') return;
  const key=e.key.toLowerCase();
  if(key==='arrowleft' || key==='arrowright'){
    e.preventDefault(); move(key==='arrowleft'?-1:1);
  } else if(!e.repeat){
    if(key===' ' && e.target.tagName!=='BUTTON'){e.preventDefault();play()}
    if(key==='g') jump();
    if(key==='b') toggleSaved(selected());
    if(key==='f') focusChart();
  }
});
document.addEventListener('visibilitychange',()=>{if(document.hidden) stop()});
populateSources();
if(window.parent!==window && window.name==="vollens-stat-arb"){
  document.documentElement.classList.add("inWorkspace");
  window.addEventListener("message",event=>{
    if(event.source!==window.parent) return;
    if(event.data==='vollens:pause') stop();
    const toRange=event.data==='vollens:open:range';
    if(!toRange && event.data!=='vollens:open:stat-arb') return;
    if(toRange===(tab==='range')) return;
    if(!toRange && !hasTape()){
      window.parent.postMessage('vollens:view:range','*');
      if(!document.querySelector('dialog[open]')) openImport();
      return;
    }
    if(document.body.classList.contains('focus')) focusChart();
    for(const dialog of all('dialog[open]')) dialog.close();
    switchTab(toRange?'range':lastStudyTab);
  });
}
theme(readLocal('light',!matchMedia('(prefers-color-scheme: dark)').matches));
makeQuotes();
bindPlots();
switchFeed(feeds.indexOf(report));
if(location.hash==='#forecast'||document.body.dataset.initial==='range') switchTab('range');
const observer=new ResizeObserver(()=>draw());
observer.observe($('priceChart'));
observer.observe($('gapChart'));
