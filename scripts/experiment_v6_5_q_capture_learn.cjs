'use strict';
// Quiescence supplies most visited nodes, but capture ordering history
// is learned only from main search today. Learn small, bounded updates
// from verified non-PV tactical cutoffs at the existing qsearch horizon.
const fs=require('node:fs'),assert=require('node:assert/strict'),path=require('node:path');
const lp=path.join(__dirname,'wasm_v64_layout.cjs'),sp=path.join(__dirname,'wasm_v64_search.cjs');
function once(s,a,b){assert.equal(s.split(a).length,2,a);return s.replace(a,()=>b);}
let l=fs.readFileSync(lp,'utf8'),s=fs.readFileSync(sp,'utf8');
l=once(l,"['exactRepetition', 0], ['nullPly', -1],","['exactRepetition', 0], ['nullPly', -1], ['qCaptureUpdates',0],");
fs.writeFileSync(lp,l);
const a=s.indexOf("  b.addFunc('qsearch',"),z=s.indexOf("  // 14. runProbCut",a);assert.ok(a>=0&&z>a);
let q=s.slice(a,z);
q=once(q,"['legalCount', T_I32], ['bestQScore', T_I32], ['bestQMove', T_I32], ['score', T_I32]","['legalCount', T_I32], ['bestQScore', T_I32], ['bestQMove', T_I32], ['score', T_I32], ['learnCaps',T_I32], ['qLearnBase',T_I32], ['qLearnCount',T_I32]");
q=once(q,"    d.set('legalCount', d.i32(0)),",`    d.set('learnCaps',d.and(d.eqz(d.get('isPV')),d.and(d.eqz(d.get('inCheck')),
      d.and(d.eqz(d.get('usedLazy')),d.ge(d.get('qDepth'),d.i32(3)))))),
    d.set('qLearnBase',d.shl(d.get('ply'),d.i32(7))),
    d.set('qLearnCount',d.i32(0)),
    d.set('legalCount', d.i32(0)),`);
q=once(q,"          d.if_(d.ge(d.get('score'), d.get('beta')), [",`          d.if_(d.ge(d.get('score'), d.get('beta')), [
            d.if_(d.and(d.get('learnCaps'),d.and(d.lt(d.abs32(d.get('score')),d.i32(MATE_BOUND)),
              d.ne(d.and(d.shru(d.get('m'),d.i32(15)),d.i32(7)),d.i32(0)))),[
              d.call('updateCapCutoffStats',d.get('m'),d.min32(d.get('qDepth'),d.i32(3)),d.get('qLearnBase'),d.get('qLearnCount')),
              d.gset('qCaptureUpdates',d.add(d.gget('qCaptureUpdates'),d.i32(1)))
            ]),`);
q=once(q,"          d.if_(d.gt(d.get('score'), d.get('bestQScore')), [",`          d.if_(d.and(d.get('learnCaps'),d.and(d.lt(d.get('qLearnCount'),d.i32(64)),
            d.ne(d.and(d.shru(d.get('m'),d.i32(15)),d.i32(7)),d.i32(0)))),[
            h.st32A(M.quietTriedBuf,d.add(d.get('qLearnBase'),d.get('qLearnCount')),d.get('m')),
            d.set('qLearnCount',d.add(d.get('qLearnCount'),d.i32(1)))
          ]),
          d.if_(d.gt(d.get('score'), d.get('bestQScore')), [`);
s=s.slice(0,a)+q+s.slice(z);
s=once(s,"    d.gset('nodeCount', d.i32(0)),","    d.gset('nodeCount', d.i32(0)),\n    d.gset('qCaptureUpdates',d.i32(0)),");
s=once(s,"  // 21. Utility / stats / reset exports",`  b.addFunc('getQCaptureUpdates',[],T_I32,[],()=>d.gget('qCaptureUpdates'),true);

  // 21. Utility / stats / reset exports`);
fs.writeFileSync(sp,s);
