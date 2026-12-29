// The same horizontal scale drives the price panel, residuals, cursor and timeline.
const svgLine=(x,y,X,Y,color,width=1,attrs='')=>
  '<line x1="'+x+'" y1="'+y+'" x2="'+X+'" y2="'+Y+'" stroke="'+color+'" stroke-width="'+width+'" '+attrs+'/>';
const circle=(x,y,r,fill,extra='')=>'<circle cx="'+x+'" cy="'+y+'" r="'+r+'" fill="'+fill+'" '+extra+'/>';
const textAt=(x,y,txt,anchor='middle',cls='')=>
  '<text x="'+x+'" y="'+y+'" text-anchor="'+anchor+'" class="'+cls+'">'+txt+'</text>';
const pathOf=points=>points.map(([x,y])=>x.toFixed(2)+','+y.toFixed(2)).join(' ');
const gradient=(id,color,opacity)=>'<defs><linearGradient id="'+id+'" x1="0" y1="0" x2="0" y2="1">'+
  '<stop stop-color="'+color+'" stop-opacity="'+opacity+'"/><stop offset="1" stop-color="'+color+'" stop-opacity=".006"/></linearGradient></defs>';
const colors=key=>key==='nq'?'var(--price)':instruments[key].color;
const continuous=(a,b)=>Date.parse(b.time)-Date.parse(a.time)===300000;
function trace(points,color,width,fillId,floor) {
  if(!points.length) return '';
  if(points.length===1) return circle(...points[0],2,color);
  const d='M'+pathOf(points);
  const area=fillId?'<path d="'+d+' L'+points.at(-1)[0]+','+floor+' H'+points[0][0]+' Z" fill="url(#'+fillId+')"/>':'';
  return area+'<path d="'+d+'" stroke="'+color+'" fill="none" stroke-width="'+width+
    '" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke"/>';
}
function series(bars,x,y,value,color,width,fillId,floor) {
  let svg='', segment=[];
  for (const [idx,r] of bars.entries()) {
    if(idx && !continuous(bars[idx-1],r)){
      svg+=trace(segment,color,width,fillId,floor);
      segment=[];
    }
    segment.push([x(r),y(value(r))]);
  }
  return svg+trace(segment,color,width,fillId,floor);
}
function makeQuotes() {
  $('quotes').innerHTML=Object.entries(instruments).map(([key,info])=>
    '<button class="quote" data-key="'+key+'" aria-label="Show '+key.toUpperCase()+' '+info.title+'">'+
    '<span>'+key.toUpperCase()+'</span><span id="'+key+'"></span></button>').join('');
  all('.quote').forEach(button=>button.onclick=()=>{
    compare=false; symbol=button.dataset.key;
    draw();
  });
}
function showQuotes(r) {
  for (const node of all('.quote')){
    const key=node.dataset.key;
    const delta=r[key]-rows[current-1][key];
    node.setAttribute('aria-pressed',!compare && symbol===key);
    node.title=instruments[key].title+' · '+signed(delta,instruments[key].digits)+' points in 5 min';
    set(key,price(r,key));
  }
  const nq=symbol==='nq' && !compare;
  $('lineKey').innerHTML=compare?Object.keys(instruments).map(k=>
    '<i class="sample" style="background:'+colors(k)+'"></i>'+k.toUpperCase()).join('')+' (bp)':
    '<i class="sample" style="background:'+colors(symbol)+'"></i>'+symbol.toUpperCase()+' close';
  $('estToggle').hidden=!nq;
  $('estToggle').setAttribute('aria-pressed',estimates);
  $('compare').setAttribute('aria-pressed',compare);
  $('compare').setAttribute('aria-label',compare?'Exit comparison':'Compare all three futures');
  $('compare').title=compare?'Return to price chart':'Compare moves from the first visible close in basis points';
  set('fair',price({nq:r.fair},'nq'));
  press('zoom','zoom',zoom);
  set('gap',bp(r.gap));
  $('held').hidden=!isOutcome(r);
  if(isOutcome(r)) set('heldLabel',bp(r.remaining));
}
// Match the rank window exactly, excluding the selected and all subsequent gaps.
function drawDistribution(r) {
  const gaps=gapHistory.slice(r.historyEnd-feed.history,r.historyEnd);
  const magnitude=Math.abs(r.gap);
  const count=gaps.filter(v=>Math.abs(v)<magnitude).length;
  const summary=count+' of '+feed.history+' prior gaps were smaller in magnitude.';
  set('rank',fmt(r.rank,1)+'%');
  set('frequency',summary);
  $('meter').title='Change the '+params.threshold+'% cutoff';
  const node=$('histogram');
  node.setAttribute('aria-label','Prior signed gaps in basis points. '+summary);
  const n=44, bins=Array(n).fill(0), tails=Array(n).fill(0);
  const extent=Math.max(magnitude,...gaps.map(Math.abs),.01);
  const inc=10**Math.floor(Math.log10(extent/2));
  const limit=2*inc*Math.ceil(extent/(2*inc));
  const x=v=>10+320*(v/limit+1)/2;
  for(const gap of gaps) {
    const i=clamp(Math.floor(n*(gap/limit+1)/2),0,n-1);
    bins[i]++;
    if(Math.abs(gap)>=magnitude) tails[i]++;
  }
  const peak=Math.max(...bins), marker=x(r.gap);
  let svg='';
  for(const [i,freq] of bins.entries()){
    const dx=320/n;
    const bar=(qty,color)=>{
      const h=60*qty/peak;
      return '<rect x="'+(10+dx*i+.6)+'" width="'+(dx-1.2)+'" y="'+(79-h)+'" height="'+h+'" fill="'+color+'"/>';
    };
    svg+='<g>'+bar(freq,'var(--bar)')+bar(tails[i],'var(--tail)')+'</g>';
  }
  const start=clamp(marker,43,297);
  const dp=clamp(-Math.floor(Math.log10(inc)),0,4);
  svg+=svgLine(10,80,330,80,'var(--hair)')+svgLine(marker,18,marker,80,'var(--accent)',1.5)+
    circle(marker,80,3,'var(--accent)')+textAt(start,12,bp(r.gap),'middle','currentGap')+
    textAt(10,97,signed(-limit,dp),'start')+textAt(170,97,'0')+textAt(330,97,signed(limit,dp),'end');
  node.innerHTML='<svg viewBox="0 0 340 102" aria-hidden="true">'+svg+'</svg>';
  // Hit testing uses the actual scalable chart bounds, even after a resize.
  const bars=all('g',node);
  node.onpointerdown=node.onpointermove=e=>{
    const rect=node.firstChild.getBoundingClientRect();
    const i=clamp(Math.floor(((e.clientX-rect.left)*340/rect.width-10)*n/320),0,n-1);
    const lo=2*limit*i/n-limit, hi=lo+2*limit/n;
    set('frequency',signed(lo)+' to '+bp(hi)+' · '+bins[i]+' of '+feed.history+' closes');
    for (const [j,b] of bars.entries()) b.classList.toggle('highlight',j===i);
  };
  node.onpointerleave=()=>{
    set('frequency',summary);
    all('rect.highlight',node).forEach(b=>b.classList.remove('highlight'));
  };
}
let visible=[], scale, drag=null;
function viewport(reset) {
  const bars=session().bars;
  const n=zoom?Math.min(zoom,bars.length):bars.length;
  // Keep the visible bars fixed during selection and scrubbing.
  if(!reset && visible.length===n && visible.includes(selected()) && dateOf(visible[0])===dateOf(selected())) return visible;
  const start=clamp(bars.indexOf(selected())-Math.floor(n*.69),0,bars.length-n);
  return bars.slice(start,start+n);
}
function steppedRange(values,divisions) {
  let lo=Math.min(...values),hi=Math.max(...values);
  if(hi===lo) { const d=Math.max(.01,Math.abs(hi)*.0002); lo-=d; hi+=d; }
  const raw=(hi-lo)/divisions;
  const power=10**Math.floor(Math.log10(raw));
  const step=[1,1.5,2,2.5,3,4,5,6,8,10].map(m=>m*power).find(s=>s>=raw)??raw;
  const pad=(hi-lo)*.095;
  const ticks=[];
  for(let v=Math.ceil((lo-pad)/step)*step;v<=hi+pad;v+=step) ticks.push(v);
  return {lo:lo-pad,hi:hi+pad,ticks,step};
}
function tag(cx,cy,label,w,color='#ebf0f8') {
  return '<rect x="'+(cx-w/2)+'" y="'+(cy-10.5)+'" width="'+w+'" height="21" rx="4" fill="'+color+'"/>'+
    textAt(cx,cy+4,label,'middle','tag');
}
function draw(reset=false) {
  if(tab!=='replay' || !$('priceChart').clientWidth) return;
  hideHover();
  visible=viewport(reset);
  const r=selected();
  showQuotes(r);
  const w=$('priceChart').clientWidth, h=$('priceChart').clientHeight, gh=$('gapChart').clientHeight;
  const small=w<520, left=small?5:10, right=w-(small?71:92), top=12, bottom=h-13;
  const dx=(right-left)/visible.length, x=d=>left+dx*(d.i-visible[0].i+.5);
  const sx=x(r), esTick=symbol==='nq' && !compare && estimates;
  const seriesKeys=compare?['zn','es','nq']:[symbol];
  const val=(d,k)=>compare?1e4*(d[k]/visible[0][k]-1):d[k];
  const values=visible.flatMap(d=>seriesKeys.map(k=>val(d,k)));
  if(esTick) for(const d of visible) if(d.fair!=null) values.push(d.fair);
  const {lo,hi,ticks,step}=steppedRange(values,Math.max(3,Math.floor(h/43)));
  const y=v=>top+(hi-v)*(bottom-top)/(hi-lo);
  const exposed=isOutcome(r) && r.i<visible.at(-1).i;
  const gapMax=Math.max(.1, ...visible.map(d=>Math.abs(d.gap??0)), exposed?Math.abs(r.remaining):0);
  const limit=gapMax>2?Math.ceil(gapMax):Math.ceil(gapMax*10)/10;
  const mid=(gh-24)/2;
  const gy=v=>mid-(mid-9)*v/limit;
  scale={x,dx,left,right,w,h,y,gy,val};
  const line=svgLine;
  const grid='var(--grid)',dash='stroke-dasharray="3 4"';
  let main=gradient('priceFill',compare?'var(--blue)':instruments[symbol].color,.13);
  let bars='';
  const key=compare?'nq':symbol;
  const sy=y(val(r,key));
  const digits=clamp(1-Math.floor(Math.log10(step)),0,5);
  for(const v of ticks) {
    main+=line(left,y(v),right,y(v),grid);
    if(Math.abs(sy-y(v))>19) main+=textAt(right+10,y(v)+4,fmt(v,Number.isInteger(step)?0:digits),'start');
  }
  if(compare && lo<0 && hi>0) main+=line(left,y(0),right,y(0),'var(--hair)');
  for(const v of [-limit,0,limit]) {
    bars+=line(left,gy(v),right,gy(v),v===0?'var(--hair)':grid,1,v===0?'':dash)+
      textAt(right+10,gy(v)+4,v===0?'0':signed(v,limit%1?1:0),'start');
  }
  // Tick labels stay on real bar times. Always leave space for the selected label.
  const tx=clamp(sx,28,right-25);
  const tickWidth=(right-left)/(small?66:90);
  const stride=[1,2,3,6,12,24,36,48,72,96,144,288].find(n=>n>=visible.length/tickWidth)??288;
  for(const d of visible) {
    const min=Number(clock(d).slice(0,2))*60+Number(clock(d).slice(3));
    const cx=x(d);
    if(min%(5*stride) || cx<18 || cx>right-12) continue;
    main+=line(cx,top,cx,bottom,grid,.85,dash);
    bars+=line(cx,6,cx,gh-24,grid,.85,dash);
    if(Math.abs(cx-tx)>(small?46:52)) bars+=textAt(cx,gh-7,clock(d));
  }
  for(const key of seriesKeys) {
    main+=series(visible,x,y,d=>val(d,key),colors(key),small?1.4:1.7,
      !compare||key==='nq'?'priceFill':null,bottom);
  }
  if(esTick){
    const half=clamp(dx*.28,1.4,6);
    for(const d of visible) {
      if(d.fair==null) continue;
      const cx=x(d),cy=y(d.fair);
      main+=line(cx-half,cy,cx+half,cy,'var(--blue)',d===r?3.8:2.4,'stroke-linecap="round"');
    }
  }
  const bw=clamp(dx*.62,1,15);
  for(const d of visible) {
    if(d.rank==null){
      const shade='<rect x="'+(x(d)-dx/2)+'" y="0" width="'+dx+'" height="100%" fill="var(--panel)" opacity=".5"/>';
      main+=shade; bars+=shade;
    }
    if(d.gap==null) continue;
    const h=Math.abs(mid-gy(d.gap));
    bars+='<rect x="'+(x(d)-bw/2)+'" y="'+Math.min(mid,gy(d.gap))+'" width="'+bw+'" height="'+Math.max(.5,h)+
      '" rx="'+Math.min(.7,bw/3)+'" fill="'+(d===r?'var(--fg)':d.gap>0?'var(--positive)':'var(--negative)')+'" opacity="'+(d===r?1:d.rank==null?.25:.95)+'"/>';
  }
  main+=line(sx,1,sx,h,'var(--axis)',1,dash)+line(sx,sy,right,sy,'var(--price)',1,'stroke-dasharray="3 4" opacity=".65"');
  if(esTick) main+=line(sx,sy,sx,y(r.fair),'var(--blue)',2);
  for(const k of seriesKeys){
    const cy=y(val(r,k));
    main+=circle(sx,cy,4.3,colors(k),'stroke="var(--panel)" stroke-width="1.7"');
  }
  main+=tag((right+w)/2+2,sy,compare?bp(val(r,key),1):price(r,key),w-right-5);
  bars+=line(sx,0,sx,gh-21,'var(--axis)',1,dash)+tag(tx,gh-11,clock(r),small?43:50);
  if(exposed) {
    const nx=x(rows[current+1]), ny=gy(r.remaining);
    bars+=line(sx,gy(r.gap),nx,ny,'var(--gold)',1.9)+
      '<rect x="'+(nx-4)+'" y="'+(ny-4)+'" width="8" height="8" fill="var(--panel)" stroke="var(--gold)" stroke-width="2" transform="rotate(45 '+nx+' '+ny+')"/>';
  }
  bars+=circle(sx,gy(r.gap),4,'var(--fg)','stroke="var(--panel)" stroke-width="1.5"');
  for(const [id,svg,label] of [['priceChart',main,compare?'Relative changes':key.toUpperCase()+' closes'],['gapChart',bars,'NQ residuals']]){
    $(id).innerHTML='<svg role="img" aria-label="'+label+' at '+clock(r)+' Eastern">'+svg+
      '<g class="cursor" style="display:none">'+line(0,0,0,$(id).clientHeight,'var(--muted)',1,dash)+'</g></svg>';
  }
}
function hideHover(){
  $('cross').hidden=true;
  all('.cursor').forEach(el=>el.style.display='none');
}
function barAt(event) {
  const {left,dx}=scale;
  const at=(event.clientX-$('priceChart').getBoundingClientRect().left-left)/dx;
  return visible[clamp(Math.floor(at),0,visible.length-1)];
}
function hover(r) {
  const x=scale.x(r);
  all('.cursor').forEach(el=>{
    el.style.display='';
    el.setAttribute('transform','translate('+x+' 0)');
  });
  const tip=$('cross');
  const fields=compare?['nq','es','zn','gap']:['nq','fair','gap','es','zn'];
  tip.innerHTML='<strong>'+clock(r)+' ET'+(r.rank==null?' · Context':'')+'</strong>'+
    fields.map(k=>'<div>'+(k==='fair'?'Estimate':k==='gap'?'NQ gap':k.toUpperCase())+
      '<b class="'+(k==='gap'?tone(r.gap):k==='fair'?'blue':'')+'">'+
      (r[k]==null?'—':k==='gap'?bp(r.gap):compare?bp(scale.val(r,k)):k==='fair'?fmt(r[k]):price(r,k))+'</b></div>').join('');
  tip.hidden=false;
  tip.style.left=(x>scale.w*.54?Math.max(6,x-tip.offsetWidth-10):Math.min(x+28,scale.w-tip.offsetWidth+5))+'px';
  tip.style.top='8px';
}
function bindPlots() {
  function selectBar(event) {
    const r=barAt(event);
    if(r.rank!=null) seek(r);
    else toast('Earlier bars provide context while the model warms up');
  }
  for (const plot of all('.plot')) {
    plot.onpointerdown=event=>{
      if(event.button!==0 || !event.isPrimary) return;
      hideHover();
      plot.setPointerCapture(event.pointerId);
      // Wait for a tap or a horizontal drag so scrolling the page keeps the selection.
      drag={id:event.pointerId,x:event.clientX,tap:event.pointerType==='touch'};
      if(!drag.tap) selectBar(event);
    };
    plot.onpointermove=event=>{
      const r=barAt(event);
      if(drag?.id===event.pointerId){
        if(drag.tap && Math.abs(event.clientX-drag.x)<8) return;
        drag.tap=false;
        if(r.rank!=null && r.i!==current) seek(r);
      } else if(event.pointerType!=='touch') hover(r);
    };
    plot.onpointerup=event=>{
      if(drag?.tap && drag.id===event.pointerId) selectBar(event);
    };
    plot.onlostpointercapture=()=>{drag=null;hideHover()};
    plot.onpointerleave=hideHover;
  }
}
