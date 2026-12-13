'use strict';
const vm=require('node:vm');
const fs=require('node:fs'),{spawn}=require('node:child_process');
const models=['v66','H','sprint','raceguard','shield'];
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
   if(line){
    for (const m of line)if(!game.move({from:m.slice(0,2),to:m.slice(2,4),promotion:m[4]||'q'}))throw Error(m);
    game.armxObservationStartPly=line.length<10?0:10;
   }
   if(game.fen()!==fen)throw Error('Invalid replay');
   e['stonefishV'+v+'ResetSearch']();
   const m=e['getStonefishV'+v+'Move'](game);
   const {ms,depth,protectedSweeps,score}=e['SF'+v+'_LAST_SEARCH'];
   if(game.fen()!==fen || !game.move(m))throw Error('Illegal move or changed root');
   return {runner:!!e['SF'+v+'_LAST_SEARCH'].runner,recovery:!!e['SF'+v+'_LAST_SEARCH'].recovery,refuted:e['SF'+v+'_LAST_SEARCH'].refuted||0,exit:!!(e['SF'+v+'_LAST_SEARCH'].stableExit||e['SF'+v+'_LAST_SEARCH'].savedSweep),verifiedEvasion:!!e['SF'+v+'_LAST_SEARCH'].verifiedEvasion,move:m.from+m.to+(m.promotion||''),ms:Math.round(ms),depth,protectedSweeps,score};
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
 const all=JSON.parse(fs.readFileSync('casesH.json'));
 const games=fs.readdirSync('sprint-games').filter(x=>/^game-\d+\.json$/.test(x)).sort().map(x=>JSON.parse(fs.readFileSync('sprint-games/'+x)));
 if(games.length!==100)throw Error('Incomplete Sprint match');

 const turns=[];
 for(const [low,high,count] of [[11,24,28],[25,60,24],[61,1000,16]]){
  const pool=[];
  for(const g of games){
   if(g.jobId===27)continue;
   const m=g.moves.filter(m=>m.model==='v67'&&m.ply>=low&&m.ply<=high&&Math.abs(m.search.score)<200&&m.nextTurnLoss>0)
      .sort((a,b)=>b.nextTurnLoss-a.nextTurnLoss)[0];
   if(m)pool.push({id:'swing-'+g.jobId+'-'+m.ply,ply:m.ply,fen:m.fen,move:m.move,drop:m.nextTurnLoss,
     line:[...g.opening,...g.moves.slice(0,g.moves.indexOf(m)).map(e=>e.move)]});
  }
  turns.push(...pool.sort((a,b)=>b.drop-a.drop).slice(0,count));
 }

 all.push(...turns);
 // Sample previously untested passed-pawn decisions from the user's games.
 const byId=new Map(require('./recordsH.json').map(g=>[g.id,g.moves.split(' ')]));
 const seen=new Set(all.map(x=>x.fen)),used=new Set();
 const labels=Array.from({length:16},(_,i)=>JSON.parse(fs.readFileSync('labels-'+i+'.json'))).flat();
 for(const r of labels){
  if(used.size>=32)break;
  const ranks=r.fen.split(' ')[0].split('/');
  if(r.legal<2||used.has(r.opening)||seen.has(r.fen)||Math.abs(r.score)>600||
     /[Qq]/.test(ranks.join(''))||(!/P/.test(ranks[1]+ranks[2])&&!/p/.test(ranks[5]+ranks[6])))continue;
  used.add(r.opening);seen.add(r.fen);
  all.push({id:'pawn-'+r.id+'-'+r.ply,ply:r.ply,fen:r.fen,line:byId.get(r.id).slice(0,r.ply-1),move:r.move,best:r.best});
 }
 if(used.size<20)throw Error('Insufficient pawn cases');
 const example=JSON.parse(fs.readFileSync('sprint-games/game-27.json'));
 for(const ply of [78,80,82]){
   const i=example.moves.findIndex(m=>m.ply===ply),m=example.moves[i];
   all.push({id:'review-'+ply,fen:m.fen,ply,move:m.move,line:example.opening.concat(example.moves.slice(0,i).map(t=>t.move))});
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
