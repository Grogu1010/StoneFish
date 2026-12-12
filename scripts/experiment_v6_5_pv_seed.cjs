'use strict';
// On a deep PV node with no cached move, obtain a shallow ordering hint
// from actual search rather than reducing the requested PV depth.
// No increased maximum horizon or direct reuse of the seed score.
const fs=require('node:fs'),assert=require('node:assert/strict'),path=require('node:path');
const lp=path.join(__dirname,'wasm_v64_layout.cjs'),sp=path.join(__dirname,'wasm_v64_search.cjs');
function once(s,a,b){assert.equal(s.split(a).length,2,a);return s.replace(a,()=>b);}
let l=fs.readFileSync(lp,'utf8'),s=fs.readFileSync(sp,'utf8');
l=once(l,"['exactRepetition', 0], ['nullPly', -1],","['exactRepetition', 0], ['nullPly', -1], ['pvSeedActive',0], ['pvSeedAttempts',0], ['pvSeedHits',0],");
fs.writeFileSync(lp,l);
const a="    // Internal Iterative Reduction (skip during singular verification)";
s=once(s,a,`    // Seed only the principal variation; do not recursively seed while
    // the auxiliary search itself is running. Same-ply scratch and static
    // context are initialized below before the original search starts.
    d.if_(d.and(d.get('isPV'),d.and(d.ge(d.get('depth'),d.i32(10)),
      d.and(d.eqz(d.get('ttBest')),d.and(d.eqz(d.get('inCheck')),
        d.and(d.eqz(d.get('excludedMove')),d.and(d.eqz(d.gget('pvSeedActive')),
          d.and(d.lt(d.gget('nullPly'),d.i32(0)),d.and(d.lt(d.gget('halfmove'),d.i32(80)),
            d.and(d.lt(d.abs32(d.get('alpha')),d.i32(MATE_BOUND)),d.lt(d.abs32(d.get('beta')),d.i32(MATE_BOUND))))))))))),[
      d.gset('pvSeedActive',d.i32(1)),
      d.gset('pvSeedAttempts',d.add(d.gget('pvSeedAttempts'),d.i32(1))),
      d.drop(d.call('alphaBeta',d.min32(d.i32(6),d.sub(d.get('depth'),d.i32(4))),
        d.get('alpha'),d.get('beta'),d.get('ply'),d.i32(0),d.get('prevMove'),d.get('cutNode'),d.i32(0))),
      d.gset('pvSeedActive',d.i32(0)),
      d.if_(d.gget('abortSearch'),[d.ret(d.get('alpha'))]),
      emitTTProbe(),
      d.if_(andThen(d.get('ttHit'),andThen(d.ne(d.ld32(d.get('ttPtr'),4),d.i32(0)),
        d.call('isPseudoLegal',d.ld32(d.get('ttPtr'),4)))),[
        d.set('ttBest',d.ld32(d.get('ttPtr'),4)),
        d.set('ttFlag',d.i32(0)),d.set('ttDepth',d.i32(-128)),
        d.gset('pvSeedHits',d.add(d.gget('pvSeedHits'),d.i32(1)))
      ])
    ]),
`+a);
s=once(s,"    d.gset('nodeCount', d.i32(0)),","    d.gset('nodeCount', d.i32(0)),\n    d.gset('pvSeedActive',d.i32(0)),d.gset('pvSeedAttempts',d.i32(0)),d.gset('pvSeedHits',d.i32(0)),");
s=once(s,"  // 21. Utility / stats / reset exports",`  b.addFunc('getPVSeedAttempts',[],T_I32,[],()=>d.gget('pvSeedAttempts'),true);
  b.addFunc('getPVSeedHits',[],T_I32,[],()=>d.gget('pvSeedHits'),true);

  // 21. Utility / stats / reset exports`);
fs.writeFileSync(sp,s);
