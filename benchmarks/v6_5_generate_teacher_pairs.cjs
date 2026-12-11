'use strict';
// Generate independent offline teacher trajectories, not acceptance games.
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
function childData(g,m){
 if(m.captured||m.promotion||g.fastGivesCheck(m))return null;
 const fen=g.fen(),before=JSON.stringify([...g.positionCounts]);g._applyRaw(m,true);
 try{
  if(g.in_check()||g.game_over())return null;
  const raw=-c.stonefishV65EvaluateRaw(g);
  if(!Number.isFinite(raw)||Math.abs(raw)>700)return null;
  return {fen:g.fen(),raw};
 }finally{g._undoRaw();assert.equal(g.fen(),fen);assert.equal(JSON.stringify([...g.positionCounts]),before);}
}
const seen=new Set(),rows=[],games=[];
async function main(){
 const uci=await req('uci',l=>l==='uciok');send('setoption name Threads value 1');send('setoption name Hash value 32');send('setoption name MultiPV value 3');await ready();
 console.log(JSON.stringify({type:'reference',shard,name:uci.find(l=>l.startsWith('id name ')),ordinaryNodes:12000,labelNodes:80000,count}));
 for(let i=0;i<count;i++){
  const id=shard*count+i,rand=chooseSeed(0x8f361d4b^Math.imul(id+1,0x9e3779b9)),g=new c.Chess(),moves=[];
  send('ucinewgame');send('setoption name Clear Hash');await ready();
  const before=rows.length;
  for(let ply=0;ply<96&&!g.game_over();ply++){
   const legal=new Map(g.fastMoves().map(m=>[rawUci(g,m),m]));
   if(!legal.size)break;
   const label=ply>=16&&ply%3===id%3&&!g.in_check()&&g.halfmove<50;
   const {best,scores}=await analyze(moves,legal,label?80000:12000);
   const group=moves.slice(0,8).join(' ');
   if(label&&scores.length>=2&&scores.every(s=>s.kind==='cp'&&s.depth>=10&&Math.abs(s.cp)<=500)&&!seen.has(g.fen().split(' ').slice(0,4).join(' '))){
    const top=scores[0],hi=childData(g,legal.get(top.move)),fen=g.fen();
    if(hi){
     let accepted=0;
     for(const lower of scores.slice(1)){
      const gap=top.cp-lower.cp;if(gap<15||gap>200)continue;
      const lo=childData(g,legal.get(lower.move));if(!lo)continue;
      rows.push({id,shard,group,ply,fen,highFen:hi.fen,lowFen:lo.fen,highMove:top.move,lowMove:lower.move,highRaw:hi.raw,lowRaw:lo.raw,gap,depth:top.depth});
      accepted++;
     }
     if(accepted)seen.add(fen.split(' ').slice(0,4).join(' '));
    }
   }
   // Vary early trajectories among close alternatives. No moves are
   // embedded in the trained engine; these are only offline data sources.
   let selected=best;
   if(scores.length>1&&scores[0].kind==='cp'){
    const near=scores.filter(s=>s.kind==='cp'&&scores[0].cp-s.cp<=(ply<12?100:45));
    if(near.length>1&&rand()<(ply<12?.85:.30))selected=near[Math.floor(rand()*near.length)].move;
   }
   assert.ok(g.move({from:selected.slice(0,2),to:selected.slice(2,4),...(selected.length===5?{promotion:selected[4]}:{})}),selected);
   moves.push(selected);
  }
  const record={id,group:moves.slice(0,8).join(' '),plies:moves.length,labels:rows.length-before,moves:moves.join(' ')};
  games.push(record);console.log(JSON.stringify({type:'trajectory',id,plies:record.plies,labels:record.labels,group:record.group}));
  fs.writeFileSync(out,JSON.stringify({shard,count,games,rows}));
 }
 console.log(JSON.stringify({type:'summary',shard,games:games.length,pairs:rows.length,groups:new Set(games.map(g=>g.group)).size}));
}
main().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>{if(child.exitCode===null){send('quit');child.stdin.end();}rl.close();});
