'use strict';
const fs=require('node:fs');
const results=[];
function score(g){
 if(g.result==='1/2-1/2')return .5;
 if(!['1-0','0-1'].includes(g.result))throw Error('Incomplete game');
 return Number((g.result==='1-0')===(g.white==='v67'));
}
for(let i=1;i<=100;i++){
 const [a,b]=['precision','games'].map(dir=>JSON.parse(fs.readFileSync(dir+'/game-'+i+'.json')));
 for(const key of ['startFen','openingIndex','jobId','white','black'])
   if(a[key]!==b[key])throw Error('Unmatched '+key+' in '+i);
 if(a.jobId!==i||a.openingIndex!==3100+Math.floor((i-1)/2))throw Error('Unexpected id');
 results.push({opening:a.openingIndex,white:a.white,precision:score(a),sentinel:score(b),fen:a.startFen});
}
const diffs=[];
for(let i=0;i<100;i+=2){
 const a=results[i],b=results[i+1];
 if(a.fen!==b.fen||a.white===b.white)throw Error('Broken pair');
 diffs.push(a.sentinel+b.sentinel-a.precision-b.precision);
}
const count=xs=>[xs.filter(n=>n>0).length,xs.filter(n=>n===0).length,xs.filter(n=>n<0).length];
console.log('Matched',JSON.stringify({pairs:count(diffs),games:count(results.map(r=>r.sentinel-r.precision)),gain:diffs.reduce((a,b)=>a+b,0),unique:new Set(results.map(r=>r.fen)).size}));
fs.writeFileSync('pairs.json',JSON.stringify({results,diffs},null,2));

// Treat both colours as one unit. Enumerate the null distribution of
// the total paired score by swapping the two builds within each pair.
let dist=new Map([[0,1]]);
const starts=new Map();
diffs.forEach((d,i)=>{
 const fen=results[2*i].fen;
 starts.set(fen,(starts.get(fen)||0)+d);
});
console.log('Matched distinct starts',count([...starts.values()]));
for(const d of starts.values()){
 const next=new Map();
 for(const [s,p] of dist)for(const x of [s-d,s+d])next.set(x,(next.get(x)||0)+p/2);
 dist=next;
}
const observed=diffs.reduce((s,d)=>s+d,0);
let p=0;
for(const [s,prob] of dist)if(Math.abs(s)>=Math.abs(observed))p+=prob;
console.log('Matched two-sided sign-flip p',p);
