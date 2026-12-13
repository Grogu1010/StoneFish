'use strict';
const vm=require('node:vm'), fs=require('node:fs'),{spawn}=require('node:child_process');
const ctx=vm.createContext({});
vm.runInContext(fs.readFileSync('StonefishChess.js','utf8'),ctx);
const Chess=vm.runInContext('Chess',ctx);
const games=require('./recordsH.json');
const slot=Number(process.argv[2]);
const sf=spawn('/usr/games/stockfish',[],{stdio:['pipe','pipe','inherit']});
const lines=require('node:readline').createInterface({input:sf.stdout})[Symbol.asyncIterator]();
async function search(line,nodes,move){
 sf.stdin.write('ucinewgame\nisready\nposition '+(line.line?.length?'startpos moves '+line.line.join(' '):'fen '+line.fen)+'\ngo nodes '+nodes+(move?' searchmoves '+move:'')+'\n');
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

(async()=>{
 sf.stdin.write('uci\nsetoption name Threads value 1\n');

 const rows=[];
 for(let i=slot;i<games.length;i+=16){
  const g=games[i],game=new Chess(),line=g.moves.split(' ');
  if(line.length!==g.ms.length+10)throw Error(g.id);
  let opening;
  for(let p=0;p<line.length;p++){
   const move=line[p],fen=game.fen();
   if(p===10)opening=fen.split(' ').slice(0,4).join(' ');
   if(p>=10){
    const legal=game.fastMoves().length;
    const {best,score}=await search({line:line.slice(0,p)},40000);
    rows.push({id:g.id,opening,ply:p+1,fen,legal,move,score,best,ms:g.ms[p-10],repeat:game.positionCounts.get(game.fastPositionKey())||0,check:game.in_check()});
   }
   if(!game.move({from:move.slice(0,2),to:move.slice(2,4),promotion:move[4]||'q'}))throw Error(g.id+' '+p);
  }
  if(game.fen()!==g.end)throw Error('Final board mismatch '+g.id+' '+game.fen()+' '+g.end);
  console.log('Replayed',g.id,line.length-10);
 }
 fs.writeFileSync('labels-'+slot+'.json',JSON.stringify(rows));
})().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>sf.kill());
