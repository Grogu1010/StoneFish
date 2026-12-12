'use strict';
// Establish useful full-depth rival upper bounds during an ordinary root
// iteration, not by adding another tree depth or accepting stale gaps.
const fs=require('node:fs'),assert=require('node:assert/strict'),path=require('node:path');
function once(s,a,b){assert.equal(s.split(a).length,2,a);return s.replace(a,()=>b);}
function native(){
 const lp=path.join(__dirname,'wasm_v64_layout.cjs'),sp=path.join(__dirname,'wasm_v64_search.cjs');
 let l=fs.readFileSync(lp,'utf8'),s=fs.readFileSync(sp,'utf8');
 l=once(l,"['exactRepetition', 0], ['nullPly', -1],","['exactRepetition', 0], ['nullPly', -1], ['rootScoutMargin', 0], ['rootScoutProbes', 0], ['rootScoutHits', 0],");
 fs.writeFileSync(lp,l);
 const a=s.indexOf("  b.addFunc('searchDepth',"),z=s.indexOf("  // 20. evalCandidate",a);assert.ok(a>=0&&z>a);
 let q=s.slice(a,z);
 q=once(q,"['leaderSc', T_I32], ['nodesBeforeRoot', T_I32], ['effortRank', T_I32]","['leaderSc', T_I32], ['nodesBeforeRoot', T_I32], ['effortRank', T_I32], ['scoutThreshold',T_I32], ['scoutBound',T_I32]");
 const scout="d.set('sc', d.neg(d.call('alphaBeta', d.sub(d.get('replyDepth'), d.get('reduction')), d.sub(d.neg(d.get('curAlpha')), d.i32(1)), d.neg(d.get('curAlpha')), d.i32(1), d.i32(1), d.get('m'), d.i32(1), d.i32(0)))),";
 q=once(q,scout,`d.set('scoutBound',d.i32(0)),
          d.if_(andThen(d.gt(d.gget('rootScoutMargin'),d.i32(0)),
            d.and(d.eqz(d.get('reduction')),d.and(d.gt(d.get('bestSc'),d.get('alpha')),
              d.and(d.eq(d.get('bestSc'),d.get('curAlpha')),d.lt(d.abs32(d.get('curAlpha')),d.i32(MATE_BOUND-128)))))),[
            d.set('scoutThreshold',d.sub(d.get('curAlpha'),d.gget('rootScoutMargin'))),
            d.gset('rootScoutProbes',d.add(d.gget('rootScoutProbes'),d.i32(1))),
            d.set('sc',d.neg(d.call('alphaBeta',d.get('replyDepth'),d.sub(d.neg(d.get('scoutThreshold')),d.i32(1)),
              d.neg(d.get('scoutThreshold')),d.i32(1),d.i32(1),d.get('m'),d.i32(1),d.i32(0)))),
            d.if_(d.and(d.eqz(d.gget('abortSearch')),d.le(d.get('sc'),d.get('scoutThreshold'))),[
              d.set('scoutBound',d.i32(1)),d.gset('rootScoutHits',d.add(d.gget('rootScoutHits'),d.i32(1)))
            ])
          ]),
          d.if_(d.and(d.eqz(d.get('scoutBound')),d.eqz(d.gget('abortSearch'))),[${scout}]),`);
 s=s.slice(0,a)+q+s.slice(z);
 s=once(s,"    d.gset('nodeCount', d.i32(0)),","    d.gset('nodeCount', d.i32(0)),\n    d.gset('rootScoutMargin',d.i32(0)),d.gset('rootScoutProbes',d.i32(0)),d.gset('rootScoutHits',d.i32(0)),");
 s=once(s,"  // 21. Utility / stats / reset exports",`  b.addFunc('setRootScoutMargin',[['m',T_I32]],T_VOID,[],()=>d.gset('rootScoutMargin',d.get('m')),true);
  b.addFunc('getRootScoutProbes',[],T_I32,[],()=>d.gget('rootScoutProbes'),true);
  b.addFunc('getRootScoutHits',[],T_I32,[],()=>d.gget('rootScoutHits'),true);

  // 21. Utility / stats / reset exports`);
 fs.writeFileSync(sp,s);
}
function wrapper(input,output){
 let s=fs.readFileSync(input,'utf8');
 s=once(s,"      let defensiveProofAttempts = 0, defensiveProofConfirmed = 0;","      let defensiveProofAttempts = 0, defensiveProofConfirmed = 0;\n      let gapScoutDepth=0;");
 const a="        memI32[paramsBase + 11] = reducedRoot ? 1 : 0;";
 s=once(s,a,a+`\n        const tryGapScout = adaptive && options.depth === undefined && !gapScoutDepth && !verifyLead && !reducedRoot
          && !rootInCheck && rootLen<=32 && lastFullDepth>=12 && completedDepth===lastFullDepth
          && completedRootRun>=4 && prevScore>=20 && prevScore<1000 && secondBestGap<20
          && Math.abs(prevScore-prevPrevScore)<=8;
        if(tryGapScout)gapScoutDepth=depth;
        W.setRootScoutMargin(tryGapScout?36:0);`);
 s=once(s,"        allRivalAttempts, defensiveProofAttempts, defensiveProofConfirmed,","        allRivalAttempts, defensiveProofAttempts, defensiveProofConfirmed, gapScoutDepth, gapScoutProbes:W.getRootScoutProbes(), gapScoutHits:W.getRootScoutHits(),");
 fs.writeFileSync(output,s);
}
if(process.argv[2]==='--native')native();else if(process.argv[2]==='--wrapper')wrapper(...process.argv.slice(3));else throw Error('expected --native or --wrapper');
