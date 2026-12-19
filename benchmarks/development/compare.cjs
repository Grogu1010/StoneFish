'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict');
function read(batch,id){
 const [r]=require('../../scores/results-'+batch+'.json');
 assert.equal(r.id,id);
 const games=fs.readdirSync('records').filter(d=>d.startsWith('records-'+batch+'-')).flatMap(d=>{
  const path='records/'+d+'/';
  return fs.readdirSync(path).filter(f=>f.endsWith('.jsonl')).flatMap(f=>fs.readFileSync(path+f,'utf8').trim().split('\n').map(x=>JSON.parse(x)));
 }).sort((a,b)=>a.jobId-b.jobId);
 assert.equal(games.length,100);
 games.forEach((g,i)=>{assert.equal(g.id,id);assert.equal(g.jobId,i+1)});
 return {r,games};
}
const a=read('original',1),b=read('deeper',2);
function point(g){return g.result==='1/2-1/2'?0.5:Number((g.result==='1-0')===(g.white==='v67'))}
let up=0,down=0,same=0,excluded=0;
for(let i=0;i<100;i+=2){
 let diff=0,complete=true;
 for(const j of [i,i+1]){
  const x=a.games[j],y=b.games[j];
  assert.equal(x.fen,y.fen);assert.equal(x.white,y.white);
  if([x.result,y.result].includes('*'))complete=false;
  diff+=point(y)-point(x);
 }
 if(!complete)excluded++;else if(diff>0)up++;else if(diff<0)down++;else same++;
}
let turns=0,extended=0,total=0,depth=0;
for(const dir of fs.readdirSync('records').filter(x=>x.startsWith('records-deeper-'))){
 const path='records/'+dir+'/';
 for(const file of fs.readdirSync(path).filter(f=>f.endsWith('.gz'))){
  const game=JSON.parse(require('node:zlib').gunzipSync(fs.readFileSync(path+file)));
  for(const m of game.moves){
   if(m.model!=='v67'||m.legalMoves<=1)continue;
   const s=m.search;
   turns++;
   if(s.decisionExtraMs>0){
    extended++;
    total+=s.decisionExtraMs;
    if(s.fullRootDepth>s.decisionDepth)depth++;
   }
  }
 }
}
const rows=[a.r,b.r];
const best=rows.filter(x=>x.pass).sort((x,y)=>y.points-x.points||y.speed-x.speed)[0];
const summary=['## Original Development and extra search time','',...rows.map(r=>'- '+r.name+' scored '+r.points+' points at '+r.speed.toFixed(3)+'× ('+r.ms.toFixed(1)+' ms per move).'),'',
'Across colour-reversed opening pairs, DevelopmentFocus improved on '+up+', tied on '+same+' and declined on '+down+'. Incomplete pairs excluded — '+excluded+'.'];
summary.push('',extended+' of '+turns+' non-forced turns received extra time. '+depth+' reached another complete depth after the extension. Mean extra allowance per non-forced turn was '+(total/turns).toFixed(1)+' ms.');
console.log(summary.join('\n'));
fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,summary.join('\n'));
fs.appendFileSync(process.env.GITHUB_OUTPUT,'best='+(best?.id||'')+'\n');
