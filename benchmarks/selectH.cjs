'use strict';
const fs=require('node:fs');
const rows=Array.from({length:16},(_,i)=>JSON.parse(fs.readFileSync('screen-'+i+'.json'))).flat();
if(rows.length<65||rows.some(r=>r.total!==rows.length)||new Set(rows.map(r=>r.i)).size!==rows.length)throw Error('Incomplete comparison');
function stats(name,set){
 let cost=0,time=0,blunders=0;
 for(const r of set){
  const c=r.choices[name],score=r.scores[c.move],loss=Math.max(...Object.values(r.scores))-score;
  blunders+=Number(loss>=100);
  cost+=Math.min(300,loss);time+=c.ms;
 }
 return {name,exits:set.filter(r=>r.choices[name].exit).length,blunders,loss:cost/set.length,ms:time/set.length};
}

const results=['v66','C','control','learned'].map(name=>{
 const summary=stats(name,rows);
 for(const k of ['early','middle','late','slow','repeat','evasion','drop']){
  const set=rows.filter(r=>r.id.split('-').includes(k));
  if(set.length)summary[k]=stats(name,set);
 }
 console.log('Summary',JSON.stringify(summary));
 return summary;
});
const fit=JSON.parse(fs.readFileSync('fit.json')).summary;
const ref=results[0];
const eligible=results.slice(2).filter(r=>r.loss<ref.loss&&r.blunders<=ref.blunders&&r.ms<ref.ms&&
 (r.name!=='learned'||(fit.test.perOpening<0&&fit.validation.perOpening<0)));
const candidate=eligible.sort((a,b)=>a.loss-b.loss||a.ms-b.ms)[0]||results[3];
fs.appendFileSync(process.env.GITHUB_OUTPUT,'play='+(eligible.length>0)+'\n');
fs.copyFileSync(candidate.name+'.js','v6_7.js');
fs.writeFileSync('comparison.json',JSON.stringify({results,candidate,rows}));
console.log('Selected',candidate.name,'Match',eligible.length>0);
