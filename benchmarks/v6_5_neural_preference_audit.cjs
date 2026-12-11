'use strict';
// Generate independent offline neural-evaluation teacher trajectories, not acceptance games.
// The final holdout and prior benchmark fixtures are never read here.
// A teacher is used only for offline labels, never in candidate runtime.
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const {spawn}=require('node:child_process'),{createInterface}=require('node:readline');
const [data,model,staticModel,packedModel,out]=process.argv.slice(2);assert.ok(data&&model&&staticModel&&packedModel&&out);
const common=['StonefishChess.js','ARMX/ARMX-preview.js','ARMX/ARMX.js','ARMX/ARMX_1_1.js','ARMX/ARMX_1_5.js','ARMX/ARMX_1_5_Ultra.js','models/v6_2.js','models/v6_2_zero.js','models/v6_4.js'].map(f=>fs.readFileSync(f,'utf8')).join('\n;\n');
function instance(file){const c=vm.createContext({console,performance,atob,btoa,TextEncoder,TextDecoder,setTimeout,clearTimeout});vm.runInContext(common+'\n;\n'+fs.readFileSync(file,'utf8')+'\n;globalThis.Chess=Chess;',c);return c;}
const contexts=[model,staticModel,packedModel].map(instance),names=['CloseProof','StaticContext','PackedV4'],c=contexts[0];
const child=spawn(process.env.STONEFISH_REFERENCE_ENGINE||'/usr/games/stockfish',[],{stdio:['pipe','pipe','inherit']});
const rl=createInterface({input:child.stdout});let pending=null;
rl.on('line',l=>{if(!pending)return;pending.lines.push(l);if(pending.done(l)){const p=pending;pending=null;clearTimeout(p.timer);p.resolve(p.lines);}});
child.on('error',e=>{if(pending){const p=pending;pending=null;clearTimeout(p.timer);p.reject(e);}});
child.on('exit',(code)=>{if(pending){const p=pending;pending=null;clearTimeout(p.timer);p.reject(Error('Teacher exited '+code));}});
function req(cmd,done){assert.equal(pending,null);return new Promise((resolve,reject)=>{const p={lines:[],done,resolve,reject,timer:null};p.timer=setTimeout(()=>{if(pending===p)pending=null;reject(Error('UCI timeout '+cmd));},60000);pending=p;child.stdin.write(cmd+'\n');});}
const send=l=>child.stdin.write(l+'\n'),ready=()=>req('isready',l=>l==='readyok');
const rawUci=(g,m)=>g._alg(m.from)+g._alg(m.to)+(m.promotion?g._typeChar(m.promotion):'');
function chooseSeed(seed){let x=seed>>>0||1;return ()=>{x^=x<<13;x^=x>>>17;x^=x<<5;return (x>>>0)/4294967296;};}
async function analyze(fen,legal,budget){
 send('position fen '+fen);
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
// Previously inspected V4 corpus, deterministic two roots per group. This is
// a descriptive preference diagnostic, not an independent acceptance set.
const path=require('node:path'),{createHash}=require('node:crypto');
const files=fs.readdirSync(data).filter(x=>/^teacher-\d+\.json$/.test(x)).sort();assert.equal(files.length,4);
const groups=new Map();for(const f of files)for(const r of JSON.parse(fs.readFileSync(path.join(data,f),'utf8')).rows){if(!groups.has(r.group))groups.set(r.group,[]);groups.get(r.group).push(r);}
const hash=r=>createHash('sha256').update('preference-audit|'+r.fen).digest('hex');
const roots=[...groups.values()].flatMap(a=>a.filter(r=>r.ply>=16&&r.ply<=70&&Number(r.fen.split(' ')[4])<12).sort((a,b)=>hash(a).localeCompare(hash(b))).slice(0,2));
const totals=names.map(()=>({correct:0,tie:0,pairs:0,topAgreement:0,regret:0,roots:0}));
const rows=[];let rejected=0;
async function main(){
 const uci=await req('uci',l=>l==='uciok');send('setoption name Threads value 1');send('setoption name Hash value 32');send('setoption name MultiPV value 3');await ready();
 console.log(JSON.stringify({type:'reference',name:uci.find(l=>l.startsWith('id name ')),roots:roots.length,budget:150000,minimumDepth:12,minimumGapCp:20}));
 for(const r of roots){
  const g=new c.Chess(r.fen),legal=new Map(g.fastMoves().map(m=>[rawUci(g,m),m]));
  if(g.game_over()||g.in_check()||legal.size<3){rejected++;continue;}
  send('ucinewgame');send('setoption name Clear Hash');await ready();
  const {scores}=await analyze(r.fen,legal,150000);
  if(scores.length!==3||scores.some(s=>s.kind!=='cp'||s.depth<12||Math.abs(s.cp)>650)){rejected++;continue;}
  const alternatives=[];
  for(const s of scores){
   const childGame=new c.Chess(r.fen),m=s.move;assert.ok(childGame.move({from:m.slice(0,2),to:m.slice(2,4),...(m.length===5?{promotion:m[4]}:{})}));
   if(childGame.in_check()||childGame.game_over())continue;
   const fen=childGame.fen(),values=contexts.map(ctx=>-ctx.stonefishV65EvaluateRaw(new ctx.Chess(fen)));
   assert.equal(values[0],values[1]);assert.ok(values.every(Number.isFinite));
   alternatives.push({move:m,fen,teacher:s.cp,depth:s.depth,values:Object.fromEntries(names.map((n,i)=>[n,values[i]]))});
  }
  const pairs=[];for(let a=0;a<alternatives.length;a++)for(let b=a+1;b<alternatives.length;b++){const x=alternatives[a],y=alternatives[b];if(Math.abs(x.teacher-y.teacher)>=20)pairs.push([x,y]);}
  if(!pairs.length){rejected++;continue;}
  const best=Math.max(...alternatives.map(x=>x.teacher));
  names.forEach((n,i)=>{const t=totals[i];for(const [x,y] of pairs){const d=Math.sign(x.values[n]-y.values[n]);t.pairs++;if(!d)t.tie++;else if(d===Math.sign(x.teacher-y.teacher))t.correct++;}
   const high=Math.max(...alternatives.map(x=>x.values[n])),tied=alternatives.filter(x=>x.values[n]===high);
   t.roots++;t.topAgreement+=tied.filter(x=>x.teacher===best).length/tied.length;t.regret+=tied.reduce((s,x)=>s+best-x.teacher,0)/tied.length;});
  rows.push({fen:r.fen,group:r.group,alternatives});console.log(JSON.stringify({type:'preference',...rows.at(-1)}));
 }
 assert.ok(rows.length>=40&&totals[0].pairs>=60,'Insufficient comparable roots');
 const metrics=Object.fromEntries(names.map((n,i)=>{const t=totals[i];return [n,{...t,agreement:(t.correct+.5*t.tie)/t.pairs,topAgreement:t.topAgreement/t.roots,meanTeacherRegretCp:t.regret/t.roots}];}));
 const report={type:'summary',sampled:roots.length,eligible:rows.length,rejected,metrics,note:'Finite MultiPV teacher ranking of quiet-child static scores on previously inspected roots; not search move strength, no training or promotion.'};fs.writeFileSync(out,JSON.stringify({report,rows}));console.log(JSON.stringify(report));
}
main().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>{if(child.exitCode===null){send('quit');child.stdin.end();}rl.close();});
