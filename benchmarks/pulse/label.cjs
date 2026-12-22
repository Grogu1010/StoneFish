'use strict';
// Offline only. No teacher moves, external binaries or networks ship in Stonefish.
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const {spawn}=require('node:child_process');
const {createInterface}=require('node:readline');
const ctx=vm.createContext({console,performance,atob});
const Chess=vm.runInContext(fs.readFileSync('StonefishChess.js','utf8')+'\nChess',ctx);
vm.runInContext(fs.readFileSync('models/v6_7.js','utf8'),ctx);
vm.runInContext(fs.readFileSync('models/v6_7_vanguard.js','utf8'),ctx);
const evaluate=ctx.createStonefishV67VanguardEngine().evaluate;
const shard=Number(process.argv[2]);
let state=0x340991+shard*997;
function rng(){state=(Math.imul(state,1664525)+1013904223)>>>0;return state/4294967296}
const proc=spawn('/usr/games/stockfish',[],{stdio:['pipe','pipe','inherit']});
const lines=createInterface({input:proc.stdout})[Symbol.asyncIterator]();
const send=s=>proc.stdin.write(s+'\n');
async function until(tag){
  let pv;
  for(;;){
    const {value:l,done}=await lines.next();
    if(done)throw Error('teacher exited');
    if(l.startsWith('id name')) console.log(l);
    if(l.startsWith('info depth')&&l.includes(' pv ')&&!l.includes('bound'))pv=l;
    if(l.startsWith(tag))return pv;
  }
}
function match(moves,u,g){
  const a=g._sq(u.slice(0,2)),b=g._sq(u.slice(2,4));
  return moves.find(m=>m.from===a&&m.to===b&&(!m.promotion||g._typeChar(m.promotion)===u[4]));
}
const seen=new Set(),queried=new Set(),out=fs.createWriteStream('positions-'+shard+'.bin');
let n=0;
async function label(g){
  if(g.halfmove>=75||g.in_check()||g._insufficientMaterial())return;
  const key=g.fastPositionKey();
  if(queried.has(key)||Math.abs(evaluate(g))>900)return;
  queried.add(key);
  send('position fen '+g.fen()+'\ngo nodes 2600');
  const pv=await until('bestmove');
  const score=pv?.match(/score cp (-?\d+)/);
  if(!score||Math.abs(+score[1])>650)return;
  let sign=1;
  for(const u of pv.split(' pv ')[1].trim().split(/\s+/).slice(0,7)){
    const m=match(g.fastMoves(),u,g);
    if(!m)return;
    if(!m.captured&&!m.promotion&&!g.in_check()&&!g.fastGivesCheck(m)){
      const k=g.fastPositionKey();
      if(seen.has(k))return;
      const base=evaluate(g),target=sign*Number(score[1]);
      if(Math.abs(base)>900||Math.abs(base-target)>480)return;
      const row=Buffer.alloc(72);
      let phase=0;
      for(let i=0;i<64;i++){
        const p=g.boardState[i];
        row.writeInt8(p,i);
        phase+=[0,0,1,1,2,4,0][Math.abs(p)];
      }
      if(!phase)return;
      row.writeInt8(g.side,64);row[65]=Math.min(24,phase);
      row.writeInt16LE(base,66);row.writeInt16LE(target,68);
      out.write(row);
      seen.add(k);n++;
      if(n%10000===0)console.log(n,queried.size);
      return;
    }
    g._applyRaw(m,false);
    sign=-sign;
  }
}
function explore(g,plies){
  for(let t=0;t<plies;t++){
    const moves=g.fastMoves();
    if(!moves.length)return false;
    let best=null,high=-Infinity;
    for(const m of moves){
      const value=[0,1,3,3,5,9,12];
      const gain=value[m.captured]+(m.promotion?value[m.promotion]-1:0);
      const risk=g._isAttacked(m.to,-g.side)?value[m.piece]:0;
      const s=rng()*5+Math.min(3,gain*0.8)-Math.max(0,risk-gain)*0.8;
      if(s>high){best=m;high=s}
    }
    g._applyRaw(best,false);
  }
  return true;
}
async function run(){
  send('uci');await until('uciok');
  send('setoption name Threads value 1\nsetoption name Hash value 32\nisready');await until('readyok');
  let games=0;
  for(const path of process.argv.slice(3).sort()){
    for(const line of fs.readFileSync(path,'utf8').trim().split('\n')){
      const {fen,moves}=JSON.parse(line);
      const g=new Chess(fen);games++;
      for(const [uci] of moves){
        const height=g.historyStack.length;
        for(const d of [0,1,1,2,2,3,4,5,6,8,10,12]){
          if(explore(g,d))await label(g);
          while(g.historyStack.length>height)g._undoRaw();
        }
        const m=match(g.fastMoves(),uci,g);
        assert.ok(m,uci);
        g._applyRaw(m,false);
      }
    }
  }
  console.log({games,queries:queried.size,samples:n});
  assert.ok(n>12000);
}
run().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>{out.end();proc.stdin.end('quit\n')});
