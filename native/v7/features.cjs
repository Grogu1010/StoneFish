'use strict';
const value=[0,1,3.2,3.35,5.05,9.75,0];
const limit=x=>Math.min(1,Math.max(-1,x));
function context(g,score){
  let balance=0,total=0,pawns=0,queens=0,loose=0;
  for(let i=0;i<64;i++){
    const p=g.boardState[i],t=Math.abs(p);
    if(!p)continue;
    balance+=g.side*Math.sign(p)*value[t];total+=value[t];
    pawns+=+(t===1);queens+=+(t===5);
    if(t>1&&t<6&&!g._isAttacked(i,Math.sign(p)))loose++;
  }
  return [limit(score/150),limit(score/650),limit(balance/6),total/82,pawns/16,queens/2,
    limit(g.halfmove/60),limit(loose/6),+g.in_check(),1];
}
function features(g,m){
  const side=g.side,king=g.kingSq[-side],t=m.piece,cap=m.captured||0;
  const near=s=>Math.max(Math.abs((s&7)-(king&7)),Math.abs((s>>3)-(king>>3)));
  const fromRisk=g._isAttacked(m.from,-side);
  g._applyRaw(m,false);
  try{
    const check=g.in_check(),risk=g._isAttacked(m.to,-side),guard=g._isAttacked(m.to,side);
    const sacrifice=risk&&value[t]>value[cap]+1.25&&t!==6;
    return [value[t]/10,value[cap]/10,+!!cap,+!!m.promotion,+!!(m.flags&12),+check,+risk,+guard,
      +fromRisk,+sacrifice,+ (near(m.to)<=2),(near(m.from)-near(m.to))/7,
      (side===1?m.to>>3:7-(m.to>>3))/7,Math.abs((m.to&7)-3.5)/4,
      + (t===1),+(t===2),+(t===3),+(t===4),+(t===5),+(t===6),1];
  }finally{g._undoRaw();}
}
function predict(net,x,hidden=[]){
  for(let j=0;j<net.a.length;j++){
    const w=net.a[j];let sum=0;
    for(let k=0;k<x.length;k++)sum+=w[k]*x[k];
    hidden[j]=Math.tanh(sum);
  }
  const logits=net.b.map(w=>w.reduce((s,v,i)=>s+v*hidden[i],0));
  const max=Math.max(...logits),exp=logits.map(z=>Math.exp(z-max)),total=exp.reduce((a,b)=>a+b);
  return exp.map(v=>v/total);
}
module.exports={context,features,predict};
