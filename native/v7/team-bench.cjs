'use strict';
const assert=require('node:assert/strict'),{Chess,ctx}=require('./plan-match.cjs').rules();
const kernel=require('./engine.node');
const mode=process.argv.includes('--audit');
const engines=[require('./before.cjs'),require('./index.cjs')];
if(mode){
  // Use one instrumented binary for both arms. Sampling is off for timings.
  const path=require.resolve('./index.cjs');
  delete require.cache[path];process.env.V7_THREADS='1';
  engines[0]=require('./index.cjs');
}
const positions=[new Chess(),new Chess('r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3')];
for(const id of [812,825,848,800]){
  const g=new Chess();ctx.applyVariedOpening(g,id);positions.push(g);
}
const totals=engines.map(()=>({nodes:0,ms:0,completed:0,prefix:0,sample:0,suggestions:0}));
console.log('available CPUs',require('os').availableParallelism(), 'audit',mode);
for(const e of engines)e.move(new Chess(),{nodes:65536});
for(let j=0;j<positions.length;j++){
  const g=positions[j],fen=g.fen();
  for(const i of j%2?[1,0]:[0,1]){
    const e=engines[i],a=totals[i];
    e.reset();kernel.beginAudit(mode?750:0);
    const t=performance.now(),m=e.move(g),ms=performance.now()-t,s=e.last;
    assert.equal(g.fen(),fen);
    if(i===1)require('./plan-match.cjs').checkSearch(s,g,true);
    assert(s.autonomous&&!('nodeLimit' in s));
    assert(g.fastMoves().some(r=>r.from===m._raw.from&&r.to===m._raw.to&&r.promotion===m._raw.promotion));
    const lines=s.lines||[];
    assert.equal(lines.length,new Set(lines.map(l=>l.word)).size);
    assert.equal(s.nodes,(s.mainNodes??s.nodes)+(s.replyNodes||0)+lines.reduce((n,l)=>n+l.nodes,0));
    for(const l of lines)assert(l.complete<=l.nodes);
    if(i===1&&lines.length){
      for(const l of lines)assert(l.depth>0 && Number.isFinite(l.score));
      if(s.stopReason==='verified-root'||s.stopReason==='verified-switch'){
        assert(lines.every(l=>l.depth===s.depth||l.depth===s.depth+1));
        assert.equal(s.dropRetry,0);
      }
      assert.equal(lines.length,g.fastMoves().length-1);
      assert.equal(s.completedWork,s.helperNodes);
      assert.equal(s.verified,s.dropRetry?0:lines.filter(l=>l.lower).length);
      assert(!s.switched||lines.some(l=>l.lower&&l.word===s.suggestion));
      console.log('PIVOT',j,lines.length,s.verified,s.switched,s.dropRetry);
    }
    a.prefix+=kernel.timedNodes();
    if(mode)console.log('FIRST750',j,i,kernel.timedNodes(),kernel.distinctSample(),ms>=750);
    a.nodes+=s.nodes;a.ms+=ms;a.sample+=kernel.distinctSample();
    a.completed+=(s.mainNodes??s.nodes)+(s.replyNodes||0)+(s.completedWork||0);
    a.suggestions+=Number(!!s.suggestion);
    console.log('position',j,i,m.from+m.to,s.nodes,Math.round(ms),s.depth,lines.length,kernel.distinctSample());
  }
}
const [a,b]=totals;
if(require('os').availableParallelism()>1)assert(b.completed>b.nodes*0.99&&b.nodes>0);
console.log('TOTAL',JSON.stringify(totals));
console.log('RATIOS',JSON.stringify({time:b.ms/a.ms,nodes:b.nodes/a.nodes,nps:b.nodes*a.ms/a.nodes/b.ms,
  completedNps:b.completed*a.ms/a.completed/b.ms,first750Nodes:mode?b.prefix/a.prefix:null,first750Distinct:mode?b.sample/a.sample:null}));