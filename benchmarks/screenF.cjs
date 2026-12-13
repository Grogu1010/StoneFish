'use strict';
const vm=require('node:vm');
const fs=require('node:fs'),{spawn}=require('node:child_process');
const models=['v66','fast','verify','develop'];
const engines={};
const base=fs.readFileSync('models/v6_6.js','utf8');
for(const name of models){
 const ctx=vm.createContext({atob,Buffer,console,performance});
 const source=name==='v66'?base:fs.readFileSync(name==='C'?'models/dev/v6_7_c.js':name+'.js','utf8');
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
   return {refuted:e['SF'+v+'_LAST_SEARCH'].refuted||0,exit:!!e['SF'+v+'_LAST_SEARCH'].learnedExit,verifiedEvasion:!!e['SF'+v+'_LAST_SEARCH'].verifiedEvasion,move:m.from+m.to+(m.promotion||''),ms:Math.round(ms),depth,protectedSweeps,score};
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
 const examples=JSON.parse(fs.readFileSync('benchmarks/cases67.json')).map(([id,u,fen])=>({id:'file-'+id,fen,move:u.split('.').pop()}));
 const comparison=fs.readdirSync('data').sort().flatMap(p=>JSON.parse(fs.readFileSync('data/'+p)))
   .filter(r=>r.b-r.a>=90 && r.b>=-100 && r.a<=130);
 const checks=[];
 for(let i=1;i<=100&&checks.length<32;i+=2){
  const game=JSON.parse(fs.readFileSync('positions/game-'+i+'.json'));
  const index=game.moves.findIndex(m=>m.search?.rootInCheck && m.legalMoves>=2 && m.legalMoves<=6);
  if(index<0)continue;
  const m=game.moves[index];
  checks.push({id:'check-'+i,fen:m.fen,move:m.move,ply:m.ply,line:[...game.opening,...game.moves.slice(0,index).map(m=>m.move)]});
 }
 const slow=[];
 for(let i=2;i<=100&&slow.length<32;i+=2){
  const game=JSON.parse(fs.readFileSync('positions/game-'+i+'.json'));
  const index=game.moves.findIndex(m=>!m.search?.rootInCheck && m.ms>=1200);
  if(index<0)continue;
  const m=game.moves[index];
  slow.push({id:'slow-'+i,fen:m.fen,move:m.move,ply:m.ply,line:[...game.opening,...game.moves.slice(0,index).map(m=>m.move)]});
 }
 const audit=Array.from({length:4},(_,i)=>JSON.parse(fs.readFileSync('review-'+i+'.json'))).flat()
   .filter(x=>x.b-x.a>=35&&x.b>=-150&&x.a<=350);
 console.log('Additional C mistakes',audit.length);
 const games=Array.from({length:100},(_,i)=>JSON.parse(fs.readFileSync('latest/game-'+(i+1)+'.json')));
 const seen=new Set(),starts=[],turns=[];
 const ctx=vm.createContext({});
 vm.runInContext(fs.readFileSync('StonefishChess.js','utf8'),ctx);
 const Chess=vm.runInContext('Chess',ctx);
 // Reconstruct prefixes so the engine actually makes moves on plies 1-10.
 for(let n=0;n<10;n++){
  let count=0;
  for(let i=0;i<100&&count<4;i+=2){
   const line=games[i].opening.slice(0,n),g=new Chess();
   for(const m of line)if(!g.move({from:m.slice(0,2),to:m.slice(2,4),promotion:m[4]||'q'}))throw Error(m);
   const fen=g.fen();
   if(seen.has(fen))continue;
   seen.add(fen);
   starts.push({id:'start-'+i+'-'+n,ply:n+1,fen,line,move:games[i].opening[n]});
   count++;
  }
 }
 for(const [low,high,count] of [[11,24,28],[25,60,24],[61,1000,16]]){
  const pool=[];
  for(const g of games){
   const m=g.moves.filter(m=>m.model==='v67'&&m.ply>=low&&m.ply<=high&&Math.abs(m.search.score)<200&&m.nextTurnLoss>0)
      .sort((a,b)=>b.nextTurnLoss-a.nextTurnLoss)[0];
   if(m)pool.push({id:'swing-'+g.jobId+'-'+m.ply,ply:m.ply,fen:m.fen,move:m.move,drop:m.nextTurnLoss,
     line:[...g.opening,...g.moves.slice(0,g.moves.indexOf(m)).map(e=>e.move)]});
  }
  turns.push(...pool.sort((a,b)=>b.drop-a.drop).slice(0,count));
 }
 const all=[...starts,...turns,...examples,...comparison,...checks,...audit];
 const results=[];
 for(let i=Number(process.argv[2]);i<all.length;i+=16){
   const x=all[i],choices={},scores={};
   for(let k=0;k<models.length;k++){
    const name=models[(i+k)%models.length];
    choices[name]=engines[name](x);
   }
   const best=(await search(x,400000)).best;
   for(const m of new Set([best,x.move,...Object.values(choices).map(c=>c.move)]))scores[m]=(await search(x,400000,m)).score;
   const row={i,total:all.length,id:x.id,ply:x.ply,played:x.move,choices,scores};
   results.push(row);
   console.log('Screen',JSON.stringify(row));
 }
 fs.writeFileSync('screen-'+process.argv[2]+'.json',JSON.stringify(results));
})().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>sf.kill());
