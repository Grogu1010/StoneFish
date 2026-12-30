'use strict';
const {challenge,repeated}=require('./gravity-ultra.cjs');
const Planner=require('./planner.cjs');

// Shared extraction for replay and live play. All inputs exist before moving.
function sample(game,m,score,prior){
  if(!Number.isFinite(score)||Math.abs(score)>=29000)return {};
  const check=game.fastGivesCheck(m);
  const quiet=!check&&!m.captured&&!m.promotion;
  const scores=[...(prior?.scores||[]).slice(-11),score];
  const run=quiet?(prior?.run||0)+1:0;
  const state={scores,run};
  if(scores.length<3)return {state};
  const mean=scores.slice(-3).reduce((a,b)=>a+b)/3;
  const f={score,mean,run,repeat:+repeated(game,m),quiet:+quiet,check:+check,
    capture:+!!m.captured,pawn:+(m.piece===1),clock:game.halfmove,
    loss:Math.max(...scores)-score,fall:scores.at(-3)-score,
    decline:+(score<scores.at(-2)&&scores.at(-2)<scores.at(-3)),
    retreat:+(m.from===game.historyStack.at(-2)?.move.to&&m.to===game.historyStack.at(-2)?.move.from)};
  game._applyRaw(m,false);
  try{
    const moves=game.fastMoves(),p=Planner.snapshot(game,6);
    const us=p.side(-game.side),them=p.side(game.side);
    f.balance=Math.round(us.mat-them.mat);
    f.replies=moves.length;
    f.checks=moves.filter(r=>game.fastGivesCheck(r)).length;
    f.captures=moves.filter(r=>r.captured).length;
    f.mobility=us.mob-them.mob;
    f.passers=us.passed.length-them.passed.length;
    f.pressure=them.pressure-us.pressure;
    for(let i=1;i<=150;i++)f['plan'+i]=us.f[i]-them.f[i];
  }finally{game._undoRaw();}
  return {state,f};
}
const test=(f,[key,op,n])=>op==='>='?f[key]>=n:f[key]<=n;
const match=(rules,f)=>f?rules.findIndex(rule=>rule.every(c=>test(f,c))):-1;

// The incumbent is already scored at root depth. evalCandidate takes reply depth.
// A failed low bound cannot beat our current legal choice or meet the configured limit.
function hard(options,model,features=sample){
  const {game,prior,rows,roots,best,score,depth,probe}=options
  const info={reason:'hard',original:best,score,depth,fresh:roots.length-1,screened:0,verified:0,changed:false}
  const byWord=new Map(rows.map(r=>[r.word,r.plan.m]))
  if(!byWord.has(best)||byWord.size!==roots.length||roots.length!==game.fastMoves().length)
    throw Error('Incomplete legal move list')
  const cap=model.maxLossCp??235
  if(!Number.isInteger(cap)||cap<1)throw Error('Invalid hard rule limit')
  let floor=score-cap+1
  for(let i=0;i<roots.length;i++){
    const word=roots[i]
    if(word===best)continue
    const m=byWord.get(word)
    if(!m)throw Error('Missing legal alternative')
    info.screened++
    const value=probe(i,depth-1,Math.max(-32000,floor-1),32000)
    if(!Number.isFinite(value))throw Error('Invalid alternative evaluation')
    if(value<floor||value<=-29000)continue
    info.verified++
    const {f}=features(game,m,value,prior)
    if(value<29000 && (!f||match(model.rules,f)>=0))continue
    Object.assign(info,{changed:true,word,value})
    floor=value+1
  }
  if(!info.changed)info.override='No compliant safe move below '+cap+' cp'
  return info
}
function policy(model){
  return options=>{
    const {game,prior,rows,best,score,depth,memory,nodes}=options;
    const proposal=rows.find(r=>r.word===best).plan.m;
    const {state,f}=sample(game,proposal,score,prior);
    const id=match(model.rules,f);
    if(id<0||depth<4)return {state};
    const saved=memory.slice(),before=nodes();
    let info;
    try{
      const mode=model.mode==='hybrid'?(model.wide[id]?'drift':'standard'):model.mode;
      info=model.mode==='hard'?hard(options,model):challenge({...options,reason:f.repeat?'repeat':mode});
    }finally{memory.set(saved);}
    info.rule=id;
    info.nodes=nodes()-before;
    if(!info.changed)return {state,info};
    const m=rows.find(r=>r.word===info.word).plan.m;
    return {state:sample(game,m,info.value,prior).state,info};
  };
}
module.exports={hard,sample,test,match,policy};
