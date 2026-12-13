const fs=require('node:fs'),vm=require('node:vm'),{spawn}=require('node:child_process');
const fixtures=require('./decisions.json');
const models=['v65','v66','depth','position'];
const engines=models.map(name=>{
 const v=name==='v65'?'65':'66';
 const c=vm.createContext({atob,Buffer,console,performance});
 for(const file of ['StonefishChess','ARMX/ARMX_1_5','ARMX/ARMX_1_5_Ultra','models/v6_'+v[1]]){
   let source=fs.readFileSync(file+'.js','utf8');
   if(file==='models/v6_6')source=require('./variants.cjs')(source,name);
   vm.runInContext(source,c);
 }
 const Chess=vm.runInContext('Chess',c);
 const engine=c['createStonefishV'+v+'Engine']();
 return fen=>{
  const g=new Chess(fen);
  engine['stonefishV'+v+'ResetSearch']();
  const m=engine['getStonefishV'+v+'Move'](g);
  const {ms,depth}=engine['SF'+v+'_LAST_SEARCH'];
  if(!g.move(m))throw Error('illegal move');
  return {move:m.from+m.to+(m.promotion||''),ms:Math.round(ms),depth};
 };
});
const sf=spawn('/usr/games/stockfish',[],{stdio:['pipe','pipe','inherit']});
const lines=require('node:readline').createInterface({input:sf.stdout})[Symbol.asyncIterator]();
async function review(fen,move){
 sf.stdin.write('ucinewgame\nisready\nposition fen '+fen+'\ngo nodes 300000'+(move?' searchmoves '+move:'')+'\n');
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
(async()=>{
 sf.stdin.write('uci\nsetoption name Threads value 1\n');
 for(let i=Number(process.argv[2]);i<fixtures.length;i+=10){
  const [id,u,fen]=fixtures[i],original=u.split('.').pop(),choices={};
  for(let j=0;j<4;j++){const k=(i+j)%4;choices[models[k]]=engines[k](fen)}
  const [best]=await review(fen);
  const scores={};
  for(const move of new Set([best,original,...Object.values(choices).map(x=>x.move)]))scores[move]=(await review(fen,move))[1];
  console.log('Decision',JSON.stringify({id,u,best,scores,choices}));
 }
})().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>sf.kill());
