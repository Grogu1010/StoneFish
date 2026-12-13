'use strict';
const fs=require('node:fs'),{spawn}=require('node:child_process');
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

(async()=>{
 sf.stdin.write('uci\nsetoption name Threads value 1\n');
 const slot=Number(process.argv[2]),results=[];
 for(let id=1+slot;id<=100;id+=4){
  const g=JSON.parse(fs.readFileSync('games/game-'+id+'.json'));
  if((g.result==='1-0'?g.white:g.result==='0-1'?g.black:'')==='v67')continue;
  // Forced replies use a one-ply evaluation which can reflect a temporary
  // material deficit mid-recapture. Compare only meaningful decisions.
  const decisions=g.moves.map((m,i)=>({...m,i})).filter(m=>m.model==='v67'&&m.legalMoves>1&&m.search.depth>1);
  const ranked=[];
  for(let j=0;j+1<decisions.length;j++){
    const m=decisions[j],next=decisions[j+1];
    if(m.search.score < -130 || m.search.score>450 || next.i-m.i>6)continue;
    const drop=m.search.score-next.search.score;
    if(drop>=15)ranked.push({m,drop});
  }
  const picked=[];
  for(const {m,drop} of ranked.sort((a,b)=>b.drop-a.drop)){
    if(picked.length>=3)break;
    if(picked.some(i=>Math.abs(i-m.i)<6))continue;
    picked.push(m.i);
    const x={id:'C-'+id+'-'+m.ply,ply:m.ply,fen:m.fen,move:m.move,line:[...g.opening,...g.moves.slice(0,m.i).map(t=>t.move)]};
    const best=(await search(x,800000)).best;
    const a=(await search(x,800000,x.move)).score;
    const b=best===x.move?a:(await search(x,800000,best)).score;
    const row={...x,a,b,best,drop,phase:m.phase,depth:m.search.depth,exit:!!m.search.convergenceExit,check:!!m.search.rootInCheck,reason:g.reason,opening:g.openingIndex};
    console.log('Audit',x.id,b-a,m.phase,m.search.depth,row.exit);
    results.push(row);
  }
 }
 fs.writeFileSync('review-'+slot+'.json',JSON.stringify(results));
})().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>sf.kill());
