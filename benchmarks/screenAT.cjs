'use strict';
const vm=require('node:vm');
const fs=require('node:fs'),{spawn}=require('node:child_process');
const models=['v66','challenge','control','prefer','temper'];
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
   let warm=0,seed=0;const prior=[];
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
       const z=e['SF'+v+'_LAST_SEARCH']; prior.push([z.depth,z.score,Math.round(z.ms),!!z.costExit]);warm+=z.ms; seed++;
     }
     if(!game.move({from:m.slice(0,2),to:m.slice(2,4),promotion:m[4]||'q'}))throw Error(m);
    }
    game.armxObservationStartPly=10;
   }
   if(game.fen()!==fen)throw Error('Invalid replay');
   const m=e['getStonefishV'+v+'Move'](game);
   const {ms,depth,protectedSweeps,score}=e['SF'+v+'_LAST_SEARCH'];
   if(game.fen()!==fen || !game.move(m))throw Error('Illegal move or changed root');
   return {prior,nodes:e['SF'+v+'_LAST_SEARCH'].nodes,warm,seed,start:e['SF'+v+'_LAST_SEARCH'].startingDepth||1,runner:!!e['SF'+v+'_LAST_SEARCH'].runner,recovery:!!e['SF'+v+'_LAST_SEARCH'].recovery,refuted:e['SF'+v+'_LAST_SEARCH'].refuted||0,exit:!!(e['SF'+v+'_LAST_SEARCH'].costExit||e['SF'+v+'_LAST_SEARCH'].savedSweep),verifiedEvasion:!!e['SF'+v+'_LAST_SEARCH'].verifiedEvasion,move:m.from+m.to+(m.promotion||''),ms:Math.round(ms),depth,protectedSweeps,score};
 };
}
const sf=spawn('./reviewer/usr/games/stockfish',[],{stdio:['pipe','pipe','inherit']});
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
 const reviewed=Array.from({length:4},(_,i)=>JSON.parse(fs.readFileSync('review-'+i+'.json'))).flat();
 const seen=new Set(all.map(r=>r.fen));
 for(const x of reviewed){
   if(x.b-x.a>=35 && !seen.has(x.fen)){
    seen.add(x.fen);all.push({...x,id:'review-'+x.id});
   }
 }
 if(all.filter(r=>r.id.startsWith('review-')).length<20)throw Error('Missing reviews');
 const pool=[];
 for(let job=1;job<=100;job++){
   const game=JSON.parse(fs.readFileSync('games/game-'+job+'.json'));
   game.moves.forEach((m,i)=>{
    if(i>=0 && m.model==='v67' && m.legalMoves>1 && Math.abs(m.search.score)<200 && Number.isFinite(m.nextTurnLoss))
      pool.push({m,i,game});
   });
 }
 for(const kind of ['swing','tail','extraSlow']){
   const key=kind==='swing'?'nextTurnLoss':'ms';
   const used=new Set();
   for(const {m,i,game} of pool.sort((a,b)=>b.m[key]-a.m[key])){
     if(seen.has(m.fen)||used.has(game.openingIndex))continue;
     seen.add(m.fen);used.add(game.openingIndex);
     all.push({id:kind+'-'+(m.search.costExit && m.nextTurnLoss>=70?'stop-':'')+m.phase+'-'+game.jobId,move:m.move,ply:m.ply,fen:m.fen,
       line:game.opening.concat(game.moves.slice(0,i).map(t=>t.move))});
     if(used.size===24)break;
   }
   if(used.size!==24)throw Error('Incomplete '+kind);
 }
 for(const {m,i,game} of pool){
   if(seen.has(m.fen)||!m.search.costExit||m.nextTurnLoss<70)continue;
   seen.add(m.fen);
   all.push({id:'stop-'+m.phase+'-'+game.jobId+'-'+m.ply,move:m.move,ply:m.ply,fen:m.fen,
       line:game.opening.concat(game.moves.slice(0,i).map(t=>t.move))});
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
