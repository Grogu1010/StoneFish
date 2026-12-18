// Stonefish ARMX 1.6. Only the v6.7 candidate opts in.
// a1 = 0 (dark). The side to move is +1 for White, -1 for Black.
(function(scope){
 'use strict';
 const colour=s=>(s^(s>>3))&1;
 const dirs=[[1,1],[1,-1],[-1,1],[-1,-1]];
 function mobility(b,s,side){
  let score=0;
  for(const [df,dr] of dirs){
   for(let f=(s&7)+df,r=(s>>3)+dr;f>=0&&f<8&&r>=0&&r<8;f+=df,r+=dr){
    const p=b[8*r+f]*side;
    if(p<=0)score++;
    if(p)break;
   }
  }
  return score;
 }
 function plan(game,info,score){
  const b=game.boardState,side=game.side,pawns=[0,0],locked=[0,0],bishops=[];
  for(let i=0;i<64;i++){
   const p=b[i]*side;
   if(p===1){
    const c=colour(i);
    pawns[c]++;
    if(b[i+8*side])locked[c]++;
   }else if(p===3)bishops.push(i);
  }
  const base=scope.ARMX_1_5_ULTRA?.plan(game,info,score)||{};
  let trade=-1,keep=-1,chain=-1;
  const freedom=[0,0];
  for(const s of bishops)freedom[colour(s)]+=mobility(b,s,side);
  if(bishops.length===2 && colour(bishops[0])!==colour(bishops[1])){
   const burden=c=>3*locked[c]+pawns[c]-freedom[c];
   const delta=burden(0)-burden(1);
   // No arbitrary tie-break on symmetrical or near-equal boards.
   if(Math.abs(delta)>=3){
    const c=delta>0?0:1;
    trade=bishops.find(s=>colour(s)===c);
    keep=bishops.find(s=>colour(s)!==c);
   }
  }else if(bishops.length===1){
   keep=bishops[0];
   chain=1-colour(keep);
  }
  return {...base,version:'1.6',trade,keep,chain,freedom,locked};
 }
 function supports(b,side,s,from){
  let n=0;
  for(const [df,dr] of dirs){
   const f=(s&7)+df,r=(s>>3)+dr,t=r*8+f;
   if(f>=0&&f<8&&r>=0&&r<8&&t!==from&&b[t]===side)n++;
  }
  return n;
 }
 function priority(game,plan,from,to,promotion=0){
  const b=game.boardState,side=game.side,p=b[from]*side,target=-side*b[to];
  if(promotion||target>=4)return 0;
  if(from===plan.trade&&(target===2||target===3))return 10;
  if(target!==0)return 0;
  const f=to&7;
  if((f>0&&b[to+side*8-1]===-side)||(f<7&&b[to+side*8+1]===-side))return 0;
  if(p===1&&plan.chain>=0&&colour(to)===plan.chain){
   const gain=supports(b,side,to,from)-supports(b,side,from,from);
   if(gain>0)return 3+2*gain;
  }
  if(p===3&&from===plan.keep){
   // Calculate mobility on a scratch board to avoid mutating game state.
   const copy=b.slice();copy[from]=0;copy[to]=side*3;
   const gain=mobility(copy,to,side)-plan.freedom[colour(from)];
   return gain>1?Math.min(6,gain):0;
  }
  return 0;
 }
 function order(game,plan,mem,start,scores,n){
  if(plan.keep<0||n<3||game.in_check())return 0;
  // Preserve the leading move and the capture/quiet boundary. Move
  // scores and their moves always travel together.
  let changes=0;
  const classOf=m=>!!((m>>>15)&63);
  for(let i=1;i<n;i++){
   const m=mem[start+i],s=mem[scores+i];
   const bonus=priority(game,plan,m&63,(m>>>6)&63,(m>>>18)&7);
   if(!bonus)continue;
   let j=i;
   while(j>1&&i-j<bonus&&classOf(mem[start+j-1])===classOf(m)){
    mem[start+j]=mem[start+j-1];mem[scores+j]=mem[scores+j-1];j--;
   }
   mem[start+j]=m;mem[scores+j]=s;
   if(i!==j)changes++;
  }
  return changes;
 }
 scope.ARMX_1_6=Object.freeze({version:'1.6',plan,order,priority,colour,mobility});
})(globalThis);
