'use strict';
// Rival upper-bound verification corresponds to a child expected to fail
// high. Use the same native cut-node policy as ordinary PVS scouts.
// Selective search semantics can change; not exact throughput optimization.
const fs=require('node:fs'),path=require('node:path');
const p=path.join(__dirname,'wasm_v64_search.cjs'),mp=path.join(__dirname,'..','models','v6_5.js');
let s=fs.readFileSync(p,'utf8'),js=fs.readFileSync(mp,'utf8');
const start=s.indexOf("  b.addFunc('evalCandidate'"),end=s.indexOf('  // 21. Utility',start);
if(start<0||end<0)throw Error('candidate export missing');
const original=s.slice(start,end);
const call="d.i32(1), d.i32(1), d.get('m'), d.i32(0), d.i32(0)";
if(original.split(call).length!==2)throw Error('review call anchor');
const rival=original.replace("b.addFunc('evalCandidate'","b.addFunc('evalRivalBound'").replace(call,"d.i32(1), d.i32(1), d.get('m'), d.i32(1), d.i32(0)");
s=s.slice(0,end)+rival+s.slice(end);
const anchor="const upper = W.evalCandidate(i, depth - 1, -threshold - 1, -threshold, proofLimit);";
if(js.split(anchor).length!==2)throw Error('rival wrapper anchor');
js=js.replace(anchor,anchor.replace('W.evalCandidate','W.evalRivalBound'));
fs.writeFileSync(p,s);fs.writeFileSync(mp,js);
