const fs=require('node:fs'),z=require('node:zlib');
const groups={};
for(let i=1;i<=100;i++){
 const game=JSON.parse(z.gunzipSync(fs.readFileSync('logs/3-'+i+'.json.gz')));
 for(const m of game.moves){
  const s=m.search;
  if(m.model!=='v67'||m.legalMoves<2||!s||Math.abs(s.score)>225||m.nextTurnLoss==null)continue;
  const tags=['all',m.phase,s.fullRootDepth<15?'shallow':'deep',s.aspirationResearches?'retry':'clean',s.rootInCheck?'check':'normal',s.recovery?'recovery':'regular',s.sharpContext?'sharp':'quiet',s.riskFactor+' risk',s.tempoBoost?'boost':'none'];
  if(s.fullRootDepth<15)tags.push(s.sharpContext?'shallow sharp':'shallow quiet');
  for(const t of tags){
   const r=groups[t]??={n:0,drops:0,time:0};
   r.n++;r.drops+=+(m.nextTurnLoss>=50);r.time+=m.ms;
  }
 }
}
for(const [name,r] of Object.entries(groups))console.log('Audit',name,r.n,r.drops,(100*r.drops/r.n).toFixed(2),Math.round(r.time/r.n));
const code=fs.readFileSync('prior/3.js','utf8');
for(const l of code.split('\n'))if(l.length<220&&/const full=|const disputedChoice|const settled|tempoBoost|recovery|fullMaxTimeMs\*|RootRun<|const retried/.test(l))console.log('Probe',l.trim());
