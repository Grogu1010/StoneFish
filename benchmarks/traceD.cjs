'use strict';
const fs=require('node:fs'),vm=require('node:vm'),{spawn}=require('node:child_process');
const c=vm.createContext({Buffer,atob,console,performance});
for(const f of ['StonefishChess','ARMX/ARMX_1_5','ARMX/ARMX_1_5_Ultra'])
 vm.runInContext(fs.readFileSync(f+'.js','utf8'),c);
const src=require('./instrumentD.cjs')(fs.readFileSync('models/v6_6.js','utf8'),
 'scope.trace.push({features,ms:elapsedMs,score:prevScore,encoded:bestMove});');
vm.runInContext(src,c);
const Chess=vm.runInContext('Chess',c);
const engines=[c.createStonefishV66Engine(),c.createStonefishV66Engine()];
const uci=m=>m.from+m.to+(m.promotion||'');
const alg=s=>'abcdefgh'[s&7]+(1+(s>>3));
const decode=m=>alg(m&63)+alg((m>>>6)&63)+('  nbrq'[(m>>>18)&7]||'').trim();
const sf=spawn('/usr/games/stockfish',[],{stdio:['pipe','pipe','inherit']});
const lines=require('node:readline').createInterface({input:sf.stdout})[Symbol.asyncIterator]();
async function search(line,nodes,move){
 sf.stdin.write('ucinewgame\nisready\nposition '+(line.line?'startpos moves '+line.line.join(' '):'fen '+line.fen)+'\ngo nodes '+nodes+(move?' searchmoves '+move:'')+'\n');
 let score;
 for(;;){
  const {value:s,done}=await lines.next();
  if(done)throw Error('Reviewer exited');
  const m=s.match(/score (cp|mate) (-?\d+)/);
  if(m)score=m[1]==='cp'?Number(m[2]):Math.sign(+m[2])*10000;
  if(s.startsWith('bestmove ')){
   if(!Number.isFinite(score)||move&&s.split(' ')[1]!==move)throw Error(s);
   return {best:s.split(' ')[1],score};
  }
 }
}


async function trace(){
 sf.stdin.write('uci\nsetoption name Threads value 1\n');
 const slot=Number(process.argv[2]),rows=[];
 for(let id=1+slot;id<=100;id+=16){
  const g=JSON.parse(fs.readFileSync('data/game-'+id+'.json'));
  const game=new Chess(),line=[];
  function play(m){
   if(!game.move({from:m.slice(0,2),to:m.slice(2,4),promotion:m[4]||'q'}))throw Error(m);
   line.push(m);
  }
  for(const m of g.opening)play(m);
  game.armxObservationStartPly=g.opening.length;
  for(const e of engines)e.stonefishV66ResetSearch();
  // A contiguous block keeps search history warm while spanning all phases.
  const start=Math.floor(Math.max(0,g.moves.length-22)*((id*37)%101)/101);
  for(let i=0;i<Math.min(g.moves.length,start+22);i++){
   const m=g.moves[i];
   if(game.fen()!==m.fen)throw Error('Replay mismatch');
   if(i>=start){
    const engine=engines[i%2];
    c.trace=[];
    const final=uci(engine.getStonefishV66Move(game));
    const ms=engine.SF66_LAST_SEARCH.ms,score=engine.SF66_LAST_SEARCH.score;
    if(game.fen()!==m.fen)throw Error('Root changed');
    const scores={};
    for(const t of c.trace){
     const move=decode(t.encoded);
     if(move!==final){
      for(const x of [final,move])if(!(x in scores)){
       scores[x]=(await search({line},120000,x)).score;
      }
     }
     t.same=move===final;
     t.cost=t.same?0:scores[final]-scores[move];
     delete t.encoded;
    }
    rows.push({opening:g.openingIndex,ms,score,trace:c.trace});
   }
   play(m.move);
  }
  console.log('Replayed',id,rows.length);
 }
 fs.writeFileSync('trace-'+slot+'.json',JSON.stringify(rows));
}
trace().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>sf.kill());
