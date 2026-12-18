'use strict';
const vm=require('node:vm');
const fs=require('node:fs');
const models=['precision','relay','shield','bridge'];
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

const slot=+process.argv[2],rows=[];
for(let i=slot+1;i<=100;i+=16){
 const g=JSON.parse(fs.readFileSync('games/game-'+i+'.json'));
 const pool=g.moves.filter(m=>m.ply>=15 && m.legalMoves>1 && Math.abs(m.search?.score)<200 &&
   Number.isFinite(m.nextTurnLoss));
 const drops=pool.filter(m=>m.model==='v67' && m.nextTurnLoss>=50).sort((a,b)=>b.nextTurnLoss-a.nextTurnLoss);
 const steady=pool.filter(m=>m.model==='v66' && Math.abs(m.nextTurnLoss)<20);
 for(const m of [drops[0],steady[i*31%steady.length]]){
 if(!m)continue;
 const line=g.opening.concat(g.moves.slice(0,g.moves.indexOf(m)).map(x=>x.move));
 const results={};
 for(let k=0;k<models.length;k++){
   const name=models[(k+i)%models.length];
   results[name]=engines[name]({line,fen:m.fen});
 }
 rows.push({i,drop:m.model==='v67',move:m.move,score:m.search.score,depth:m.search.depth,results});
 }
}
fs.writeFileSync('sample-'+slot+'.json',JSON.stringify(rows));
