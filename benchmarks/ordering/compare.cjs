'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict'),z=require('node:zlib');
const rows=require('../../screen.json').sort((a,b)=>a.id-b.id);
const base=rows[3],summary=['## Tempo time use','','| Model | ms per move | Time vs control | Extensions | Reached deeper | Pairs better / same / worse |','|---|---:|---:|---:|---:|---:|'];
function stats(row){
 const pair=new Array(16).fill(0);
 let extensions=0,deeper=0,moves=0;
 for(let i=1;i<=32;i++){
  const game=JSON.parse(z.gunzipSync(fs.readFileSync('logs/'+row.id+'-'+i+'.json.gz')));
  assert.equal(game.jobId,i);
  if(game.result==='*')pair[(i-1)>>1]=NaN;
  else pair[(i-1)>>1]+=game.result==='1/2-1/2'?0.5:Number((game.white==='v67')===(game.result==='1-0'));
  for(const m of game.moves)if(m.model==='v67'&&m.legalMoves>1){
   moves++;
   if(m.search?.tempoMs>0){
    extensions++;
    if(m.search.fullRootDepth>m.search.tempoDepth)deeper++;
   }
  }
 }
 return {pair,extensions,deeper,moves};
}
const all=rows.map(stats);
const results=rows.map((r,i)=>{
 const s=all[i],diff=s.pair.map((n,k)=>n-all[3].pair[k]);
 const pairs=[1,0,-1].map(sign=>diff.filter(x=>Math.sign(x)===sign).length);
 const timeChange=100*(r.ms/base.ms-1);
 summary.push('| '+[r.name,r.ms.toFixed(1),timeChange.toFixed(1)+'%',s.extensions+' / '+s.moves,s.deeper,pairs.join(' / ')].join(' | ')+' |');
 return {...r,...s,timeChange,pairs};
});
fs.writeFileSync('tempo.json',JSON.stringify(results,null,2));
fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,summary.join('\n')+'\n');
