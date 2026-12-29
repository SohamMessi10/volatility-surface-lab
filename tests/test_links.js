const test=require('node:test');
const assert=require('node:assert/strict');
const {priorForecasts,positionScenario,factorBreakdown,lagPairs}=require('../src/volsurface/replay/links.js');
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

test('stop ticks round up and size rounds down, including zero contracts and costs',()=>{
  assert.deepEqual(positionScenario(101,'NQ',430,10,10),{stop:10.25,perContract:215,count:2,risk:430});
  assert.equal(positionScenario(101,'MNQ',205,10,0).count,10);
  assert.equal(positionScenario(101,'NQ',214,10,10).count,0);
  for(const x of [NaN,0,-1,101]) assert.equal(positionScenario(101,'NQ',300,x,1),null);
  assert.equal(positionScenario(100,'NQ',100,5,NaN),null);
});

test('attribution exactly reproduces the observed return including the residual',()=>{
  const a={time:'2026-01-05T14:30Z',es:100,zn:100,nq:100};
  const b={time:'2026-01-05T14:35Z',es:101,zn:99,nq:101,gap:10,beta_es:1,beta_zn:.05};
  assert.deepEqual(factorBreakdown(a,b),{actual:100,es:100,zn:-5,intercept:-5,residual:10});
  assert.equal(factorBreakdown(a,a),null);
});
test('lag correlations preserve missing observations and reject constant inputs',()=>{
  const days=[1,2,3,4,null,7].map(rv=>({rv}));
  assert.equal(lagPairs(days,'rv').pairs.length,3);
  assert.equal(lagPairs(days,'rv').r,1);
  assert.equal(lagPairs(days.map(()=>({rv:3})),'rv').r,null);
});
