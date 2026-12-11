'use strict';
// Additional long-cycle abstraction. It measures piece-placement distance
// to twice-visited real positions, not a new recursive move search.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
function longCycleTargets(game,targets){
 const out=[],board=game.boardState,side=game.side;
 for(const [key,n] of targets){
  if(n<2)continue;
  const pieces=new Int8Array(13);let own=0,opp=0,valid=true;
  for(let sq=0;sq<64;sq++){
   const p=board[sq],old=key.charCodeAt(sq+2)-70;
   if(p===old)continue;
   if(Math.abs(p)===1||Math.abs(old)===1){valid=false;break;}
   pieces[p+6]++;pieces[old+6]--;
   if(Math.sign(p)===side)own++;
   if(Math.sign(p)===-side)opp++;
  }
  // Equal material, identical pawns and castling rights. No invented
  // history or lower bound on a win. Distances ignore move legality.
  if(valid&&own>=2&&own<=3&&opp>=1&&opp<=2&&pieces.every(v=>v===0))out.push({key,own,opp});
 }
 return out;
}
function longCyclePressure(board,side,from,to,targets){
 let pressure=0;
 const p=board[to]; // board already contains the candidate child
 for(const t of targets){
  // Only the moving piece's matching status can change. Count how many
  // of our pieces are outside the historical matching squares.
  const oldFrom=t.key.charCodeAt(from+2)-70,oldTo=t.key.charCodeAt(to+2)-70;
  const next=t.own-Number(oldFrom!==p)+Number(oldTo!==p);
  if(next>=1&&next<=2&&next<t.own){
   // A weak prior: historical return has become closer, not forced.
   pressure=Math.max(pressure,next===1&&t.opp===1?14:next===1?10:6);
  }
 }
 return pressure;
}
if(require.main!==module){module.exports={longCycleTargets,longCyclePressure};}else{
if(process.argv[2]==='test'){
 const vm=require('node:vm'),c=vm.createContext({});
 vm.runInContext(fs.readFileSync(path.join(__dirname,'../StonefishChess.js'),'utf8')+'\n;globalThis.Chess=Chess;',c);
 const g=new c.Chess(),play=m=>assert.ok(g.move({from:m.slice(0,2),to:m.slice(2,4)}),m);
 for(const m of ['g1f3','g8f6','f3g1','f6g8','g1f3','b8c6','b1c3','g8f6','f3h4','c6a5'])play(m);
 const before=g.fen(),counts=JSON.stringify([...g.positionCounts]),target=[...g.positionCounts].filter(([k])=>k[0]==='w'&&k.slice(66)==='|'+g.castling+'|-1');
 const t=longCycleTargets(g,target);assert.ok(t.some(x=>x.own===2&&x.opp===2));
 const m=g.fastMoves().find(x=>x.from===18&&x.to===1);assert.ok(m);
 g._applyRaw(m,false);assert.equal(longCyclePressure(g.boardState,1,m.from,m.to,t),10);g._undoRaw();
 assert.equal(g.fen(),before);assert.equal(JSON.stringify([...g.positionCounts]),counts);
 const forward=g.fastMoves().find(x=>x.from===18&&x.to===35);assert.ok(forward);
 g._applyRaw(forward,false);assert.equal(longCyclePressure(g.boardState,1,forward.from,forward.to,t),0);g._undoRaw();
 assert.equal(g.fen(),before);
 console.log(JSON.stringify({type:'long-cycle-test',verified:true}));process.exit(0);
}
const file=process.argv[2];let s=fs.readFileSync(file,'utf8');
function once(a,b){assert.equal(s.split(a).length,2,'anchor '+a);s=s.replace(a,b);}
once('  const M_BOARD = 0x0000;','  '+longCycleTargets.toString()+'\n  '+longCyclePressure.toString()+'\n  const M_BOARD = 0x0000;');
once(' let count=0,max=0,replyThreats=0;',' const longer=longCycleTargets(game,targets);\n let count=0,max=0,replyThreats=0,longerThreats=0;');
once('   const p=Math.max(own>=2?48:own===1?12:0,reply>=2?48:reply===1?16:0);',`   const shortRisk=Math.max(own>=2?48:own===1?12:0,reply>=2?48:reply===1?16:0);
   const longRisk=longCyclePressure(board,side,raw.from,raw.to,longer);
   if(longRisk>shortRisk)longerThreats++;
   const p=Math.max(shortRisk,longRisk);`);
once(' return {count,max,replyThreats};',' return {count,max,replyThreats,longerThreats};');
once('cycleRiskMax=0,cycleRiskMs=0;','cycleRiskMax=0,cycleRiskMs=0,cycleLongThreats=0;');
once('cycleRiskCount=risk.count;','cycleLongThreats=risk.longerThreats;cycleRiskCount=risk.count;');
once('cycleRiskMax, cycleRiskMs,','cycleRiskMax, cycleRiskMs, cycleLongThreats,');
fs.writeFileSync(file,s);
console.log('Long-cycle prior attached to existing advantage-only native root utility.');

}
