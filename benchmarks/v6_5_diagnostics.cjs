'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {summarize}=require('./v6_5.cjs');
function analyze(games){
 assert.ok(games.length>0,'No games');
 const ids=new Set(),termination={},byOutcome={};
 const phase={opening:{v64:[],v65:[]},middle:{v64:[],v65:[]},late:{v64:[],v65:[]}};
 const details=[];
 for(const g of games){
  assert.ok(!ids.has(g.id),'Duplicate game ID');ids.add(g.id);
  assert.equal(g.truncated,false,'Incomplete game');
  assert.ok(['win','draw','loss'].includes(g.outcome),'Invalid outcome');
  assert.ok(Array.isArray(g.trace)&&g.trace.length===g.plies,'Missing game trace');
  termination[g.termination]=(termination[g.termination]||0)+1;
  const outcome=byOutcome[g.outcome]??={games:0,reportedAdvantageDraws:0,reportedDisadvantageDraws:0};
  outcome.games++;
  const own=g.trace.filter(m=>m.side==='v65'),opp=g.trace.filter(m=>m.side==='v64');
  assert.equal(own.length,g.v65Moves);assert.equal(opp.length,g.v64Moves);
  const valid=own.filter(m=>Number.isFinite(m.score)&&Math.abs(m.score)<29000);
  // Self-evaluations are not ground-truth blunders or proven winning positions.
  const advantage=valid.filter(m=>m.score>=150).length;
  const disadvantage=valid.filter(m=>m.score<=-150).length;
  if(g.outcome==='draw'&&advantage>=3)outcome.reportedAdvantageDraws++;
  if(g.outcome==='draw'&&disadvantage>=3)outcome.reportedDisadvantageDraws++;
  let largestDrop=null;
  for(let i=1;i<own.length;i++){
   const a=own[i-1],b=own[i];
   if(!Number.isFinite(a.score)||!Number.isFinite(b.score)||Math.abs(a.score)>=29000||Math.abs(b.score)>=29000)continue;
   const drop=a.score-b.score;
   if(!largestDrop||drop>largestDrop.drop)largestDrop={drop,previous:a.move,next:b.move,ownMove:i+1};
  }
  for(let i=0;i<g.trace.length;i++){
   const m=g.trace[i];assert.ok(['v64','v65'].includes(m.side)&&Number.isFinite(m.ms)&&m.ms>=0,'Invalid trace');
   const key=i<20?'opening':i<80?'middle':'late';
   phase[key][m.side].push(m);
  }
  details.push({id:g.id,outcome:g.outcome,termination:g.termination,plies:g.plies,advantageSearches:advantage,disadvantageSearches:disadvantage,largestReportedScoreDrop:largestDrop,finalFen:g.finalFen});
 }
 const stats=arr=>({moves:arr.length,avgMs:arr.length?arr.reduce((n,m)=>n+m.ms,0)/arr.length:null,avgNodes:arr.length?arr.reduce((n,m)=>n+m.nodes,0)/arr.length:null,avgFullRootDepth:arr.length?arr.reduce((n,m)=>n+m.fullRootDepth,0)/arr.length:null,convergenceExits:arr.filter(m=>m.convergence).length});
 const stages=Object.fromEntries(Object.entries(phase).map(([k,p])=>[k,{v64:stats(p.v64),v65:stats(p.v65)}]));
 return {summary:summarize(games,'default'),termination,byOutcome,stages,details,note:'Phase bins are post-opening plies, not material phases. Score drops and advantages are engine self-reports, not independently verified blunders or wins.'};
}
if(require.main===module){
 const games=process.argv.slice(2).flatMap(f=>fs.readFileSync(f,'utf8').split(/\r?\n/).filter(l=>l.startsWith('{')).map(l=>JSON.parse(l)).filter(r=>r.type==='game'));
 console.log(JSON.stringify(analyze(games),null,2));
}
module.exports={analyze};
