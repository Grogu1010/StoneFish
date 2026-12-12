'use strict';
// Paired cold default replays, full recorded history. No artificial limits.
const fs=require('node:fs');
const vm=require('node:vm');
const assert=require('node:assert/strict');
const {fixtures}=require('./v6_5_exposed_oracle.json');
const [parent,candidate,offset='0',stride='1']=process.argv.slice(2);
const files=['StonefishChess.js','ARMX/ARMX-preview.js','ARMX/ARMX.js','ARMX/ARMX_1_1.js',
  'ARMX/ARMX_1_5.js','ARMX/ARMX_1_5_Ultra.js','models/v6_2.js','models/v6_2_zero.js','models/v6_4.js'];
function engine(model) {
  const c=vm.createContext({performance,console,atob,btoa,TextEncoder,TextDecoder,setTimeout,clearTimeout});
  vm.runInContext([...files,model].map(f=>fs.readFileSync(f,'utf8')).join('\n;')+'\n;globalThis.Chess=Chess;',c);
  return c;
}
const engines=[engine(parent),engine(candidate)];
function replay(c,f,warm) {
  const g=new c.Chess(), play=u=>assert.ok(g.move({from:u.slice(0,2),to:u.slice(2,4),promotion:u[4]}),u);
  f.opening.split(' ').filter(Boolean).forEach(play);
  g.armxObservationStartPly=g.historyStack.length;
  c.stonefishV65ResetSearch();
  const history=f.moves.split(' ').filter(Boolean);
  for(let i=0;i<history.length;i++) {
    if(warm && i>=history.length-8 && (history.length-i)%2===0) {
      const before=JSON.stringify([g.fen(),[...g.positionCounts],g.historyStack]);
      const m=c.getStonefishV65Move(g);
      assert.ok(m);assert.equal(JSON.stringify([g.fen(),[...g.positionCounts],g.historyStack]),before);
    }
    play(history[i]);
  }
  const snapshot=()=>JSON.stringify([g.fen(),[...g.positionCounts],g.historyStack]);
  const before=snapshot();
  play(f.played);g.undo();assert.equal(snapshot(),before);
  const start=performance.now(),m=c.getStonefishV65Move(g),ms=performance.now()-start,s=c.SF65_LAST_SEARCH;
  assert.equal(snapshot(),before);
  assert.ok(g.move(m));
  return {move:m.from+m.to+(m.promotion||''),ms,nodes:s.nodes,score:s.score,depth:s.fullRootDepth,
    proof:s.allRivalConfirmed||0,forkVetoes:s.forkVetoes||0,
    draw:g.positionCounts.get(g.fastPositionKey())>=3};
}
const totals={parent:0,candidate:0,agree:0,vetoes:0,roots:0,n:0};
const oracle={parent:[],candidate:[]};
assert.ok(Number.isInteger(+offset)&&Number.isInteger(+stride)&&+stride>0&&+offset>=0&&+offset<+stride);
for(let i=+offset;i<fixtures.length;i+=+stride) {
  const f=fixtures[i]; if(f.forced)continue;
  for(const warm of [false,true]) {
    const r=[];
    for(const j of i%2?[1,0]:[0,1])r[j]=replay(engines[j],f,warm);
    const [a,b]=r;
    totals.parent+=a.ms;totals.candidate+=b.ms;totals.agree+=Number(a.move===b.move);
    totals.vetoes+=b.forkVetoes;totals.roots+=Number(b.forkVetoes>0);totals.n++;
    console.log(JSON.stringify({type:'replay',index:i,id:f.gameId,kind:f.kind,warm,sourceScore:f.selfScore,parent:a,candidate:b}));
    for(const [kind,v] of [['parent',a],['candidate',b]])oracle[kind].push({...f,index:i,kind:(warm?'warm-':'cold-')+f.kind,played:v.move,selfScore:v.score,ms:v.ms});
  }
}
console.log(JSON.stringify({type:'summary',...totals,speed:totals.parent/totals.candidate}));
for(const kind of ['parent','candidate'])fs.writeFileSync('fork-oracle-'+kind+'-'+offset+'.json',JSON.stringify({sourceRun:48906647908,fixtures:oracle[kind]}));
