'use strict';
// Wrapper-only guard. Never distort native scores or ban defensive repetition.
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),{createHash}=require('node:crypto');
const [input,out]=process.argv.slice(2);
const hash=s=>createHash('sha256').update(s).digest('hex');
let s=fs.readFileSync(input,'utf8');
assert.equal(hash(s),'816377aecac4b88f71a5bd57a87ae80810602778630016a5a1b518af8d01b30e');
// Exact keys, legal moves only, unchanged history. Check immediate threefold
// and any legal reply which would immediately make a third occurrence.
function repetitionKillRisk(game,packed){
 const from=packed&63,to=(packed>>>6)&63,promo=(packed>>>18)&7;
 const raw=game.fastMoves().find(m=>m.from===from&&m.to===to&&(!m.promotion||m.promotion===promo));
 if(!raw)return -1;
 if(raw.piece===1||game.boardState[raw.to]||(raw.flags&14))return 0;
 const counts=game.positionCounts,castle=game.castling;
 game._applyRaw(raw,false);
 try{
  if(game.castling!==castle)return 0;
  if((counts.get(game.fastPositionKey())||0)>=2)return 2;
  for(const reply of game.fastMoves()){
   if(reply.piece===1||game.boardState[reply.to]||(reply.flags&14))continue;
   game._applyRaw(reply,false);
   try{if((counts.get(game.fastPositionKey())||0)>=2)return 1;}
   finally{game._undoRaw();}
  }
  return 0;
 }finally{game._undoRaw();}
}
// Require a clear classical advantage, no negative search estimate, and
// a fresh completed null-window lower bound of +100cp on a safe alternative.
function repetitionKillEligible(staticScore,score,depth){return staticScore>=150&&score>=-20&&Math.abs(score)<29000&&depth>=8;}
function repetitionKillSelect(moves,best,risk,probe,canContinue){
 if(risk(best)<=0)return null;
 for(let i=0;i<moves.length;i++){
  if(!canContinue())break;
  const m=moves[i];
  if(m===best||risk(m)!==0)continue;
  const bound=probe(i);
  if(bound>=100)return {move:m,bound};
 }
 return null;
}
const c=vm.createContext({});vm.runInContext(fs.readFileSync('StonefishChess.js','utf8')+'\n;globalThis.Chess=Chess;',c);
const pack=(g,uci)=>{const raw=g.fastMoves().find(m=>g._alg(m.from)+g._alg(m.to)===uci);assert.ok(raw,uci);return raw.from|(raw.to<<6);};
for(const piece of ['Q','R'])for(const advantage of [true,false]){
 const g=new c.Chess('7k/8/8/8/8/8/8/K'+piece+'6 '+(advantage?'b':'w')+' - - 0 1');
 const cycle=advantage?['h8g8','b1c1','g8h8','c1b1']:['b1c1','h8g8','c1b1','g8h8'];
 for(const m of [...cycle,...cycle.slice(0,3)])assert.ok(g.move({from:m.slice(0,2),to:m.slice(2,4)}));
 const repeat=pack(g,cycle[3]),before=g.fen(),history=JSON.stringify([...g.positionCounts]),ply=g.historyStack.length;
 assert.equal(repetitionKillRisk(g,repeat),2);
 const safe=g.fastMoves().map(m=>m.from|(m.to<<6)).find(m=>repetitionKillRisk(g,m)===0);
 assert.ok(safe!==undefined);
 assert.deepEqual(repetitionKillSelect([repeat,safe],repeat,m=>repetitionKillRisk(g,m),()=>101,()=>true),{move:safe,bound:101});
 assert.equal(repetitionKillSelect([repeat,safe],repeat,m=>repetitionKillRisk(g,m),()=>99,()=>true),null);
 assert.equal(repetitionKillSelect([repeat,safe],repeat,m=>repetitionKillRisk(g,m),()=>101,()=>false),null);
 assert.equal(repetitionKillEligible(advantage?500:-500,0,10),advantage);
 assert.equal(g.fen(),before);assert.equal(JSON.stringify([...g.positionCounts]),history);assert.equal(g.historyStack.length,ply);
}
{
 const g=new c.Chess();for(const m of ['g1f3','g8f6','f3g1','f6g8','g1f3','g8f6'])assert.ok(g.move({from:m.slice(0,2),to:m.slice(2,4)}));
 const before=g.fen(),hist=JSON.stringify([...g.positionCounts]);
 assert.equal(repetitionKillRisk(g,pack(g,'f3g1')),1);
 assert.equal(repetitionKillRisk(g,pack(g,'e2e4')),0);
 assert.equal(g.fen(),before);assert.equal(JSON.stringify([...g.positionCounts]),hist);
}
function once(a,b){assert.equal(s.split(a).length,2,'wrapper anchor '+a);s=s.replace(a,b);}
once('  const M_BOARD = 0x0000;','  '+repetitionKillRisk.toString()+'\n  '+repetitionKillEligible.toString()+'\n  '+repetitionKillSelect.toString()+'\n  const M_BOARD = 0x0000;');
once('      const startTime = performance.now();',`      const cycleRiskCache=new Map();
      const cycleRisk = m => {
        if(!cycleRiskCache.has(m))cycleRiskCache.set(m,repetitionKillRisk(game,m));
        return cycleRiskCache.get(m);
      };
      const repetitionKillActive=adaptive && options.depth===undefined && staticScore>=150 && game.halfmove>=4 && [...game.positionCounts.values()].some(n=>n>=2);
      let cycleRiskMs=0,cycleRiskCount=0,cycleReplyThreats=0,cycleRiskMax=0, repetitionKillAttempts=0,repetitionKillChanged=false,repetitionKillBound=null;
      const startTime = performance.now();`);
once('        const elapsed = now - startTime;',`        const elapsed = now - startTime;
        // When the current leader is an immediate draw threat, retain a
        // small portion of the ORIGINAL budget for the alternative check.
        if(repetitionKillActive && repetitionKillEligible(staticScore,prevScore,lastFullDepth)){
          const t=performance.now(),risk=cycleRisk(bestMove);
          cycleRiskMs+=performance.now()-t;
          if(risk>0 && searchDeadline-performance.now()<=Math.min(240,maxTimeMs*0.12))break;
        }`);
once('      const hitsAfter = W.getEvalHits();',`      if(repetitionKillActive && repetitionKillEligible(staticScore,prevScore,lastFullDepth)){
        const t=performance.now(),risk=cycleRisk(bestMove);
        cycleRiskMs+=performance.now()-t;
        if(risk>0){
          cycleRiskCount=1;cycleReplyThreats=Number(risk===1);cycleRiskMax=48;
          const remaining=searchDeadline-performance.now();
          if(remaining>=15 && W.getNodeCount()<hardNodeLimit){
            const limit=Math.min(hardNodeLimit,W.getNodeCount()+Math.floor(remaining*estNodesPerMs*0.75));
            const moves=Array.from(memI32.subarray(rootMoveBase,rootMoveBase+rootLen));
            const result=repetitionKillSelect(moves,bestMove,m=>{
              const t=performance.now(),r=cycleRisk(m);cycleRiskMs+=performance.now()-t;return r;
            },i=>{
              repetitionKillAttempts++;
              return W.evalCandidate(i,lastFullDepth-1,-100,1-100,limit);
            },()=>performance.now()+3<searchDeadline&&W.getNodeCount()<limit);
            if(result){
              bestMove=result.move;prevScore=result.bound;repetitionKillBound=result.bound;
              repetitionKillChanged=true;convergenceExit=false;recoveredDepth=0;verifiedLeaderDepth=0;verifiedRootDepth=0;verifiedRivals=0;
            }
          }
        }
      }
      const hitsAfter = W.getEvalHits();`);
once('        sharpContext: sharp,','        sharpContext: sharp, cycleRiskMs,cycleRiskCount,cycleReplyThreats,cycleRiskMax,repetitionKillAttempts,repetitionKillChanged,repetitionKillBound,');
fs.writeFileSync(out,s);
console.log(JSON.stringify({type:'candidate',sha256:hash(s),parent:'PawnGeometry',guard:'exact immediate or opponent-reply threefold, static >=150, fresh +100 lower bound, unchanged deadline',tests:'classifier, history restoration, selector, losing gate, insufficient bound, no budget'}));
