'use strict';
// Keep raw alpha-beta, TT, aspiration and proof scores completely untouched.
// The rejected Foresight utility transform is NOT included in this model.
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),{createHash}=require('node:crypto');
const [control,foresight,out]=process.argv.slice(2),hash=x=>createHash('sha256').update(x).digest('hex');
let s=fs.readFileSync(control,'utf8');assert.equal(hash(s),'d441059836c6671f49fbe4b95ca037e009318ad46f244af1491ba8593dd4d60c');
const parent=fs.readFileSync(foresight,'utf8');assert.equal(hash(parent),'c27cf1c99a7b5d85d38563316c183768caa3b548e621ec1b5716eecda89e7f01');
const a=parent.indexOf('function repetitionPressure('),z=parent.indexOf('  const M_BOARD = 0x0000;',a);assert.ok(a>=0&&z>a);
const classifier=parent.slice(a,z).trim(),repetitionPressure=vm.runInNewContext('('+classifier+')');
function cycleOrder(game,moves,scores,table){
 const legal=new Map(game.fastMoves().filter(m=>!m.promotion&&!game.boardState[m.to]&&!(m.flags&14)).map(m=>[m.from|(m.to<<6),m]));
 const slots=[],rows=[];
 for(let i=0;i<moves.length;i++){
  const m=moves[i],s=scores[i],raw=legal.get(m&4095);
  // Keep TT leader, all tactical moves and special moves in their slots.
  if(s>=100000000||((m>>>15)&63)||((m>>>21)&14)||!raw||game.fastGivesCheck(raw))continue;
  const p=table[m&4095],offset=p>=48?24:p>=16?8:p>0?4:0;
  slots.push(i);rows.push({i,m,s,rank:s-offset});
 }
 rows.sort((a,b)=>b.rank-a.rank||a.i-b.i);
 for(let k=0;k<slots.length;k++){moves[slots[k]]=rows[k].m;scores[slots[k]]=rows[k].s;}
 return rows.some((r,k)=>r.i!==slots[k]);
}
// Verify pure root ordering, protected leader and unchanged score identity.
const c=vm.createContext({});vm.runInContext(fs.readFileSync('StonefishChess.js','utf8')+'\n;globalThis.Chess=Chess;',c);
const g=new c.Chess();for(const m of ['g1f3','g8f6','f3g1','f6g8'])assert.ok(g.move({from:m.slice(0,2),to:m.slice(2,4)}));
const packed=(f,t,p)=>f|(t<<6)|(p<<12),risk=packed(6,21,2),safe=packed(12,28,1),protectedMove=packed(1,18,2);
const moves=Int32Array.of(protectedMove,risk,safe),scores=Int32Array.of(100000000,10,10),table=new Uint8Array(4096);
const before=g.fen(),hist=JSON.stringify([...g.positionCounts]);repetitionPressure(g,moves,table);
assert.equal(table[risk&4095],16);assert.equal(table[safe&4095],0);
assert.equal(cycleOrder(g,moves,scores,table),true);assert.deepEqual([...moves],[protectedMove,safe,risk]);assert.deepEqual([...scores],[100000000,10,10]);assert.equal(g.fen(),before);assert.equal(JSON.stringify([...g.positionCounts]),hist);
console.log(JSON.stringify({type:'cycle-order-test',protectedLeader:true,scoreIdentity:true,historyRestored:true}));
function once(a,b){assert.equal(s.split(a).length,2,'anchor '+a);s=s.replace(a,b);}
once('  const M_BOARD = 0x0000;','  '+classifier+'\n  '+cycleOrder.toString()+'\n  const M_BOARD = 0x0000;');
once('      W.orderRootMoves(phase);',`      W.orderRootMoves(phase);
      let cycleRiskMs=0,cycleRiskCount=0,cycleReplyThreats=0,cycleRiskMax=0,cycleOrderChanged=false;
      if(adaptive&&options.depth===undefined&&!rootInCheck&&staticScore>=80&&Math.abs(staticScore)<MATE_BOUND&&game.halfmove>=4){
        const t=performance.now(),table=new Uint8Array(4096),scoreBase=M_ROOT_SCORE_BUF>>>2;
        const moves=memI32.subarray(rootMoveBase,rootMoveBase+rootLen),scores=memI32.subarray(scoreBase,scoreBase+rootLen);
        const risk=repetitionPressure(game,moves,table);
        cycleRiskCount=risk.count;cycleReplyThreats=risk.replyThreats;cycleRiskMax=risk.max;
        if(risk.count)cycleOrderChanged=cycleOrder(game,moves,scores,table);
        cycleRiskMs=performance.now()-t;
      }`);
once('      const startTime = performance.now();','      const startTime = performance.now() - cycleRiskMs;');
once('        sharpContext: sharp,','        sharpContext: sharp, cycleRiskCount,cycleReplyThreats,cycleRiskMax,cycleRiskMs,cycleOrderChanged,');
fs.writeFileSync(out,s);console.log(JSON.stringify({type:'candidate',sha256:hash(s),note:'Frozen StaticContext kernel and root scores unchanged; bounded quiet ordering only.'}));
