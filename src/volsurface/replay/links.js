// Deliberately omit target outcomes from the map available to intraday decisions.
function priorForecasts(study,key) {
  const map=new Map();
  for(const row of study) {
    const f=row[key];
    if(!f || !row.target || !(row.date<row.target)) continue;
    const normal=row.mean?.point??null;
    map.set(row.target,{origin:row.date,point:f.point,low:f.lo,high:f.hi,normal,
      regime:normal==null?null:f.point>normal?'wide':'normal'});
  }
  return map;
}

function positionScenario(points,contract,budget,percent,friction) {
  if(!['NQ','MNQ'].includes(contract) || ![points,budget,percent,friction].every(Number.isFinite) ||
     points<=0 || budget<=0 || percent<=0 || percent>100 || friction<0) return null;
  const stop=Math.ceil(points*percent/25)/4;
  const perContract=stop*(contract==='NQ'?20:2)+friction;
  const count=Math.floor(budget/perContract);
  if(!Number.isSafeInteger(count) || !Number.isFinite(perContract)) return null;
  return {stop,perContract,count,risk:count*perContract};
}

function factorBreakdown(prev,r) {
  if(!prev || Date.parse(r.time)-Date.parse(prev.time)!==300000 ||
    ![r.beta_es,r.beta_zn,r.gap].every(Number.isFinite)) return null;
  const move=k=>10000*(r[k]-prev[k])/prev[k];
  const es=move('es')*r.beta_es, zn=move('zn')*r.beta_zn, actual=move('nq');
  // The stored residual already includes the fitted intercept.
  return {actual,es,zn,intercept:actual-r.gap-es-zn,residual:r.gap};
}

if(typeof module!=='undefined' && module.exports)
  module.exports={priorForecasts,positionScenario,factorBreakdown};
