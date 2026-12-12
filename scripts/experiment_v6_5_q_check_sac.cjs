'use strict';
// Test small checking sacrifices at the existing first two qsearch
// layers when the position is near alpha. Promote only a tightly
// bounded negative SEE score into the normal legal capture loop.
const fs=require('node:fs'),assert=require('node:assert/strict'),path=require('node:path');
const lp=path.join(__dirname,'wasm_v64_layout.cjs'),sp=path.join(__dirname,'wasm_v64_search.cjs');
function once(s,a,b){assert.equal(s.split(a).length,2,a);return s.replace(a,()=>b);}
let l=fs.readFileSync(lp,'utf8'),s=fs.readFileSync(sp,'utf8');
l=once(l,"['exactRepetition', 0], ['nullPly', -1],","['exactRepetition', 0], ['nullPly', -1], ['qCheckSacKeeps',0],");
fs.writeFileSync(lp,l);
const a=s.indexOf("  b.addFunc('qsearch',"),z=s.indexOf("  // 14. runProbCut",a);assert.ok(a>=0&&z>a);
let q=s.slice(a,z);
const anchor="      d.call('scoreMoves', d.get('ply'), d.get('filtered'), d.get('ttBestQ'), d.i32(0), d.i32(1))";
q=once(q,anchor,anchor+`, 
      d.if_(d.and(d.eqz(d.get('inCheck')),d.and(d.ge(d.get('qDepth'),d.i32(6)),
        d.and(d.gt(d.gget('incPhase'),d.i32(6)),d.and(d.eqz(d.get('usedLazy')),
          d.and(d.lt(d.abs32(d.get('alpha')),d.i32(MATE_BOUND)),
            d.ge(d.get('standPat'),d.sub(d.get('alpha'),d.i32(160)))))))),[
        d.for_('i',d.i32(0),d.lt(d.get('i'),d.get('filtered')),d.add(d.get('i'),d.i32(1)),
          d.set('mPtr',d.add(d.get('base'),d.shl(d.get('i'),d.i32(2)))),
          d.set('sc',d.ld32(d.get('mPtr'),0x10000)),
          d.if_(andThen(d.and(d.lt(d.get('sc'),d.i32(-1000000)),d.ge(d.get('sc'),d.i32(-1000180))),
            d.call('quietGivesCheckBeforeMake',d.ld32(d.get('mPtr'),0))),[
            d.st32(d.get('mPtr'),d.add(d.get('sc'),d.i32(1001000)),0x10000),
            d.gset('qCheckSacKeeps',d.add(d.gget('qCheckSacKeeps'),d.i32(1)))
          ])
        )
      ])`);
s=s.slice(0,a)+q+s.slice(z);
s=once(s,"    d.gset('nodeCount', d.i32(0)),","    d.gset('nodeCount', d.i32(0)),\n    d.gset('qCheckSacKeeps',d.i32(0)),");
s=once(s,"  // 21. Utility / stats / reset exports",`  b.addFunc('getQCheckSacKeeps',[],T_I32,[],()=>d.gget('qCheckSacKeeps'),true);

  // 21. Utility / stats / reset exports`);
fs.writeFileSync(sp,s);
