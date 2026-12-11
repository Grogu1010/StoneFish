'use strict';
// Defer the unknown-static sentinel on eval-cache hits. No intervening
// recursive search exists on the hit path; misses and PV/check nodes
// retain the sentinel before any descendant can inspect it.
const fs=require('node:fs'),path=require('node:path');
const p=path.join(__dirname,'wasm_v64_search.cjs');
const s=fs.readFileSync(p,'utf8');
const start=s.indexOf("  b.addFunc('alphaBeta',"),end=s.indexOf("  b.addFunc('searchDepth',",start);
if(start<0||end<0)throw Error('alphaBeta bounds');
let q=s.slice(start,end);
function once(a,b){if(q.split(a).length!==2)throw Error('static-store anchor: '+a);q=q.replace(a,b);}
once("    h.st32A(M.staticEvalStack, d.get('ply'), d.i32(-INF)),\n\n    d.if_(d.and(d.eqz(d.get('inCheck')), d.eqz(d.get('isPV'))), [","    d.if_(d.and(d.eqz(d.get('inCheck')), d.eqz(d.get('isPV'))), [");
once("      d.if_(d.eqz(d.get('evalHit')), [\n        d.set('isNotMopup',","      d.if_(d.eqz(d.get('evalHit')), [\n        h.st32A(M.staticEvalStack, d.get('ply'), d.i32(-INF)),\n        d.set('isNotMopup',");
once("    ]),\n\n    d.set('legalMoves', d.i32(0)),","    ], [\n      h.st32A(M.staticEvalStack, d.get('ply'), d.i32(-INF))\n    ]),\n\n    d.set('legalMoves', d.i32(0)),");
fs.writeFileSync(p,s.slice(0,start)+q+s.slice(end));
console.log('Avoid redundant sentinel store on exact static evaluation cache hits.');
