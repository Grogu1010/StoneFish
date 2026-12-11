'use strict';
// Independent reference diagnostics only. No reference-engine moves are
// used during Stonefish games or embedded in the released engine.
const {spawn}=require('node:child_process');
const {createInterface}=require('node:readline');
const assert=require('node:assert/strict');
const {fixtures,sourceRun}=require(process.argv[2]||'./v6_5_oracle_fixtures.json');
const binary=process.env.STONEFISH_REFERENCE_ENGINE||'/usr/games/stockfish';
const budget=500000;
const child=spawn(binary,[],{stdio:['pipe','pipe','inherit']});
const rl=createInterface({input:child.stdout});
let pending=null;
rl.on('line',line=>{
 if(!pending)return;
 pending.lines.push(line);
 if(pending.done(line)){
  const p=pending;pending=null;clearTimeout(p.timer);p.resolve(p.lines);
 }
});
function fail(e){if(pending){const p=pending;pending=null;clearTimeout(p.timer);p.reject(e);}}
child.on('error',fail);
child.on('exit',(code,signal)=>fail(Error('Reference engine exited '+code+' '+signal)));
function request(command,done,timeout=120000){
 assert.equal(pending,null);
 return new Promise((resolve,reject)=>{
  const p={lines:[],done,resolve,reject,timer:null};
  p.timer=setTimeout(()=>{if(pending===p)pending=null;reject(Error('Timeout: '+command));},timeout);
  pending=p;child.stdin.write(command+'\n');
 });
}
const send=line=>child.stdin.write(line+'\n');
const ready=()=>request('isready',line=>line==='readyok');
function parse(lines){
 const best=lines.find(l=>l.startsWith('bestmove '))?.split(/\s+/)[1];
 assert.match(best||'',/^[a-h][1-8][a-h][1-8][qrbn]?$/);
 const scores=lines.flatMap(line=>{
  const s=line.match(/\bscore (cp|mate) (-?\d+)(?: (lowerbound|upperbound))?/);
  const depth=line.match(/\bdepth (\d+)/),nodes=line.match(/\bnodes (\d+)/);
  const pv=line.match(/\bpv ([a-h][1-8][a-h][1-8][qrbn]?)/);
  return s&&depth&&nodes?[{kind:s[1],value:Number(s[2]),bound:s[3]||null,depth:Number(depth[1]),nodes:Number(nodes[1]),pvMove:pv?.[1]}]:[];
 });
 assert.ok(scores.length,'No reference score');
 const last=scores[scores.length-1];
 const exact=[...scores].reverse().find(x=>!x.bound);
 // A node-budget interruption may end during a failed aspiration window.
 // Use the deepest completed exact estimate, not the last partial bound.
 // Report both depth and last bound so uncertainty remains visible.
 const selected=exact||last;
 // The UCI bestmove can come from a newer unfinished iteration. Pair
 // the completed score with the first move of that iteration's PV.
 const {pvMove,...score}=selected;
 return {move:pvMove||best,reportedMove:best,...score,lastDepth:last.depth,lastBound:last.bound,usedEarlierExact:!!exact&&exact!==last};
}
async function search(f,restricted){
 send('ucinewgame');send('setoption name Clear Hash');await ready();
 const history=[f.opening,f.moves].filter(Boolean).join(' ');
 assert.ok(history.split(' ').every(m=>/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(m)));
 send('position startpos moves '+history);
 const result=parse(await request('go nodes '+budget+(restricted?' searchmoves '+f.played:''),l=>l.startsWith('bestmove ')));
 if(restricted)assert.equal(result.move,f.played);
 return result;
}
async function main(){
 const hello=await request('uci',line=>line==='uciok');
 const name=hello.find(l=>l.startsWith('id name '));
 assert.ok(name);
 send('setoption name Threads value 1');send('setoption name Hash value 64');await ready();
 console.log(JSON.stringify({type:'reference',name,sourceRun,budget,fixtures:fixtures.length}));
 const rows=[];
 for(let i=0;i<fixtures.length;i++){
  const f=fixtures[i],best=await search(f,false),played=await search(f,true);
  const sameMove=best.move===f.played;
  const regretCp=sameMove?0:best.kind==='cp'&&played.kind==='cp'&&!best.bound&&!played.bound?best.value-played.value:null;
  const row={type:'oracle',i,gameId:f.gameId,outcome:f.outcome,kind:f.kind,playedMove:f.played,selfScore:f.selfScore,nextSelfScore:f.nextSelfScore,ms:f.ms,best,played,sameMove,regretCp};
  rows.push(row);console.log(JSON.stringify(row));
 }
 const numeric=rows.filter(r=>r.regretCp!==null);
 const sorted=numeric.map(r=>r.regretCp).sort((a,b)=>a-b);
 const mean=sorted.length?sorted.reduce((s,x)=>s+x,0)/sorted.length:null;
 console.log(JSON.stringify({type:'summary',positions:rows.length,referenceMoveAgreements:rows.filter(r=>r.sameMove).length,numeric:sorted.length,earlierExactScores:rows.reduce((s,r)=>s+Number(r.best.usedEarlierExact)+Number(r.played.usedEarlierExact),0),meanReferenceGapCp:mean,medianReferenceGapCp:sorted[Math.floor(sorted.length/2)]??null,largeGaps:rows.filter(r=>r.regretCp>=100).map(r=>({i:r.i,gameId:r.gameId,regretCp:r.regretCp})),mateDisagreements:rows.filter(r=>r.best.kind==='mate'||r.played.kind==='mate').map(r=>({i:r.i,best:r.best,played:r.played})),note:'Reference estimates at finite node counts, not proven optimal or natural-match evidence.'}));
}
main().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>{if(child.exitCode===null){send('quit');child.stdin.end();}rl.close();});
