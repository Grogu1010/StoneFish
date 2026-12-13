'use strict';
const fs=require('node:fs'),vm=require('node:vm'),{spawn}=require('node:child_process');
const source=fs.readFileSync('models/v6_6.js','utf8');
function engine(code){
  const c=vm.createContext({atob,Buffer,console,performance});
  vm.runInContext(fs.readFileSync('StonefishChess.js','utf8'),c);
  vm.runInContext(code,c);
  const Chess=vm.runInContext('Chess',c);
  return {Chess,eval:g=>c.stonefishV66EvaluateRaw(g)};
}
const base=engine(source);
async function label(shard){
const sf=spawn('/usr/games/stockfish',[],{stdio:['pipe','pipe','inherit']});
const lines=require('node:readline').createInterface({input:sf.stdout})[Symbol.asyncIterator]();
async function review(fen,move){
 sf.stdin.write('ucinewgame\nisready\nposition fen '+fen+'\ngo nodes 80000'+(move?' searchmoves '+move:'')+'\n');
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

 const rows=[];
 try {
  sf.stdin.write('uci\nsetoption name Threads value 1\n');
  for(let id=1+10*shard;id<=10+10*shard;id++){
   const game=JSON.parse(fs.readFileSync('data/game-'+id+'.json'));
   const seen=new Set();
   for(const m of game.moves){
    if(m.legalMoves<3||m.halfmove>=60||m.repetitionCount>1||Math.abs(m.playerWhiteScore)>650)continue;
    const key=m.fen.split(' ').slice(0,4).join(' ');
    if(seen.has(key))continue;
    seen.add(key);
    const g=new base.Chess(m.fen);
    if(g.in_check())continue;
    const [best,score]=await review(m.fen);
    if(Math.abs(score)>600||best.length!==4)continue;
    // Only quiet positions. A hanging piece can swamp positional features.
    const dest=best.charCodeAt(2)-97+8*(Number(best[3])-1);
    if(g.boardState[dest]||!Number.isFinite(m.loss)||Math.abs(m.loss)>140)continue;
    rows.push({opening:game.openingIndex,fen:m.fen,score});
   }
   console.log('Labelled game',id,'cumulative samples',rows.length);
  }
  fs.writeFileSync('labels-'+shard+'.json',JSON.stringify(rows));
 }finally{sf.kill()}
}
label(Number(process.argv[2])).catch(e=>{console.error(e);process.exitCode=1});
