// The sample views always use the model's rounded hedge and applied cost assumptions.
let logFilter='large', logPage=0, activeBin=null, binFilter=null;
const pageSize=11;
const clockMinutes=r=>Number(r.time.slice(11,13))*60 + Number(r.time.slice(14,16));
const bin=r=>15*Math.floor(clockMinutes(r)/15);
const minuteLabel=t=>String(Math.floor(t/60)%24).padStart(2,'0')+':'+String(t%60).padStart(2,'0');
const binLabel=t=>minuteLabel(t)+'–'+minuteLabel(t+15);
function showAnalysis() {
  const covered=allCovered();
  const large=outcomes.filter(checkRank);
  set('study',(feed.simulation?'Simulation':feed.source)+' · '+labelDate(feed.first)+' – '+labelDate(feed.last)+
    ' · '+fmt(outcomes.length,0)+' eligible closes');
  const groups=[['All closes',outcomes],['Rank ≥ '+params.threshold+'%',large],['All checks',large.filter(passed)]];
  $('summary').innerHTML=groups.map(([name,group],i)=>{
    const n=group.length;
    if(i===2 && !covered) return '<tr><td>All checks</td><td colspan="4" class="muted">Insufficient data</td></tr>';
    const rate=pct(group.filter(narrowed).length,n);
    const cell=k=>{
      if(!n) return '<td>—</td>';
      const m=mean(group,r=>mark(r)[k]);
      return '<td class="'+tone(m)+'">'+cash(m)+'</td>';
    };
    return '<tr><td><b>'+name+'</b></td><td>'+n+'</td><td><div class="share"><i><i style="width:'+
      (n?rate:'0')+'"></i></i><span>'+rate+'</span></div></td>'+cell('gross')+cell('net')+'</tr>';
  }).join('');
  const limitations=feed.simulation?'The example was selected to reproduce a particular trade. Simulated results cannot establish profitability.':
    covered?'The last row also excludes news windows and incomplete signals.':
    'The complete screen needs queue history and a scheduled release calendar. Missing data stays unknown.';
  set('coverage',limitations+' Net values use $'+fmt(params.fee)+' per side and '+params.slip+' ticks per fill.');
  $('rhythm').hidden=!outcomes.length;
  if(!outcomes.length) return;

  const groupsByTime=new Map();
  for(const r of outcomes){
    const t=bin(r);
    if(!groupsByTime.has(t)) groupsByTime.set(t,[]);
    groupsByTime.get(t).push(r);
  }
  const bins=[...groupsByTime].sort((a,b)=>a[0]-b[0]).map(([t,group])=>{
    const large=group.filter(checkRank);
    return {t,n:group.length,large,rate:100*large.length/group.length};
  });
  const max=Math.max(10,Math.ceil(Math.max(...bins.map(b=>b.rate))/10)*10);
  set('bucketTitle','Rank ≥ '+params.threshold+'% · ET · Scale 0–'+max+'%');
  const el=$('intraday');
  el.replaceChildren();
  function choose(b) {
    activeBin=b.t;
    for(const button of el.children) button.setAttribute('aria-pressed',Number(button.value)===b.t);
    const i=bins.indexOf(b);
    $('binBack').disabled=i===0;
    $('binNext').disabled=i===bins.length-1;
    $('binBack').onclick=()=>choose(bins[i-1]);
    $('binNext').onclick=()=>choose(bins[i+1]);
    const current=el.children[i];
    if(current.offsetLeft<el.scrollLeft || current.offsetLeft+current.offsetWidth>el.scrollLeft+el.clientWidth){
      el.scrollLeft=current.offsetLeft-(el.clientWidth-current.offsetWidth)/2;
    }
    const n=b.large.length, narrow=b.large.filter(narrowed).length;
    $('bucketInfo').innerHTML='<b>'+binLabel(b.t)+' ET</b> &nbsp; '+n+' of '+b.n+' closes met the cutoff ('+fmt(b.rate,1)+'%). '+
      (n?narrow+' of those '+n+' gaps narrowed. Mean net <b>'+cash(mean(b.large,r=>mark(r).net))+'</b>.':'');
    $('bucketLog').disabled=n===0;
  }
  bins.forEach((b,i)=>{
    const button=document.createElement('button');
    button.value=b.t;
    button.title=minuteLabel(b.t)+' ET · '+fmt(b.rate,1)+'% ('+b.large.length+' of '+b.n+')';
    button.setAttribute('aria-label',button.title);
    if(!i || (i>=5 && b.t%120===0)) button.className='major';
    button.innerHTML='<em>'+fmt(b.rate,0)+'%</em><i style="height:'+160*b.rate/max+'px"></i><span>'+
      (b.t%60===0 || i===0?minuteLabel(b.t):'')+'</span>';
    button.onclick=()=>choose(b);
    el.append(button);
  });
  choose(bins.find(b=>b.t===activeBin)||bins.reduce((a,b)=>b.large.length>a.large.length?b:a));
}
function showLog(){
  press('scope','filter',logFilter);
  $('clearBin').hidden=binFilter==null;
  if(binFilter!=null) $('clearBin').innerHTML=binLabel(binFilter)+' ET'+icon('close');
  const filters={all:()=>true,large:checkRank,pass:passed,saved:r=>saved.has(r.time)};
  const day=$('filterDate').value;
  let entries=valid.filter(r=>(!day||dateOf(r)===day) && filters[logFilter](r) &&
    (binFilter==null || bin(r)===binFilter && isOutcome(r)));
  const sort=$('sort').value;
  const keys={time:r=>r.i,rank:r=>r.rank,gap:r=>Math.abs(r.gap),
    best:r=>isOutcome(r)?mark(r).net:-Infinity,worst:r=>isOutcome(r)?-mark(r).net:-Infinity};
  const key=keys[sort];
  entries.sort((a,b)=>key(b)-key(a)||b.i-a.i);
  logPage=clamp(logPage,0,Math.max(0,Math.ceil(entries.length/pageSize)-1));
  const start=logPage*pageSize;
  const info={all:'All ranked closes',large:'Absolute gap rank ≥ '+params.threshold+'%',pass:'Three checks passed and news window clear',saved:'Closes saved on this device'};
  const unmarked=entries.filter(r=>!isOutcome(r)).length;
  const note=unmarked?' Analytics excludes '+unmarked+' without a five-minute outcome.':'';
  set('logInfo',info[logFilter]+' · Select a row to replay that close.'+note);
  $('pagePrev').disabled=logPage===0;
  $('pageNext').disabled=start+pageSize>=entries.length;
  set('count',entries.length?(start+1)+'–'+Math.min(start+pageSize,entries.length)+' of '+entries.length+' closes':'0 closes');
  const empty=logFilter==='saved'?'Use the bookmark on any close to save it here.':
    logFilter==='pass' && !valid.some(complete)?'The full screen requires depth history and a news calendar.':'No closes match these filters.';
  $('records').innerHTML=entries.slice(start,start+pageSize).map(r=>{
    const pin=saved.has(r.time), check=checks(r), net=isOutcome(r)?mark(r).net:null;
    const date=labelDate(dateOf(r),true)+' · '+clock(r);
    const status=r.news?'News block':check.includes(null)?'Incomplete':check.filter(Boolean).length+' / 3';
    return '<tr data-index="'+r.i+'"><td><button class="icon '+(pin?'saved':'')+'" aria-label="'+(pin?'Unsave':'Save')+' '+date+
      '" aria-pressed="'+pin+'" data-save>'+icon('bookmark')+'</button></td>'+
      '<td><button aria-label="Replay '+date+'">'+date+'</button></td>'+
      '<td class="'+tone(r.gap)+'">'+bp(r.gap,1)+'</td><td>'+fmt(r.rank,1)+'%</td>'+
      '<td class="wide '+(passed(r)?'up':'muted')+'">'+status+'</td><td class="wide">'+(isOutcome(r)?bp(r.remaining,1):'—')+'</td>'+
      '<td class="'+tone(net)+'">'+(net==null?'—':cash(net))+'</td><td>'+icon('right')+'</td></tr>';
  }).join('')||'<tr><td colspan="8" class="empty">'+empty+'</td></tr>';
}
function viewEntries(bin) {
  binFilter=bin;
  logFilter='large'; logPage=0;
  $('filterDate').value='';
  $('sort').value='time';
  switchTab('log');
}
$('openLog').onclick=()=>viewEntries(null);
$('bucketLog').onclick=()=>viewEntries(activeBin);
$('records').onclick=event=>{
  const tr=event.target.closest('[data-index]');
  if(!tr) return;
  const r=rows[Number(tr.dataset.index)];
  if(event.target.closest('[data-save]')) return toggleSaved(r);
  current=r.i; override=null;
  switchTab('replay');
};
all('#scope button').forEach(button=>button.onclick=()=>{
  logFilter=button.dataset.filter;
  logPage=0; binFilter=null; showLog();
});
$('filterDate').onchange=$('sort').onchange=()=>{logPage=0; showLog()};
$('clearBin').onclick=()=>{binFilter=null; logPage=0; showLog()};
$('pagePrev').onclick=()=>{logPage--; showLog()};
$('pageNext').onclick=()=>{logPage++; showLog()};
