'use strict';
const fs=require('node:fs');
const results=[];
function score(g){
 if(g.result==='1/2-1/2')return .5;
 if(!['1-0','0-1'].includes(g.result))throw Error('Incomplete game');
 return Number((g.result==='1-0')===(g.white==='v67'));
}
for(let i=1;i<=100;i++){
 const [a,b]=['atlas','games'].map(dir=>JSON.parse(fs.readFileSync(dir+'/game-'+i+'.json')));
 for(const key of ['startFen','openingIndex','jobId','white','black'])
   if(a[key]!==b[key])throw Error('Unmatched '+key+' in '+i);
 if(a.jobId!==i||a.openingIndex!==3000+Math.floor((i-1)/2))throw Error('Unexpected id');
 results.push({opening:a.openingIndex,white:a.white,atlas:score(a),shield:score(b),fen:a.startFen});
}
const diffs=[];
for(let i=0;i<100;i+=2){
 const a=results[i],b=results[i+1];
 if(a.fen!==b.fen||a.white===b.white)throw Error('Broken pair');
 diffs.push(a.shield+b.shield-a.atlas-b.atlas);
}
const count=xs=>[xs.filter(n=>n>0).length,xs.filter(n=>n===0).length,xs.filter(n=>n<0).length];
console.log('Matched',JSON.stringify({pairs:count(diffs),games:count(results.map(r=>r.shield-r.atlas)),gain:diffs.reduce((a,b)=>a+b,0),unique:new Set(results.map(r=>r.fen)).size}));
fs.writeFileSync('pairs.json',JSON.stringify({results,diffs},null,2));
