const fs=require('node:fs'),{spawn}=require('node:child_process');
const sf=spawn('/usr/games/stockfish',[],{stdio:['pipe','pipe','inherit']});
const lines=require('node:readline').createInterface({input:sf.stdout})[Symbol.asyncIterator]();
async function search(line,nodes,move){
 sf.stdin.write('ucinewgame\nisready\nposition startpos moves '+line.join(' ')+'\ngo nodes '+nodes+(move?' searchmoves '+move:'')+'\n');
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
const merit=x=>Math.tanh(x/180);
async function audit(id){
 const g=JSON.parse(fs.readFileSync('data/game-'+id+'.json'));
 const line=g.opening.slice(),candidates=[];
 for(const m of g.moves){
  if(m.model==='v67'&&m.legalMoves>1&&Math.abs(m.search.score)<500){
   const p=await search(line,24000);
   if(p.best!==m.move){
    const q=await search(line,24000,m.move);
    candidates.push({line:line.slice(),m,swing:merit(p.score)-merit(q.score)});
   }
  }
  line.push(m.move);
 }
 const results=[];
 for(const {line,m} of candidates.sort((a,b)=>b.swing-a.swing).slice(0,4)){
  const p=await search(line,400000);
  if(p.best===m.move)continue;
  const best=await search(line,400000,p.best),actual=await search(line,400000,m.move);
  if(best.score<=actual.score)continue;
  results.push({id,ply:m.ply,move:m.move,best:p.best,a:actual.score,b:best.score,depth:m.search.depth,ms:Math.round(m.ms),exit:m.search.forecastExit?'forecast':m.search.allRivalConfirmed?'proof':'other',fen:m.fen,line});
 }
 for(const {line,...r} of results)console.log('Swing',JSON.stringify(r));
 fs.writeFileSync('audit-'+id+'.json',JSON.stringify(results));
}
(async()=>{
 sf.stdin.write('uci\nsetoption name Threads value 1\n');
 const id=Number(process.argv[2]);await audit(id);await audit(id+1);
})().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>sf.kill());
