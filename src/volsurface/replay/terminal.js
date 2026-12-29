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
