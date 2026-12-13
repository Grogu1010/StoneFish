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
 sf.stdin.write('ucinewgame\nisready\nposition fen '+fen+'\ngo nodes 60000'+(move?' searchmoves '+move:'')+'\n');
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
  for(let id=1+shard;id<=100;id+=16){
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
// White-relative squares, mirrored files. Fit a correction to each existing
// table without adding any feature extraction to the engine search loop.
function features(g){
 const phase=[0,0,1,1,2,4,0];
 const mix=Math.min(24,g.boardState.reduce((n,p)=>n+phase[Math.abs(p)],0))/24;
 const x=new Float64Array(385);
 x[384]=1;
 g.boardState.forEach((p,sq)=>{
  if(!p)return;
  const i=(Math.abs(p)-1)*32+(p>0?sq>>3:7-(sq>>3))*4+Math.min(sq&7,7-(sq&7));
  const sign=Math.sign(p)*g.side;
  x[i]+=sign*mix;
  x[i+192]+=sign*(1-mix);
 });
 return [...x.entries()].filter(([,v])=>v);
}
function fit(){
 const rows=Array.from({length:16},(_,i)=>JSON.parse(fs.readFileSync('labels-'+i+'.json'))).flat();
 const train=rows.filter(r=>r.opening%5!==4),test=rows.filter(r=>r.opening%5===4);
 if(train.length<500||test.length<100)throw Error('Insufficient labels');
 const w=new Float64Array(385);
 const data=train.map(r=>{
  const g=new base.Chess(r.fen);
  return {x:features(g),y:r.score-base.eval(g)};
 });
 // Huber regression with L2 shrinkage. The nuisance intercept models tempo
 // and is discarded when exporting piece-square tables.
 for(let step=0;step<180;step++){
  const grad=new Float64Array(385);
  for(const {x,y} of data){
   const err=Math.max(-80,Math.min(80,y-x.reduce((s,[j,v])=>s+w[j]*v,0)));
   for(const [j,v] of x)grad[j]+=err*v;
  }
  for(let j=0;j<w.length;j++)w[j]+=.52*(grad[j]-(j===384?0:45*w[j]))/train.length;
 }
 const delta=Array.from(w.slice(0,384),v=>Math.round(Math.max(-14,Math.min(14,v))));
 fs.writeFileSync('corrections.json',JSON.stringify(delta));
 const marker='      // Packed signed middlegame/endgame PST entries';
 if(!source.includes(marker))throw Error('Missing PST initialisation');
 const code=source.replace(marker,
  '      // Residual corrections trained on self-play, mirrored across files.\n'+
  '      const residual = '+JSON.stringify(delta)+';\n'+
  '      for(let t=1;t<=6;t++) for(let sq=0;sq<64;sq++){\n'+
  '        const j=(t-1)*32+(sq>>3)*4+Math.min(sq&7,7-(sq&7));\n'+
  '        memI32[mgBase+64*t+sq]+=residual[j];\n'+
  '        memI32[egBase+64*t+sq]+=residual[j+192];\n'+
  '      }\n'+marker);
 const candidate=engine(code);
 let changed=0;
 function metrics(set){
  let before=0,after=0;
  for(const r of set){
   const g=new base.Chess(r.fen),a=base.eval(g),b=candidate.eval(g);
   changed+=a!==b;
   before+=Math.abs(a-r.score);after+=Math.abs(b-r.score);
  }
  return {n:set.length,before:before/set.length,after:after/set.length};
 }
 const training=metrics(train),heldOut=metrics(test);
 if(!changed)throw Error('Corrections inactive');
 console.log('Validation',JSON.stringify({training,heldOut,changed}));
 console.log('Weights',JSON.stringify(delta));
 // Discard an unhelpful evaluation update but still measure the search policy.
 const chosen=heldOut.after<heldOut.before?code:source;
 const candidateSource=require('./build67.cjs')(chosen);
 new vm.Script(candidateSource);
 fs.writeFileSync('v6_7.js',candidateSource);
 fs.appendFileSync(process.env.GITHUB_OUTPUT,'improved='+(heldOut.after<heldOut.before)+'\n');
}
if(process.argv[2]==='fit')fit();
else label(Number(process.argv[2])).catch(e=>{console.error(e);process.exitCode=1});
