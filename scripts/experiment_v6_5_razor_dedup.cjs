'use strict';
// The lazy and full static branches may both request a depth-one
// razor scout at the same node. After the first scout failed high,
// continue actual search rather than immediately repeat the scout.
// A fresh full-static evaluation can still influence all other pruning.
const fs=require('node:fs'),assert=require('node:assert/strict'),path=require('node:path');
const lp=path.join(__dirname,'wasm_v64_layout.cjs'),sp=path.join(__dirname,'wasm_v64_search.cjs');
function once(s,a,b){assert.equal(s.split(a).length,2,a);return s.replace(a,()=>b);}
let l=fs.readFileSync(lp,'utf8'),s=fs.readFileSync(sp,'utf8');
l=once(l,"['razorOneProbes',0], ['razorOneRescues',0],","['razorOneProbes',0], ['razorOneRescues',0], ['razorDedupSkips',0],");
fs.writeFileSync(lp,l);
s=once(s,"['R', T_I32], ['score', T_I32], ['rfpBase', T_I32],","['R', T_I32], ['score', T_I32], ['razorAlreadyRescued',T_I32], ['rfpBase', T_I32],");
const z=s.indexOf("      // Razoring");assert.ok(z>=0);
const count="d.gset('razorOneRescues',d.add(d.gget('razorOneRescues'),d.i32(1)))";
assert.equal(s.slice(0,z).split(count).length,2);
s=s.slice(0,z).replace(count,count+",d.set('razorAlreadyRescued',d.i32(1))")+s.slice(z);
const a=s.indexOf("      // Razoring"),b=s.indexOf("        // NMP with Endgame",a);assert.ok(b>a);
let q=s.slice(a,b);
const first="d.if_(d.and(d.eq(d.get('depth'), d.i32(1)),";
q=once(q,first,"d.if_(d.and(d.eq(d.get('depth'), d.i32(1)),");
const start=q.indexOf(count);assert.ok(start>=0);
// The complete existing scout body stays unchanged inside the else.
const probe="d.gset('razorOneProbes',d.add(d.gget('razorOneProbes'),d.i32(1))),";
q=once(q,probe,"d.if_(d.get('razorAlreadyRescued'),[d.gset('razorDedupSkips',d.add(d.gget('razorDedupSkips'),d.i32(1)))],[\n              "+probe);
q=once(q,count,count+"\n            ])");
s=s.slice(0,a)+q+s.slice(b);
s=once(s,"d.gset('razorOneProbes',d.i32(0)),d.gset('razorOneRescues',d.i32(0)),","d.gset('razorOneProbes',d.i32(0)),d.gset('razorOneRescues',d.i32(0)),d.gset('razorDedupSkips',d.i32(0)),");
s=once(s,"  // 21. Utility / stats / reset exports","  b.addFunc('getRazorDedupSkips',[],T_I32,[],()=>d.gget('razorDedupSkips'),true);\n\n  // 21. Utility / stats / reset exports");
fs.writeFileSync(sp,s);
