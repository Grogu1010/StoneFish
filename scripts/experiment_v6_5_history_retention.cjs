'use strict';
// Preserve more learned move-ordering information between consecutive
// real searches. Only decay at the existing root preparation boundary;
// change no search deadline, depth target, evaluation or legal move rules.
const fs=require('node:fs'),path=require('node:path');
const p=path.resolve(__dirname,'wasm_v64_search.cjs');
let s=fs.readFileSync(p,'utf8');
function patch(from,to,n=1){if(s.split(from).length!==n+1)throw Error('Anchor mismatch '+from);s=s.replaceAll(from,to);}
patch("h.st32A(M.historyTable, d.get('i'), d.div(h.ld32A(M.historyTable, d.get('i')), d.i32(4)))",
      "h.st32A(M.historyTable, d.get('i'), d.div(h.ld32A(M.historyTable, d.get('i')), d.i32(2)))");
patch("d.i64_and(d.i64_shru(d.get('historyWord'), d.i64(2n)), d.i64(0x3fff3fff3fff3fffn)),\n        d.i64_or(d.get('historySigns'), d.i64_shru(d.get('historySigns'), d.i64(1n)))",
      "d.i64_and(d.i64_shru(d.get('historyWord'), d.i64(1n)), d.i64(0x7fff7fff7fff7fffn)),\n        d.get('historySigns')",2);
fs.writeFileSync(p,s);
console.log('Half-life history retention applied.');
