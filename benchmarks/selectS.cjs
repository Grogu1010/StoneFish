'use strict';
const fs=require('node:fs');
const rows=Array.from({length:16},(_,i)=>JSON.parse(fs.readFileSync('screen-'+i+'.json'))).flat();
if(rows.length<194||rows.some(r=>r.total!==rows.length)||new Set(rows.map(r=>r.i)).size!==rows.length)throw Error('Incomplete comparison');
function stats(name,set){
 let cost=0,time=0,blunders=0;
 for(const r of set){
  const c=r.choices[name],score=r.scores[c.move],loss=Math.max(...Object.values(r.scores))-score;
  blunders+=Number(loss>=100);
  cost+=Math.min(300,loss);time+=c.ms;
 }
 return {name,exits:set.filter(r=>r.choices[name].exit).length,blunders,loss:cost/set.length,ms:time/set.length};
}

const results=['v66','H','probe','exact','rival','guard'].map(name=>{
 const summary=stats(name,rows);
 for(const k of ['early','middle','late','slow','repeat','evasion','drop','swing','pawn','review']){
  const set=rows.filter(r=>r.id.split('-').includes(k));
  if(set.length)summary[k]=stats(name,set);
 }
 console.log('Summary',JSON.stringify(summary));
 return summary;
});
const [base,h]=results;
// Qualify for an exploratory match against the actual opponent.
 // Report the stronger H check separately so it remains visible.
const eligible=results.slice(3).filter(r=>r.loss<base.loss&&r.blunders<base.blunders&&r.ms<=base.ms/3&&r.pawn.blunders<=results[2].pawn.blunders&&r.swing.loss<=base.swing.loss&&r.review.blunders===0);
console.log('Also met H comparison',eligible.filter(r=>r.loss<=h.loss&&r.blunders<=h.blunders&&r.swing.loss<=results[2].swing.loss).map(r=>r.name));
const candidate=eligible.sort((a,b)=>a.loss-b.loss||a.ms-b.ms)[0];
fs.writeFileSync('comparison.json',JSON.stringify({results,candidate,rows}));
console.log('Passed',candidate?.name||'none');

fs.appendFileSync(process.env.GITHUB_OUTPUT,'play='+Boolean(candidate)+'\n');
if(candidate)fs.copyFileSync(candidate.name+'.js','v6_7.js');
