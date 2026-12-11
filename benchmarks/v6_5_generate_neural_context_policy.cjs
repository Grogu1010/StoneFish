'use strict';
// Generate independent offline neural-evaluation teacher trajectories, not acceptance games.
// The final holdout and prior benchmark fixtures are never read here.
// A teacher is used only for offline labels, never in candidate runtime.
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const {spawn}=require('node:child_process'),{createInterface}=require('node:readline');
const shard=Number(process.argv[2]),count=Number(process.argv[3]),model=process.argv[4],out=process.argv[5];
assert.ok(Number.isInteger(shard)&&shard>=0&&Number.isInteger(count)&&count>0&&count<=64&&model&&out);
const common=['StonefishChess.js','ARMX/ARMX-preview.js','ARMX/ARMX.js','ARMX/ARMX_1_1.js','ARMX/ARMX_1_5.js','ARMX/ARMX_1_5_Ultra.js','models/v6_2.js','models/v6_2_zero.js','models/v6_4.js'].map(f=>fs.readFileSync(f,'utf8')).join('\n;\n');
const c=vm.createContext({console,performance,atob,btoa,TextEncoder,TextDecoder,setTimeout,clearTimeout});
vm.runInContext(common+'\n;\n'+fs.readFileSync(model,'utf8')+'\n;globalThis.Chess=Chess;',c);
const child=spawn(process.env.STONEFISH_REFERENCE_ENGINE||'/usr/games/stockfish',[],{stdio:['pipe','pipe','inherit']});
const rl=createInterface({input:child.stdout});let pending=null;
rl.on('line',l=>{if(!pending)return;pending.lines.push(l);if(pending.done(l)){const p=pending;pending=null;clearTimeout(p.timer);p.resolve(p.lines);}});
child.on('error',e=>{if(pending){const p=pending;pending=null;clearTimeout(p.timer);p.reject(e);}});
child.on('exit',(code)=>{if(pending){const p=pending;pending=null;clearTimeout(p.timer);p.reject(Error('Teacher exited '+code));}});
function req(cmd,done){assert.equal(pending,null);return new Promise((resolve,reject)=>{const p={lines:[],done,resolve,reject,timer:null};p.timer=setTimeout(()=>{if(pending===p)pending=null;reject(Error('UCI timeout '+cmd));},60000);pending=p;child.stdin.write(cmd+'\n');});}
const send=l=>child.stdin.write(l+'\n'),ready=()=>req('isready',l=>l==='readyok');
const rawUci=(g,m)=>g._alg(m.from)+g._alg(m.to)+(m.promotion?g._typeChar(m.promotion):'');
function chooseSeed(seed){let x=seed>>>0||1;return ()=>{x^=x<<13;x^=x>>>17;x^=x<<5;return (x>>>0)/4294967296;};}
async function analyze(moves,legal,budget){
 send('position startpos'+(moves.length?' moves '+moves.join(' '):''));
 const lines=await req('go nodes '+budget,l=>l.startsWith('bestmove '));
 const best=lines.find(l=>l.startsWith('bestmove '))?.split(' ')[1];
 assert.ok(legal.has(best),'Illegal teacher move '+best);
 const byDepth=new Map(),need=Math.min(3,legal.size);
 for(const l of lines){
  const d=l.match(/\bdepth (\d+)/),mp=l.match(/\bmultipv (\d+)/),s=l.match(/\bscore (cp|mate) (-?\d+)(?: (lowerbound|upperbound))?/),pv=l.match(/\bpv ([a-h][1-8][a-h][1-8][qrbn]?)/);
  if(!d||!mp||!s||!pv||s[3]||!legal.has(pv[1]))continue;
  const depth=Number(d[1]),slot=Number(mp[1]),a=byDepth.get(depth)||new Map();
  a.set(slot,{depth,kind:s[1],cp:Number(s[2]),move:pv[1]});byDepth.set(depth,a);
 }
 const deepest=[...byDepth.entries()].filter(([,a])=>Array.from({length:need},(_,i)=>i+1).every(k=>a.has(k))).sort((a,b)=>b[0]-a[0])[0];
 const scores=deepest?Array.from({length:need},(_,i)=>deepest[1].get(i+1)):[];
 return {best,scores};
}
const seen=new Set(),rows=[],games=[];
async function main(){
 const uci=await req('uci',l=>l==='uciok');send('setoption name Threads value 1');send('setoption name Hash value 32');send('setoption name MultiPV value 3');await ready();
 console.log(JSON.stringify({type:'reference',shard,name:uci.find(l=>l.startsWith('id name ')),ordinaryNodes:12000,labelNodes:100000,count}));
 for(let i=0;i<count;i++){
  const id=shard*count+i,rand=chooseSeed(0x5ae291c7^Math.imul(id+1,0x9e3779b9)),g=new c.Chess(),moves=[];
  send('ucinewgame');send('setoption name Clear Hash');await ready();
  const before=rows.length;
  for(let ply=0;ply<96&&!g.game_over();ply++){
   const legal=new Map(g.fastMoves().map(m=>[rawUci(g,m),m]));
   if(!legal.size)break;
   const label=ply>=12&&ply%2===id%2&&!g.in_check()&&g.halfmove<50;
   const {best,scores}=await analyze(moves,legal,label?100000:12000);
   const group=moves.slice(0,8).join(' ');
   if(label&&scores.length&&scores[0].kind==='cp'&&scores[0].depth>=11&&Math.abs(scores[0].cp)<=650){
    const fen=g.fen(),key=fen.split(' ').slice(0,4).join(' ');
    if(!seen.has(key)){
     const raw=c.stonefishV65EvaluateRaw(g);
     if(Number.isFinite(raw)&&Math.abs(raw)<=1200){
      const alternatives=[];
      // Only common-depth finite teacher rankings on nonchecking, nonterminal
      // children; use child side-to-move labels consistently.
      for(const s of scores){
       if(s.kind!=='cp'||Math.abs(s.cp)>650)continue;
       const child=new c.Chess(fen),m=s.move;
       assert.ok(child.move({from:m.slice(0,2),to:m.slice(2,4),...(m.length===5?{promotion:m[4]}:{})}));
       if(child.in_check()||child.game_over()||fen.split(' ')[0]===child.fen().split(' ')[0])continue;
       const childRaw=c.stonefishV65EvaluateRaw(child);
       if(Number.isFinite(childRaw)&&Math.abs(childRaw)<=1200)alternatives.push({fen:child.fen(),raw:childRaw,target:-s.cp,move:m});
      }
      rows.push({id,shard,group,ply,fen,raw,target:scores[0].cp,depth:scores[0].depth,alternatives});
      seen.add(key);
     }
    }
   }
   // Vary early trajectories among close alternatives. No moves are
   // embedded in the trained engine; these are only offline data sources.
   let selected=best;
   if(scores.length>1&&scores[0].kind==='cp'){
    const near=scores.filter(s=>s.kind==='cp'&&scores[0].cp-s.cp<=(ply<12?150:90));
    if(near.length>1&&rand()<(ply<12?.9:.38))selected=near[Math.floor(rand()*near.length)].move;
   }
   // Early variation and occasional safe-to-label imperfect play broaden the offline corpus.
   if(ply>=2&&ply<10&&rand()<.12){const choices=[...legal.keys()];selected=choices[Math.floor(rand()*choices.length)];}
   assert.ok(g.move({from:selected.slice(0,2),to:selected.slice(2,4),...(selected.length===5?{promotion:selected[4]}:{})}),selected);
   moves.push(selected);
  }
  const record={id,group:moves.slice(0,8).join(' '),plies:moves.length,labels:rows.length-before,moves:moves.join(' ')};
  games.push(record);console.log(JSON.stringify({type:'trajectory',id,plies:record.plies,labels:record.labels,group:record.group}));
  fs.writeFileSync(out,JSON.stringify({shard,count,games,rows}));
 }
 console.log(JSON.stringify({type:'summary',shard,games:games.length,positions:rows.length,groups:new Set(games.map(g=>g.group)).size}));
}
main().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>{if(child.exitCode===null){send('quit');child.stdin.end();}rl.close();});
