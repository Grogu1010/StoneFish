'use strict';
const fs=require('node:fs');
const vm=require('node:vm');
const assert=require('node:assert/strict');
const common=['StonefishChess.js','ARMX/ARMX-preview.js','ARMX/ARMX.js','ARMX/ARMX_1_1.js','ARMX/ARMX_1_5.js','ARMX/ARMX_1_5_Ultra.js','models/v6_2.js','models/v6_2_zero.js','models/v6_4.js'].map(f=>fs.readFileSync(f,'utf8')).join('\n;\n');
function instance(file){
 const c=vm.createContext({console,performance,atob,btoa,TextEncoder,TextDecoder,setTimeout,clearTimeout});
 vm.runInContext(common+'\n;\n'+fs.readFileSync(file,'utf8')+'\n;globalThis.Chess=Chess;',c);
 return c;
}
const cs=[instance(process.argv[2]),instance(process.argv[3])];
const fens=require('./v6_5_deep_replay.json').concat(require('./v6_5_repetition_replay.json'));
function probe(c,fixture){
 const g=new c.Chess();
 for(const m of fixture.opening.split(' '))assert.ok(g.move({from:m.slice(0,2),to:m.slice(2,4)}));
 g.armxObservationStartPly=g.historyStack.length;
 for(const m of fixture.moves)assert.ok(g.move({from:m.slice(0,2),to:m.slice(2,4),...(m.length===5?{promotion:m[4]}:{})}));
 const fen=g.fen(),before=JSON.stringify([...g.positionCounts]);
 const start=performance.now();
 const m=c.getStonefishV65Move(g,{nodes:262144,depth:20});
 const ms=performance.now()-start,s=c.SF65_LAST_SEARCH;
 assert.equal(g.fen(),fen);assert.equal(JSON.stringify([...g.positionCounts]),before);assert.ok(m&&g.move(m));assert.ok(s.nodes>0);
 return {ms,move:m.from+m.to+(m.promotion||''),score:s.score,nodes:s.nodes,depth:s.depth,profile:s.nativeProfile};
}
const totals={};
let totalNodes=0;
for(let i=0;i<fens.length;i++){
 const a=probe(cs[0],fens[i]),b=probe(cs[1],fens[i]);
 const {ms:am,profile:ap,...control}=a,{ms:bm,profile,...candidate}=b;
 assert.deepEqual(candidate,control,'Instrumentation changed search at fixture '+i);
 assert.ok(profile,'Missing native profile');
 assert.ok(profile.sampled<=profile.eligible);
 assert.equal(profile.sampled,profile.sample_end+profile.sample_mid+profile.sample_early);
 for(const band of ['end','mid','early'])for(const margin of [80,120,160,200]){
  assert.ok(profile['wrong_'+band+'_'+margin]<=profile['extra_'+band+'_'+margin]);
  assert.ok(profile['extra_'+band+'_'+margin]<=profile['sample_'+band]);
 }
 totalNodes+=b.nodes;
 for(const [k,v] of Object.entries(profile)){assert.ok(v>=0&&Number.isInteger(v),k);totals[k]=k.startsWith('max')?Math.max(totals[k]||0,v):(totals[k]||0)+v;}
 console.log(JSON.stringify({type:'profile',i,gameId:fens[i].gameId,nodes:b.nodes,profile}));
}
console.log(JSON.stringify({type:'summary',fixtures:fens.length,totalNodes,totals,exactSearchParity:true,note:'Sampled static evaluation comparison, not a proof of search error or a timing benchmark.'}));
