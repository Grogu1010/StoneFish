// Appended to the private v7 factory by make-host.cjs.
function evidence(g){
  const hist=g.historyStack,from=Math.max(g.armxObservationStartPly||0,hist.length-32,0);
  const stats=[[0,0],[0,0]];
  // Group opponent replies by whether our preceding move was forcing.
  // A prompt net material loss is a proxy for a missed tactic.
  for(let i=from+1;i+1<hist.length;i++){
    if(hist[i].side!==-g.side)continue;
    const a=hist[i-1].move,b=hist[i].move,c=hist[i+1].move;
    const kind=+(!!a.captured||!!a.promotion||
      Math.max(Math.abs((a.to&7)-(g.kingSq[-g.side]&7)),Math.abs((a.to>>3)-(g.kingSq[-g.side]>>3)))<=2);
    const refund=hist[i+2]?.move;
    const gain=value[c.captured||0]-value[b.captured||0]-
      (refund&&refund.to===c.to?value[refund.captured||0]:0);
    stats[kind][0]++;stats[kind][1]+=+(gain>=1);
  }
  const rate=([n,bad])=>(1+bad)/(8+n);
  return {stats,bias:limit(4*(rate(stats[1])-rate(stats[0])))};
}
function rank(g,mem,base,len,score,armx){
  const rows=[],prob=predict(heads.wdl,context(g,score)),profile=evidence(g);
  if(armx)Object.assign(armx,{responses:profile.stats,bias:profile.bias,wdl:prob});
  const codes=new Map(g.fastMoves().map(m=>[m.from+(m.to<<6)+((m.promotion||0)<<12),m]));
  for(let i=0;i<len;i++){
    const word=mem[base+i],raw=codes.get((word&4095)+(((word>>>18)&7)<<12));
    if(!raw)throw Error('root encoding '+word);
    const x=features(g,raw),p=predict(heads.policy,x)[1];
    const forcing=!!(x[2]||x[5]||x[10]),sac=!!(x[9]&&(x[5]||x[10]||x[7]&&x[2]));
    const utility=(forcing?1:-1)*(profile.bias+.3*(prob[2]-prob[0]))+.15*p;
    rows.push({word,p,utility,sac,order:cfg.policy*p-i/len+.18*utility});
  }
  rows.sort((a,b)=>b.order-a.order);
  for(let i=0;i<len;i++){
    const r=rows[i];mem[base+i]=r.word;
    mem[(0xfc0000>>>2)+(r.word&4095)]=(i<cfg.protect?1:0)|(r.sac&&cfg.tactics?2:0);
  }
  return {rows,prob,profile};
}
