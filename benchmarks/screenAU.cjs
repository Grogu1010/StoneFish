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
 // Select by ply before looking at scores or outcomes. Avoid the 24 slow
 // and 24 swing positions used in AG/AH by using the opposite side.
 const games=Array.from({length:100},(_,i)=>JSON.parse(fs.readFileSync('games/game-'+(i+1)+'.json')));
 const all=[],seen=new Set();
 for(const [i,g] of games.entries()){
   const line=g.opening.slice();
   const choices=[];
   for(const m of g.moves){
    if(line.length>=14 && m.legalMoves>1 && m.model==='v66' && !seen.has(m.fen)){
      choices.push({id:m.phase+'-'+g.jobId,fen:m.fen,move:m.move,ply:m.ply,line:line.slice()});
    }
    line.push(m.move);
   }
   // The earlier swing and slow samples were exclusively v67 turns.
   for(const part of [choices.filter(x=>x.ply<=60),choices.filter(x=>x.ply>60)]){
    if(!part.length)continue;
    const x=part[(17*i+11)%part.length];
    if(!seen.has(x.fen)){seen.add(x.fen);all.push(x);}
   }
 }
 if(all.length<120)throw Error('Too few cases');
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
