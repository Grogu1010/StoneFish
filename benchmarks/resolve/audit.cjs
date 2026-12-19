'use strict';
const fs=require('node:fs'),z=require('node:zlib');
const games=fs.readdirSync('logs').filter(f=>f.endsWith('.gz')).map(f=>JSON.parse(z.gunzipSync(fs.readFileSync('logs/'+f)))));
const moves=games.flatMap(g=>g.moves.filter(m=>m.legalMoves>1));
const sample=moves.find(m=>m.model==='v67');
console.log('Audit games',games.length,JSON.stringify(sample.search));
for(const key of ['v66','v67']){
 const all=moves.filter(m=>m.model===key);
 const rows={};
 function add(label,m){
  let r=rows[label]??={n:0,time:0,d:0,bad:0,drop:0,nodes:0,full:0};
  r.n++;r.time+=m.ms;r.d+=m.search.depth;r.nodes+=m.search.nodes;r.full+=m.search.fullRootDepth||0;
  if(m.nextTurnLoss>=90)r.bad++;
  if(m.nextTurnLoss>=40)r.drop++;
 }
 for(const m of all){
  const s=m.search;
  add('all',m);add(m.phase,m);
  if(Math.abs(s.score)>300){add('decided',m);continue;}
  add('close',m);
  add('depth'+Math.floor(s.depth/4)*4,m);
  if(s.decisionExtraMs)add(s.fullRootDepth>s.decisionDepth?'deeper':'stalled',m);
  for(const flag of Object.keys(s))if(s[flag]===true)add(flag,m);
 }
 for(const [name,r] of Object.entries(rows))if(r.n>15)console.log('Audit',key,name,r.n,Math.round(r.time/r.n),Math.round(r.time/1000),+(r.d/r.n).toFixed(1),+(r.full/r.n).toFixed(1),Math.round(r.nodes/r.time),r.bad,r.drop);
}
const code=fs.readFileSync('field/1.js','utf8');
for(const line of code.split('\n'))if(line.length<200&&/M_TT|TT_SIZE|TT_MASK|M_LMR|LMR|history|rootMoveBase|evalCandidate|hardNodeLimit|engine\.reset|W\.reset|\.fill\(/.test(line))console.log('Source',line.trim());
