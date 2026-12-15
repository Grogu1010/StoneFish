'use strict';
const fs=require('node:fs');
const rows=Array.from({length:16},(_,i)=>JSON.parse(fs.readFileSync('screen-'+i+'.json'))).flat();
if(rows.length<95||rows.some(r=>r.total!==rows.length)||new Set(rows.map(r=>r.i)).size!==rows.length)throw Error('Incomplete comparison');
function stats(name,set){
 let cost=0,time=0,blunders=0;
 for(const r of set){
  const c=r.choices[name],score=r.scores[c.move],loss=Math.max(...Object.values(r.scores))-score;
  blunders+=Number(loss>=100);
  cost+=Math.min(300,loss);time+=c.ms;
 }
 return {name,allMs:set.reduce((s,r)=>s+r.choices[name].ms+r.choices[name].warm,0)/set.reduce((s,r)=>s+1+r.choices[name].seed,0),exits:set.filter(r=>r.choices[name].exit).length,blunders,loss:cost/set.length,ms:time/set.length};
}

const results=['v66','glide','finish','bridge'].map(name=>{
 const summary=stats(name,rows);
 for(const k of ['early','middle','late','slow','repeat','evasion','drop','review','swing','tail','stop']){
  const set=rows.filter(r=>r.id.split('-').includes(k));
  if(set.length)summary[k]=stats(name,set);
 }
 console.log('Summary',JSON.stringify(summary));
 return summary;
});
const [base,glide]=results;
// Check defensive gains with at least 15% time savings before matching on unseen starts.
const eligible=results.slice(2).filter(r=>r.loss<base.loss && r.loss<=glide.loss+1 &&
 r.blunders<=base.blunders && r.blunders<=glide.blunders &&
 r.swing.loss<=glide.swing.loss+3 && r.stop.loss<=glide.stop.loss && r.late.loss<=base.late.loss && r.allMs<glide.allMs*0.85 && r.exits>0);
const candidate=eligible.sort((a,b)=>a.loss-b.loss||a.ms-b.ms)[0];
fs.writeFileSync('comparison.json',JSON.stringify({results,candidate,rows}));
console.log('Passed',candidate?.name||'none');

fs.appendFileSync(process.env.GITHUB_OUTPUT,'play='+Boolean(candidate)+'\n');
if(candidate)fs.copyFileSync(candidate.name+'.js','v6_7.js');
