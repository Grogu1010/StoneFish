const fs=require('node:fs'), vm=require('node:vm');
const c=vm.createContext({atob,Buffer,console,performance,postMessage(){}});
c.self=c;
c.importScripts=()=>vm.runInContext(require('../worker-assets.cjs').buildWorkerBundle('test-worker.js'),c);
vm.runInContext(fs.readFileSync('diagnostic-worker.js','utf8'),c);
vm.runInContext(fs.readFileSync('v6_7.js','utf8'),c);
const {spawn}=require('node:child_process');
const cases=require('./cases67.json');
const Chess=vm.runInContext('Chess',c);
const sf=spawn('/usr/games/stockfish',[],{stdio:['pipe','pipe','inherit']});
const lines=require('node:readline').createInterface({input:sf.stdout})[Symbol.asyncIterator]();
async function review(fen,move){
 sf.stdin.write('ucinewgame\nisready\nposition fen '+fen+'\ngo nodes 500000'+(move?' searchmoves '+move:'')+'\n');
 let score;
 for(;;){
  const {value:s,done}=await lines.next();
  if(done)throw Error('Stockfish exited');
  const m=s.match(/score (cp|mate) (-?\d+)/);
  if(m)score=m[1]==='cp'?Number(m[2]):Math.sign(+m[2])*10000;
  if(s.startsWith('bestmove ')){
   if(!Number.isFinite(score)||move&&s.split(' ')[1]!==move)throw Error(s);
   return [s.split(' ')[1],score];
  }
 }
}


(async()=>{
 sf.stdin.write('uci\nsetoption name Threads value 1\n');
 for(const [id,u,fen] of cases){
  const g=new Chess(fen), row={id,u,scores:{}};
  const choices=new Set([u.split('.').pop()]);
  for(const key of ['v66','v67']){
   const e=c.engineFor(key,key);
   e.reset();
   const move=c.uci(e.move(g));
   if(g.fen()!==fen)throw Error('Root mutated');
   row[key]={move,ms:e.search().ms,depth:e.search().depth};
   choices.add(move);
  }
  const [best]=await review(fen);
  choices.add(best);
  for(const m of choices)row.scores[m]=(await review(fen,m))[1];
  console.log('Decision',JSON.stringify(row));
 }
})().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>sf.kill());
