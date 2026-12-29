const test = require('node:test');
const assert = require('node:assert/strict');
const {parseRangeCSV} = require('../src/volsurface/replay/range_inputs.js');

const rows = [
  'date,open,high,low,close',
  '2024-02-29,100,103,99.5,102',
  '2024-03-01,102,106,97.5,100'
];

test('daily sessions accept reordered columns and preserve missing volatility inputs',()=>{
  assert.deepEqual(parseRangeCSV(rows.join('\n'))[0],{
    date:'2024-02-29',open:100,high:103,low:99.5,close:102,rv:null,vxn:null
  });
  const csv = '\uFEFF"Date",close,OPEN,high,low,VXN,rv\r\n'+
    '"2024-02-29",102,100,103,"99.5",20,\r\n2024-03-01,100,102,106,97.5,,.87\r\n';
  const [a,b] = parseRangeCSV(csv);
  assert.deepEqual([a.vxn,a.rv,b.vxn,b.rv],[20,null,null,0.87]);
  assert.deepEqual([a.high,a.low,b.open,b.close],[103,99.5,102,100]);
});

test('rejects malformed files, invalid OHLC, ambiguous dates and invalid volatility units',()=>{
  const csv = rows.join('\n');
  for (const [input,error] of [
    [rows.slice(0,2).join('\n'),/at least two/],
    [csv.replace('date','time'),/Required/],
    [csv.replace('close','close,open'),/duplicate/],
    [csv.replace('close','close,volume'),/extra/],
    [csv.replace('100','"100'),/malformed/],
    [csv.replace(',103',''),/columns/],
    [csv.replace('2024-02-29','2023-02-29'),/valid/],
    [csv.replace('2024-02-29','2024-2-29'),/valid/],
    [csv.replace('2024-02-29','0000-01-01'),/valid/],
    [csv.replace('2024-02-29','2024-02-29T00:00Z'),/valid/],
    [csv.replace('2024-02-29','2024-03-01'),/unique/],
    [csv.replace('2024-03-01','2024-01-31'),/increasing/],
    [csv.replace('100','0'),/positive/],
    [csv.replace('103','0x9a'),/positive/],
    [csv.replace('103','1e999'),/positive/],
    [csv.replace('103','101'),/bracket/],
    [csv.replace('99.5','101'),/bracket/],
    [csv.replace('100,103,99.5,102','100,100,100,100'),/exceed/],
    [csv.replace('close','close,rv').replace('102\n','102,-1\n'),/rv must/],
    [csv.replace('close','close,vxn').replace('102\n','102,20%\n'),/vxn must/]
  ]) assert.throws(()=>parseRangeCSV(input),error);
});

test('daily import accepts 10,000 observations and rejects the next',()=>{
  const sample = Array.from({length:10001},(_,i)=>
    new Date(Date.UTC(1980,0,i+1)).toISOString().slice(0,10)+',100,103,99.5,102');
  assert.equal(parseRangeCSV([rows[0],...sample.slice(0,-1)].join('\n')).length,10000);
  assert.throws(()=>parseRangeCSV([rows[0],...sample].join('\n')),/10,000/);
});
