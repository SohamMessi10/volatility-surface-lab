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

if(typeof module!=='undefined' && module.exports)
  module.exports={priorForecasts};
