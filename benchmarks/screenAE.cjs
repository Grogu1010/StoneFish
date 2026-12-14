'use strict';
const vm=require('node:vm');
const fs=require('node:fs'),{spawn}=require('node:child_process');
const models=['v66','tactical','renew','resolve','audit'];
const engines={};
const base=fs.readFileSync('models/v6_6.js','utf8');
for(const name of models){
 const ctx=vm.createContext({atob,Buffer,console,performance});
 const source=name==='v66'?base:fs.readFileSync(name==='H'?'models/dev/v6_7_h_learned.js':name+'.js','utf8');
 for(const f of ['StonefishChess','ARMX/ARMX_1_5','ARMX/ARMX_1_5_Ultra'])vm.runInContext(fs.readFileSync(f+'.js','utf8'),ctx);
 vm.runInContext(source,ctx);
 const Chess=vm.runInContext('Chess',ctx),v=name==='v66'?'66':'67';
 const e=ctx['createStonefishV'+v+'Engine']();
 engines[name]=({fen,line})=>{
   const game=line?new Chess():new Chess(fen);
   e['stonefishV'+v+'ResetSearch']();
   let warm=0,seed=0;
   if(line){
    for(let i=0;i<line.length;i++){
     const m=line[i];
     if(i===10)game.armxObservationStartPly=10;
     // Replay two prior turns. Search each naturally to warm the TT,
     // then play the recorded move so all arms see identical positions.
     if(i>=10 && (line.length-i===4||line.length-i===2)){
       const before=game.fen();
       e['getStonefishV'+v+'Move'](game);
       if(game.fen()!==before)throw Error('Mutated warmup root');
       warm+=e['SF'+v+'_LAST_SEARCH'].ms; seed++;
     }
     if(!game.move({from:m.slice(0,2),to:m.slice(2,4),promotion:m[4]||'q'}))throw Error(m);
    }
    game.armxObservationStartPly=10;
   }
   if(game.fen()!==fen)throw Error('Invalid replay');
   const m=e['getStonefishV'+v+'Move'](game);
   const {ms,depth,protectedSweeps,score}=e['SF'+v+'_LAST_SEARCH'];
   if(game.fen()!==fen || !game.move(m))throw Error('Illegal move or changed root');
   return {warm,seed,start:e['SF'+v+'_LAST_SEARCH'].startingDepth||1,runner:!!e['SF'+v+'_LAST_SEARCH'].runner,recovery:!!e['SF'+v+'_LAST_SEARCH'].recovery,refuted:e['SF'+v+'_LAST_SEARCH'].refuted||0,exit:!!(e['SF'+v+'_LAST_SEARCH'].stableExit||e['SF'+v+'_LAST_SEARCH'].savedSweep),verifiedEvasion:!!e['SF'+v+'_LAST_SEARCH'].verifiedEvasion,move:m.from+m.to+(m.promotion||''),ms:Math.round(ms),depth,protectedSweeps,score};
 };
}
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
 const all=JSON.parse(fs.readFileSync('casesH.json')).filter(x=>x.line.length>=14);
 const games=Array.from({length:100},(_,i)=>JSON.parse(fs.readFileSync((Math.floor(i/2)%2?'hold-games':'exact-games')+'/game-'+(i+1)+'.json')));
 const seen=new Set(all.map(x=>x.fen));
 for(const g of games){
   const win=(g.result==='1-0'?g.white:g.result==='0-1'?g.black:'draw')==='v67';
   const pool=g.moves.filter(m=>m.model==='v67'&&m.legalMoves>1&&m.ply>=15&&Math.abs(m.search.score)<=220&&m.nextTurnLoss!=null&&!seen.has(m.fen));
   if(!pool.length)continue;
   const m=win?pool[g.jobId%pool.length]:pool.sort((a,b)=>b.nextTurnLoss-a.nextTurnLoss)[0];
   seen.add(m.fen);
   all.push({id:(win?'won':g.result==='1/2-1/2'?'draw':'lost')+'-'+g.jobId,ply:m.ply,move:m.move,fen:m.fen,line:g.opening.concat(g.moves.slice(0,g.moves.indexOf(m)).map(x=>x.move))});
 }
 const results=[];
 for(let i=Number(process.argv[2]);i<all.length;i+=16){
   const x=all[i],choices={},scores={};
   for(let k=0;k<models.length;k++){
    const name=models[(i+k)%models.length];
    choices[name]=engines[name](x);
   }
   const best=(await search(x,400000)).best;
   for(const m of new Set([best,x.best||best,x.move,...Object.values(choices).map(c=>c.move)]))scores[m]=(await search(x,400000,m)).score;
   const row={i,total:all.length,id:x.id,ply:x.ply,played:x.move,choices,scores};
   results.push(row);
   console.log('Screen',JSON.stringify(row));
 }
 fs.writeFileSync('screen-'+process.argv[2]+'.json',JSON.stringify(results));
})().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>sf.kill());
