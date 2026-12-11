'use strict';
// Offline actual-engine counterfactual ordering labels. No runtime extra search.
// Compare two cold, identical fixed-work engines differing ONLY in initial
// quiet order. Choose the training signal only when final scores/moves agree.
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),path=require('node:path'),{createHash}=require('node:crypto');
const [control,netFile,dataDir,shardArg,out]=process.argv.slice(2);
const shard=Number(shardArg);assert.ok(Number.isInteger(shard)&&shard>=0&&shard<8);
const hash=x=>createHash('sha256').update(x).digest('hex');
const source=fs.readFileSync(control,'utf8'),net=JSON.parse(fs.readFileSync(netFile,'utf8'));
assert.equal(hash(source),'d441059836c6671f49fbe4b95ca037e009318ad46f244af1491ba8593dd4d60c');
assert.equal(hash(fs.readFileSync(netFile)),'94fae5b0be3caed34bf93d56656c5cd8e743e6b610afcb6062b40e75f6966546');
const common=['StonefishChess.js','ARMX/ARMX-preview.js','ARMX/ARMX.js','ARMX/ARMX_1_1.js','ARMX/ARMX_1_5.js','ARMX/ARMX_1_5_Ultra.js','models/v6_2.js','models/v6_2_zero.js','models/v6_4.js'].map(f=>fs.readFileSync(f,'utf8')).join('\n;\n');
const anchor='      W.orderRootMoves(phase);';
assert.equal(source.split(anchor).length,2);
const changed=source.replace(anchor,`      W.orderRootMoves(phase);
      if(scope.__orderTrial){
        const scores=memI32.subarray(M_ROOT_SCORE_BUF>>>2,(M_ROOT_SCORE_BUF>>>2)+rootLen);
        const moves=memI32.subarray(rootMoveBase,rootMoveBase+rootLen);
        const slots=[];
        for(let i=0;i<rootLen;i++){const m=moves[i];if(scores[i]<100000000&&!((m>>>15)&63)&&!((m>>>21)&14))slots.push(i);}
        scope.__orderTrial(moves,scores,slots,game,phase);
      }`);
function instance(){const c=vm.createContext({console,performance,atob,btoa,TextEncoder,TextDecoder,setTimeout,clearTimeout});vm.runInContext(common+'\n;\n'+changed+'\n;globalThis.Chess=Chess;',c);return c;}
const c=instance(),guide=instance(),q=net.weights;
function scoreChild(board,side,phase,m){
 const from=m&63,to=m>>>6&63,p=board[from];let a=new Int32Array(16),b=new Int32Array(16);
 for(let h=0;h<16;h++)a[h]=b[h]=q[12288+h];
 for(let i=0;i<64;i++){
  const x=i===from?0:i===to?p:board[i];if(!x)continue;
  const k=Math.abs(x)-1,w=((x>0?0:6)+k)*64+i,v=((x>0?6:0)+k)*64+(i^56);
  for(let h=0;h<16;h++){a[h]+=q[w*16+h];b[h]+=q[v*16+h];}
 }
 let mg=0,eg=0;for(let h=0;h<16;h++){const d=Math.max(0,Math.min(512,a[h]))-Math.max(0,Math.min(512,b[h]));mg+=d*q[12304+h];eg+=d*q[12320+h];}
 const ph=Math.min(24,phase),z=-side*Math.trunc(Math.trunc((ph*mg+(24-ph)*eg)/24)*100/65536)+Math.trunc(q[12336]*100/256);
 return -Math.trunc(Math.sign(z)*Math.round(150*Math.tanh(Math.min(1200,Math.abs(z))/150))/2);
}
guide.__orderTrial=(moves,scores,slots,g,phase)=>{
 if(phase<=6||g.in_check())return;
 const rows=slots.map(i=>({m:moves[i],s:scores[i]+scoreChild(g.boardState,g.side,phase,moves[i]),i})).sort((a,b)=>b.s-a.s||a.i-b.i);
 for(let k=0;k<slots.length;k++){moves[slots[k]]=rows[k].m;scores[slots[k]]=rows[k].s;}
};
const sourceRows=JSON.parse(fs.readFileSync(path.join(dataDir,'teacher-'+shard+'.json'),'utf8')).rows;
const groups=new Map();
for(const r of sourceRows){if(!r.fen||Math.abs(r.raw)>1000||r.ply<16)continue;const a=groups.get(r.group)||[];a.push(r);groups.set(r.group,a);}
const selected=[...groups.values()].flatMap(a=>[a[Math.floor(a.length/3)],a[Math.floor(2*a.length/3)]].filter((r,i,arr)=>r&&arr.indexOf(r)===i));
function probe(ctx,fen){ctx.stonefishV65ResetSearch();const g=new ctx.Chess(fen),before=g.fen();if(g.game_over()||g.in_check())return null;
 const m=ctx.getStonefishV65Move(g,{nodes:1048576,depth:10,requireFullDepth:true});const s=ctx.SF65_LAST_SEARCH;
 if(!m||!s)return null;assert.equal(g.fen(),before);return {move:m.from+m.to+(m.promotion||''),score:s.score,nodes:s.nodes,depth:s.fullRootDepth};}
const rows=[];for(const [i,r] of selected.entries()){
 const a=probe(c,r.fen),b=probe(guide,r.fen);if(!a||!b)continue;
 const comparable=a.depth===10&&b.depth===10&&a.move===b.move&&Math.abs(a.score-b.score)<=4;
 rows.push({group:r.group,fen:r.fen,raw:r.raw,baseline:a,guide:b,comparable,logNodeRatio:comparable?Math.log(a.nodes/b.nodes):null});
}
fs.mkdirSync(path.dirname(out),{recursive:true});fs.writeFileSync(out,JSON.stringify({shard,rows}));const same=rows.filter(r=>r.comparable);
console.log(JSON.stringify({type:'summary',shard,positions:rows.length,comparable:same.length,baselineNodes:same.reduce((s,r)=>s+r.baseline.nodes,0),guideNodes:same.reduce((s,r)=>s+r.guide.nodes,0),note:'Offline identical depth and capped work; not natural match evidence. Conditioning on agreement is diagnostic only.'}));
