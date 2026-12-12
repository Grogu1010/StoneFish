'use strict';
// Diagnostic only: sample actual non-PV qsearch lazy/full static pairs.
// Match the old search exactly. Full eval cache disabled for extra samples;
// only an already verified pawn-cache hit is sampled.
const fs=require('node:fs'),assert=require('node:assert/strict'),path=require('node:path');
const lp=path.join(__dirname,'wasm_v64_layout.cjs'),sp=path.join(__dirname,'wasm_v64_search.cjs');
function once(s,a,b){assert.equal(s.split(a).length,2,a);return s.replace(a,()=>b);}
let l=fs.readFileSync(lp,'utf8'),s=fs.readFileSync(sp,'utf8');
l=once(l,'  // Hash tables\n','  lazyResidualRows: 0x4B0000, // 4096 rows x 16 i32, diagnostic only\n\n  // Hash tables\n');
l=once(l,"['exactRepetition', 0], ['nullPly', -1],","['exactRepetition', 0], ['nullPly', -1], ['lazyResidualSeen',0], ['lazyResidualCount',0],");
fs.writeFileSync(lp,l);
const a=s.indexOf("  b.addFunc('qsearch',"),z=s.indexOf("  // 14. runProbCut",a);assert.ok(a>=0&&z>a);
let q=s.slice(a,z);
q=once(q,"['legalCount', T_I32], ['bestQScore', T_I32], ['bestQMove', T_I32], ['score', T_I32]","['legalCount', T_I32], ['bestQScore', T_I32], ['bestQMove', T_I32], ['score', T_I32], ['auditPawnIdx',T_I32], ['auditCache',T_I32], ['auditFull',T_I32], ['auditBase',T_I32]");
const features=["d.gget('incPhase')","d.gget('side')","d.gget('incWPhase')","d.gget('incBPhase')","d.gget('incWRawMat')","d.gget('incBRawMat')","d.gget('wk')","d.gget('bk')","h.getPCnt(d.i32(1))","h.getPCnt(d.i32(8))","h.getPCnt(d.i32(5))","h.getPCnt(d.i32(12))","d.get('lazy')","d.get('alpha')","d.get('beta')","d.get('auditFull')"];
const anchor="            d.if_(d.ge(process.env.STONEFISH_NEURAL_Q_INTERVAL==='1'?d.get('lazyLower'):d.sub(d.get('lazy'), d.get('lazyMargin')), d.get('beta')), [";
q=once(q,anchor,`            d.set('auditPawnIdx',h.pawnTTIdx()),
            d.if_(andThen(d.eqz(d.get('isPV')),andThen(h.ld8uA(M.pawnTTValid,d.get('auditPawnIdx')),
              d.i64_eq(h.ld64A(M.pawnTTKey,d.get('auditPawnIdx')),d.gget('pawnHash')))),[
              d.gset('lazyResidualSeen',d.add(d.gget('lazyResidualSeen'),d.i32(1))),
              d.if_(d.and(d.eqz(d.and(d.gget('lazyResidualSeen'),d.i32(31))),d.lt(d.gget('lazyResidualCount'),d.i32(4096))),[
                d.set('auditCache',d.gget('evalCacheEnabled')),
                d.gset('evalCacheEnabled',d.i32(0)),
                d.set('auditFull',d.add(d.call('evaluateMiss',d.i32(0)),d.get('corr'))),
                d.gset('evalCacheEnabled',d.get('auditCache')),
                d.set('auditBase',d.shl(d.gget('lazyResidualCount'),d.i32(4))),
                ${features.map((f,i)=>"h.st32A(M.lazyResidualRows,d.add(d.get('auditBase'),d.i32("+i+")),"+f+")").join(",\n                ")},
                d.gset('lazyResidualCount',d.add(d.gget('lazyResidualCount'),d.i32(1)))
              ])
            ]),
`+anchor);
s=s.slice(0,a)+q+s.slice(z);
s=once(s,"    d.gset('nodeCount', d.i32(0)),","    d.gset('nodeCount', d.i32(0)),\n    d.gset('lazyResidualSeen',d.i32(0)),d.gset('lazyResidualCount',d.i32(0)),");
s=once(s,"  // 21. Utility / stats / reset exports",`  b.addFunc('getLazyResidualCount',[],T_I32,[],()=>d.gget('lazyResidualCount'),true);
  b.addFunc('getLazyResidualSeen',[],T_I32,[],()=>d.gget('lazyResidualSeen'),true);

  // 21. Utility / stats / reset exports`);
fs.writeFileSync(sp,s);
