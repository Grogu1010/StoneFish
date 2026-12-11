'use strict';
// A separate AND/OR mate certificate search, independent of the native ply stack.
// It is sound when it succeeds; bounded work means it is not a complete solver.
function proveMate(game,{maxPlies=63,maxNodes=4096,maxMs=40,now=()=>performance.now(),preferred=null}={}){
 if(!Number.isInteger(maxPlies)||maxPlies<1||maxPlies>127||!Number.isInteger(maxNodes)||maxNodes<1||!Number.isFinite(maxMs)||maxMs<=0)throw RangeError('Invalid proof budget');
 const attacker=game.side,started=now(),deadline=started+maxMs;
 let nodes=0,stageLimit=maxNodes,aborted=false;
 const same=(a,b)=>a&&b&&a.from===b.from&&a.to===b.to&&(a.promotion||0)===(b.promotion||0);
 function visit(left,root=false){
  if(nodes>=stageLimit||now()>=deadline){aborted=true;return null;}
  nodes++;
  const moves=game.fastMoves(),attack=game.side===attacker;
  // Mate takes priority over the draw clock, as in the actual game rules.
  if(!moves.length)return !attack&&game.in_check()?{plies:0,move:null}:null;
  if(game.halfmove>=100||game._insufficientMaterial()||(game.positionCounts.get(game.fastPositionKey())||0)>=3||!left)return null;
  let ordered=moves;
  if(attack){
   ordered=moves.map((m,i)=>({m,i,rank:(root&&same(m,preferred)?10000:0)+(game.fastGivesCheck(m)?1000:0)+(m.promotion?100:0)+(m.captured?10:0)})).sort((a,b)=>b.rank-a.rank||a.i-b.i).map(x=>x.m);
  }
  let longest=0;
  for(const m of ordered){
   game._applyRaw(m,true);
   let child;
   try{child=visit(left-1);}finally{game._undoRaw();}
   if(aborted)return null;
   if(attack&&child)return {plies:child.plies+1,move:m};
   if(!attack){if(!child)return null;longest=Math.max(longest,child.plies+1);}
  }
  return attack?null:{plies:longest,move:null};
 }
 // Reserve work for deeper stages instead of letting shallow enumeration
 // consume the whole budget. No node/time cap is lifted for normal search.
 const depths=[...new Set([3,7,15,31,47,maxPlies].filter(d=>d<=maxPlies).concat(maxPlies))].sort((a,b)=>a-b);
 for(let i=0;i<depths.length;i++){
  if(nodes>=maxNodes||now()>=deadline)break;
  stageLimit=i===depths.length-1?maxNodes:Math.min(maxNodes,nodes+Math.max(1,Math.floor((maxNodes-nodes)/(depths.length-i))));
  aborted=false;const result=visit(depths[i],true);
  if(result&&result.move)return {proven:true,move:result.move,plies:result.plies,nodes,ms:now()-started,horizon:depths[i],exact:false};
 }
 return {proven:false,nodes,ms:now()-started};
}
module.exports={proveMate};
