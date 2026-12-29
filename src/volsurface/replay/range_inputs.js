// Daily sessions are a separate input from the intraday ES/NQ/ZN replay.
// rv is a daily percentage. vxn is the annualized percentage known by the close.
function parseRangeCSV(text) {
  const required = ['date','open','high','low','close'];
  const allowed = [...required,'rv','vxn'];
  const rows = [];
  function fields(line, n) {
    // Dates and numbers never contain embedded delimiters or escaped quotes.
    return line.split(',').map(cell=>{
      const s = cell.trim();
      if (!s.includes('"')) return s;
      if (!/^"[^"]*"$/.test(s)) throw Error('Line '+n+': malformed CSV field.');
      return s.slice(1,-1).trim();
    });
  }
  if (typeof text!=='string') throw Error('Choose a UTF-8 CSV of daily NQ sessions.');
  const lines = text.split(/\r\n?|\n/);
  const header = fields(lines[0],1).map(s=>s.toLowerCase());
  if (!required.every(k=>header.includes(k)))
    throw Error('Required daily columns are date,open,high,low,close.');
  if (new Set(header).size!==header.length || header.some(k=>!allowed.includes(k)))
    throw Error('Remove duplicate or extra columns. Only rv and vxn are optional.');
  const index = Object.fromEntries(header.map((k,i)=>[k,i]));
  for (let i=1; i<lines.length; i++) {
    if (!lines[i].trim()) continue;
    if (rows.length>=10000) throw Error('Select at most 10,000 daily sessions.');
    const prefix = 'Line '+(i+1)+': ';
    const cells = fields(lines[i],i+1);
    if (cells.length!==header.length) throw Error(prefix+'wrong number of columns.');
    const date = cells[index.date];
    const ms = Date.parse(date+'T00:00:00Z');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date.startsWith('0000') ||
        !Number.isFinite(ms) || new Date(ms).toISOString().slice(0,10)!==date)
      throw Error(prefix+'use a valid YYYY-MM-DD session date.');
    if (rows.length && date<=rows.at(-1).date)
      throw Error(prefix+'dates must be unique and increasing.');
    function number(key, optional=false) {
      const s = cells[index[key]];
      if (optional && !s) return null;
      const value = Number(s);
      if (!/^\+?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(s) ||
          !Number.isFinite(value) || value<=0)
        throw Error(prefix+key+' must be a positive finite decimal.');
      return value;
    }
    const open=number('open'), high=number('high'), low=number('low'), close=number('close');
    if (high<=low || high<Math.max(open,close) || low>Math.min(open,close))
      throw Error(prefix+'the high must exceed the low and both must bracket the open and close.');
    rows.push({date,open,high,low,close,rv:number('rv',true),vxn:number('vxn',true)});
  }
  if (rows.length<2) throw Error('Include at least two daily sessions.');
  return rows;
}

if (typeof module!=='undefined' && module.exports) module.exports = {parseRangeCSV};
