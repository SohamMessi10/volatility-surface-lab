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
