'use strict';
// Masks are oriented relative to the king. For the black king reverse
// rank offsets. The first four terms use friendly pawns, the rest enemy.
function masks(side,k,s){
 const dx=Math.abs((s&7)-(k&7)),dy=side*((s>>3)-(k>>3)),d=Math.max(dx,Math.abs(dy));
 return [dx<=1&&dy===1,dx<=1&&dy===2,d<=2,dx>=4,
  dx<=1&&dy>=1&&dy<=3,d<=1,d<=3,dx>=4];
}
function inputs(b){
 const x=new Array(8).fill(0);let phase=0;
 for(let s=0;s<64;s++){
  const p=b.boardState[s];
  phase+=[0,0,1,1,2,4,0][Math.abs(p)];
  if(Math.abs(p)!==1)continue;
  for(const side of [1,-1]){
   const hit=masks(side,b.kingSq[side],s);
   for(let i=0;i<8;i++)if((i<4)===(p===side)&&hit[i])x[i]+=side;
  }
 }
 return {x,phase:Math.min(24,phase)};
}
module.exports={masks,inputs};
