'use strict';
// Prefer a line with a difficult defence ONLY among near-equals. A reply
// model never returns a chess score, it buys a chance at full verification.
function latitude(score) {
  return score < -420 ? 40 : score < -220 ? 29 : score < -95 ? 18 :
    score < 45 ? 10 : score < 145 ? 6 : 3;
}

// Values are from our perspective, so the opponent wants the minimum.
// Weight replies that look good quickly. An obvious blunder that stays bad
// at both horizons buys nothing. Reward a tempting move that collapses, or
// a single saving resource buried below several natural alternatives.
function difficulty(replies) {
  if(replies.length<2)return 0;
  const quick=Math.min(...replies.map(x=>x.quick));
  const deep=Math.min(...replies.map(x=>x.deep));
  if(Math.abs(quick)>29000||Math.abs(deep)>29000)return 0;
  let mass=0,miss=0,solid=0;
  for(const r of replies){
    const gap=r.quick-quick, damage=r.deep-deep;
    if(gap>150)continue;
    const w=Math.exp(-gap/36);
    const surprise=Math.max(0,damage-.8*gap-10);
    mass+=w;
    miss+=w*Math.min(175,surprise);
    if(damage<=24)solid+=w;
  }
  return miss/mass + 22*(1-solid/mass);
}

function survey(W,workers,depth,moves) {
  const indices=moves.map(x=>x.i);
  const count=W.goblinSurvey(workers,depth,moves.length,indices[0],indices[1]??0,indices[2]??0);
  if(!count)return null;
  if(count!==moves.length)throw Error('Incomplete reply survey');
  return moves.map(({word},i)=>{
    const get=(field,j=0)=>W.goblinValue(i,j,field);
    const legal=get(1),length=get(2);
    if(word!==get(0)||length>5||length<Math.min(4,legal))throw Error('Invalid reply set');
    const nodes=(get(3)>>>0)+(get(4)>>>0)*4294967296;
    const replies=Array.from({length},(_,j)=>({word:get(5,j),quick:get(6,j),deep:get(7,j)}));
    return {word,legal,nodes,replies,difficulty:difficulty(replies)};
  });
}

function choose({W,workers,depth,roots,winner,top,rivals,plan,search,improve,draw,material}){
  const start={winner,top,nodes:0,profiles:[],attempts:0,changed:false};
  if(top>=230||top<=-850||material.nonKingPieces<5||top===draw||!rivals.length)return start;
  const rows=new Map(plan.rows.map(r=>[r.word,r]));
  const current=rows.get(roots[winner]);
  if(!current||current.plan.draw)return start;
  const options=[];
  for(const l of rivals){
    const i=roots.indexOf(l.word),row=rows.get(l.word);
    if(i<0||i===winner||!row||row.plan.draw)continue;
    const {reply,check,sacrifice,v}=row.plan;
    // A scout bound is useful for ordering only. Do not interpret its
    // distance from the leader as a measured centipawn loss.
    const urgency=2*Number(sacrifice)+Number(check)+Number(v[138]>0)+Number(v[149]>0);
    const priority=8/(1+i)+.8*urgency+row.utility-.25*Math.min(5,reply.checks);
    options.push({word:l.word,i,priority});
  }
  options.sort((a,b)=>b.priority-a.priority||a.i-b.i);
  const candidates=[{word:roots[winner],i:winner},...options.slice(0,2)];
  if(candidates.length<2)return start;
  const profiles=survey(W,workers,depth,candidates);
  if(!profiles)return start;
  start.profiles=profiles;
  start.nodes=profiles.reduce((s,r)=>s+r.nodes,0);
  const risk=latitude(top);
  const scale=top<-220?.60:top<-95?.44:top<45?.32:.21;
  const ranked=candidates.slice(1).map((move,k)=>({
    ...move, gain:profiles[k+1].difficulty-profiles[0].difficulty
  })).sort((a,b)=>b.gain-a.gain);
  for(const {i,gain} of ranked){
    const allowance=Math.min(risk,Math.floor(scale*gain)-3);
    if(allowance<1)break;
    const limit=Math.max(top-allowance,top>draw?draw+1:-29000);
    start.attempts++;
    if(search(i,depth,limit-1,limit)<limit)continue;
    const value=improve(i,limit-1);
    if(value<limit || value===draw || search(i,depth+1,limit-1,limit)<limit)continue;
    return {...start,winner:i,top:value,changed:true};
  }
  return start;
}
module.exports={choose,latitude,difficulty,survey};
