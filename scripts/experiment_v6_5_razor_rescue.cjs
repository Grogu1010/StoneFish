'use strict';
// A one-ply razor is only useful as a confirmed fail-low. If a
// quiescence scout exceeds alpha, its stand-pat is not a legal move
// and must not replace ordinary depth-one search. Keep both original
// triggers and all other selective rules unchanged.
const fs=require('node:fs'),assert=require('node:assert/strict'),path=require('node:path');
const lp=path.join(__dirname,'wasm_v64_layout.cjs'),sp=path.join(__dirname,'wasm_v64_search.cjs');
function once(s,a,b){assert.equal(s.split(a).length,2,a);return s.replace(a,()=>b);}
let l=fs.readFileSync(lp,'utf8'),s=fs.readFileSync(sp,'utf8');
l=once(l,"['exactRepetition', 0], ['nullPly', -1],","['exactRepetition', 0], ['nullPly', -1], ['razorOneProbes',0], ['razorOneRescues',0],");
fs.writeFileSync(lp,l);
const a="d.ret(d.call('qsearch', d.get('alpha'), d.add(d.get('alpha'), d.i32(1)), d.get('ply'), d.i32(6)))";
assert.equal(s.split(a).length,3);
s=s.replaceAll(a,()=>`d.gset('razorOneProbes',d.add(d.gget('razorOneProbes'),d.i32(1))),
              d.set('score',d.call('qsearch',d.get('alpha'),d.add(d.get('alpha'),d.i32(1)),d.get('ply'),d.i32(6))),
              d.if_(d.gget('abortSearch'),[d.ret(d.get('alpha'))]),
              d.if_(d.le(d.get('score'),d.get('alpha')),[d.ret(d.get('score'))]),
              d.gset('razorOneRescues',d.add(d.gget('razorOneRescues'),d.i32(1)))`);
s=once(s,"    d.gset('nodeCount', d.i32(0)),","    d.gset('nodeCount', d.i32(0)),\n    d.gset('razorOneProbes',d.i32(0)),d.gset('razorOneRescues',d.i32(0)),");
s=once(s,"  // 21. Utility / stats / reset exports",`  b.addFunc('getRazorOneProbes',[],T_I32,[],()=>d.gget('razorOneProbes'),true);
  b.addFunc('getRazorOneRescues',[],T_I32,[],()=>d.gget('razorOneRescues'),true);

  // 21. Utility / stats / reset exports`);
fs.writeFileSync(sp,s);
