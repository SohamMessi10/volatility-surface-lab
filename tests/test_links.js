const test=require('node:test');
const assert=require('node:assert/strict');
const {priorForecasts}=require('../src/volsurface/replay/links.js');
const {runBacktest}=require('../src/volsurface/replay/backtest.js');

test('a forecast must precede its exact target, without carrying the realized range',()=>{
  const study=[{date:'2025-01-03',target:'2025-01-06',har:{point:123,lo:10,hi:200},mean:{point:100},actual:45},
    {date:'2025-01-07',target:'2025-01-07',har:{point:401}},
    {date:'2025-01-08',target:null,har:{point:200}}];
  const context=priorForecasts(study,'har');
  assert.deepEqual([...context],[['2025-01-06',{origin:'2025-01-03',point:123,low:10,high:200,normal:100,regime:'wide'}]]);
  study[0].actual=500;
  assert.deepEqual(priorForecasts(study,'har'),context);
  assert.equal(priorForecasts(study,'vxn').size,0);
});

test('unmatched dates remain in all sessions and are excluded only by a filter',()=>{
  const rows=['06','07','08'].flatMap(day=>['00','05','10'].map(minute=>({
    time:'2025-01-'+day+'T11:'+minute+'-05:00',rank:minute==='00'?95:5,es:6000,nq:22000,gap:5,hedge:2
  })));
  const index=new Map([['2025-01-06',{regime:'wide',origin:'2025-01-03'}],
    ['2025-01-07',{regime:'normal',origin:'2025-01-06'}]]);
  assert.deepEqual(runBacktest(rows,{regime:'all'},index),runBacktest(rows));
  assert.equal(runBacktest(rows,{regime:'wide'},index).trades[0].index,0);
  assert.equal(runBacktest(rows,{regime:'normal'},index).trades[0].index,3);
  assert.equal(runBacktest(rows,{regime:'normal'},index).matched,1);
  index.get('2025-01-06').origin='2025-01-06';
  assert.equal(runBacktest(rows,{regime:'wide'},index).matched,0);
});
