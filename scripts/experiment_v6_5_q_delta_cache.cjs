'use strict';
// Cache the conservative upper threshold already returned by the
// all-captures-delta-pruned branch, not the standpat as an exact value.
// Restrict to ordinary non-PV, nonlazy searches with a full evaluation.
const fs=require('node:fs'),assert=require('node:assert/strict'),path=require('node:path');
const lp=path.join(__dirname,'wasm_v64_layout.cjs'),sp=path.join(__dirname,'wasm_v64_search.cjs');
function once(s,a,b){assert.equal(s.split(a).length,2,a);return s.replace(a,()=>b);}
let l=fs.readFileSync(lp,'utf8'),s=fs.readFileSync(sp,'utf8');
l=once(l,"['exactRepetition', 0], ['nullPly', -1],","['exactRepetition', 0], ['nullPly', -1], ['qDeltaStores',0],");
fs.writeFileSync(lp,l);
const a=s.indexOf("  b.addFunc('qsearch',"),z=s.indexOf("  // 14. runProbCut",a);assert.ok(a>=0&&z>a);
let q=s.slice(a,z);
q=once(q,"      d.if_(d.eqz(d.get('filtered')), [d.ret(d.get('alpha'))])",`      d.if_(d.eqz(d.get('filtered')), [
        d.if_(d.and(d.eqz(d.get('usedLazy')),d.and(d.eqz(d.get('isPV')),
          d.and(d.le(d.get('standPat'),d.get('origAlpha')),
            d.and(d.lt(d.abs32(d.get('alpha')),d.i32(MATE_BOUND)),
              d.or(d.eqz(d.get('ttHit')),d.or(d.ne(d.ld16u(d.get('ttPtr'),14),d.gget('searchAge')),
                d.le(d.shr(d.shl(d.get('ttWord2'),d.i32(24)),d.i32(24)),d.get('qTTDepth')))))))),[
          d.call('storeTT',d.get('ttBucket'),d.get('qTTDepth'),d.get('alpha'),d.i32(0),d.get('ply'),d.i32(3),d.get('rawStandPat')),
          d.gset('qDeltaStores',d.add(d.gget('qDeltaStores'),d.i32(1)))
        ]),
        d.ret(d.get('alpha'))
      ])`);
s=s.slice(0,a)+q+s.slice(z);
s=once(s,"    d.gset('nodeCount', d.i32(0)),","    d.gset('nodeCount', d.i32(0)),\n    d.gset('qDeltaStores',d.i32(0)),");
s=once(s,"  // 21. Utility / stats / reset exports",`  b.addFunc('getQDeltaStores',[],T_I32,[],()=>d.gget('qDeltaStores'),true);

  // 21. Utility / stats / reset exports`);
fs.writeFileSync(sp,s);
