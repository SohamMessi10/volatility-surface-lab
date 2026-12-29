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
