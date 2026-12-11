'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const {longCycleTargets,longCyclePressure}=require('../scripts/experiment_v6_5_long_cycle.cjs');
const [primary,secondary,out]=process.argv.slice(2);
const read=dir=>fs.readdirSync(dir).sort().flatMap(sub=>fs.readFileSync(path.join(dir,sub,'results.jsonl'),'utf8').split('\n').filter(l=>l.startsWith('{"type":"game"')).map(JSON.parse));
const games=[...read(primary),...read(secondary)];assert.equal(games.length,32);
const c=vm.createContext({});vm.runInContext(fs.readFileSync('StonefishChess.js','utf8')+'\n;globalThis.Chess=Chess;',c);
const fixtures=[];
for(const g of games){
 assert.equal(g.baseline,'StaticContext');assert.ok(!g.truncated);
 const board=new c.Chess(),play=m=>assert.ok(board.move({from:m.slice(0,2),to:m.slice(2,4),...(m.length===5?{promotion:m[4]}:{})}),m);
 g.opening.split(' ').forEach(play);const groups={ahead:[],behind:[],balanced:[]};
 for(const [i,t] of g.trace.entries()){
  if(i>=8&&board.halfmove>=8&&t.side==='v64'&&Math.abs(t.score)<29000){
   const side=board.side,castle=board.castling;
   const targets=longCycleTargets(board,[...board.positionCounts].filter(([k])=>k[0]===(side===1?'w':'b')&&k.slice(66)==='|'+castle+'|-1'));
   if(targets.length){
    let risks=0;for(const m of board.fastMoves()){
     if(m.piece===1||m.promotion||board.boardState[m.to]||(m.flags&14))continue;
     board._applyRaw(m,false);try{if(board.castling===castle&&longCyclePressure(board.boardState,side,m.from,m.to,targets))risks++;}finally{board._undoRaw();}
    }
    if(risks){const kind=t.score>=80?'ahead':t.score<=-80?'behind':'balanced';groups[kind].push({gameId:g.id,outcome:g.outcome,kind,opening:g.opening,moves:g.trace.slice(0,i).map(x=>x.move).join(' '),played:t.move,selfScore:t.score,ms:t.ms,depth:t.fullRootDepth,geometricRiskMoves:risks});}
   }
  }
  play(t.move);
 }
 for(const rows of Object.values(groups))if(rows.length)fixtures.push(rows[Math.floor(rows.length/2)]);
}
assert.ok(fixtures.length>=4,'Too few actual long-cycle roots: '+fixtures.length);
fs.writeFileSync(out,JSON.stringify({sourceRun:'48789780990+48793717407',fixtures},null,2));
console.log(JSON.stringify({type:'fixtures',count:fixtures.length,ahead:fixtures.filter(f=>f.kind==='ahead').length,behind:fixtures.filter(f=>f.kind==='behind').length,balanced:fixtures.filter(f=>f.kind==='balanced').length,note:'Feature-selected development diagnostic only'}));
