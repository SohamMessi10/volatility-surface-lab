// Run with node --test tests/test_import.js. All test prices are synthetic.
const test = require('node:test');
const assert = require('node:assert/strict');
const {buildPriceFeed} = require('../src/volsurface/replay/import.js');

const start = Date.parse('2026-03-05T12:00Z');
const tape = Array.from({length:1000}, (_,i)=>[
  new Date(start+300000*i).toISOString(),
  6000+(17*i)%31,
  23000+(9*i)%79,
  110+(7*i)%23/64,
  5+i%7, 7+i%13
]);
const keys = ['timestamp','es','nq','zn','bid_size','ask_size'];
function csv(rows, n=4) {
  return [keys, ...rows].map(r=>r.slice(0,n).join(',')).join('\n');
}

test('requires unambiguous columns, aligned times, positive values and paired sizes',()=>{
  const line = '2026-03-01T13:30Z,6000,23000,110';
  const text = 'timestamp,es,nq,zn\n'+line;
  for (const [input, error] of [
    [text.replace(',es,',','),/Required/],
    [text.replace('zn','zn,news'),/extra/],
    [text.replace('zn','zn,es'),/duplicate/],
    [text.replace('zn','zn,ask_size'),/together/],
    [text.replace('zn','zn,bid_size,ask_size')+',10,',/ask_size/],
    [text.replace('Z',''),/offset/],
    [text.replace('03-01','02-30'),/invalid calendar/],
    [text.replace('30Z','31Z'),/boundary/],
    [text.replace('30Z','30:00.001Z'),/ISO/],
    [text.replace('Z','+28:15'),/offset/],
    [text+'\n'+line.replace('13:30Z','08:30-05:00'),/unique/],
    [text+'\n'+line.replace('13:30Z','13:25Z'),/increasing/],
    [text.replace('6000','"6000'),/malformed/],
    [text+',1',/number of columns/],
    [text.replace('6000',''),/positive/],
    [text.replace('6000','NaN'),/positive/],
    [text.replace('6000','1e999'),/positive/],
    [text.replace('6000','0x22'),/positive/],
    [text.replace('6000','0'),/positive/],
    [text.replace('6000','-6'),/positive/]
  ]) assert.throws(()=>buildPriceFeed(input),error);
});

test('the first rank needs 120 training returns, 663 earlier errors and one current return',()=>{
  assert.throws(()=>buildPriceFeed(csv(tape.slice(0,784))),/784/);
  assert.throws(()=>buildPriceFeed(csv(tape.map(([t,e,n])=>[t,e,n,110]))),/independent/);
  const feed = buildPriceFeed(csv(tape.slice(0,785)));
  assert.equal(feed.focus,78);
  const r = feed.rows[feed.focus];
  assert.equal(r.remaining,undefined);
  assert.equal(r.news,null);
  assert.equal(r.queue,null);
  assert.equal(r.depth_rmse,null);
  const prior = [...feed.prior_gaps, ...feed.rows.slice(0,feed.focus).map(d=>d.gap)];
  assert.equal(prior.length,663);
  assert.equal(r.rank,100*(prior.filter(g=>Math.abs(g)<Math.abs(r.gap)).length/663));
});

test('accepts quoted reordered columns, BOM, CRLF, gaps and daylight saving',()=>{
  const records = tape.filter((_,i)=>i!==830);
  const text = [keys,...records].map(r=>[2,0,1,3].map(i=>'"'+r[i]+'"').join(',')).join('\r\n');
  const {rows,source,simulation} = buildPriceFeed('\uFEFF'+text);
  assert.equal(source,'CSV');
  assert.equal(simulation,false);
  assert.equal(rows.find(r=>r.time.includes('T01:55-05:00')).time,'2026-03-08T01:55-05:00');
  assert.ok(rows.some(r=>r.time==='2026-03-08T03:00-04:00'));
  const i = rows.findIndex(r=>Date.parse(r.time)===start+831*300000);
  assert.equal(rows[i-1].remaining,undefined);
  assert.equal(rows[i].gap,undefined);
  assert.equal(rows[i+1].area,null);
  assert.ok(Number.isFinite(rows[i+12].area));
});

test('only forward marks change when future prices change',()=>{
  const initial = buildPriceFeed(csv(tape,6)).rows;
  const edited = tape.map(r=>r.slice());
  edited[911][2] += 300;
  const updated = buildPriceFeed(csv(edited,6)).rows;
  const i = initial.findIndex(r=>Date.parse(r.time)===start+910*300000);
  assert.deepEqual(initial.slice(0,i),updated.slice(0,i));
  for (const k of ['fair','gap','rank','hedge','queue','area','rmse','depth_rmse'])
    assert.equal(initial[i][k],updated[i][k]);
  assert.notEqual(initial[i].remaining,updated[i].remaining);
  assert.notEqual(initial[i].nq_pnl,updated[i].nq_pnl);
  assert.ok(Number.isFinite(initial[i].depth_rmse));
  assert.equal(initial[i].news,null);
  assert.equal(initial[i].ofi,null);
});

test('no imputation of absent snapshots',()=>{
  const missing = tape.map((r,i)=>i===600?[...r.slice(0,4),'','']:r);
  const {rows,focus} = buildPriceFeed(csv(missing,6));
  assert.equal(rows[focus].depth_rmse,null);
  assert.equal(rows[focus].rmse,null);
  assert.ok(Number.isFinite(rows[focus].rank));
});

test('a separate news CSV blocks the five closes around each scheduled event',()=>{
  const data=csv(tape,6);
  const {rows}=buildPriceFeed(data,'timestamp\n'+tape[900][0]);
  const i=rows.findIndex(r=>Date.parse(r.time)===start+900*300000);
  assert.deepEqual(rows.slice(i-2,i+5).map(r=>r.news),[false,true,true,true,true,true,false]);
  assert.equal(buildPriceFeed(data,'timestamp\n').rows.at(-1).news,false);
  assert.equal(buildPriceFeed(data).rows.at(-1).news,null);
  assert.throws(()=>buildPriceFeed(data,data),/second CSV/);
  assert.throws(()=>buildPriceFeed(data,'timestamp\n2025-03-05T12:00Z'),/overlap/);
  assert.throws(()=>buildPriceFeed(data,'timestamp\n'+tape[900][0]+'\n'+tape[850][0]),/Sort/);
  assert.throws(()=>buildPriceFeed(data,'timestamp\n'+tape[900][0]+',1'),/one timestamp/);
});
