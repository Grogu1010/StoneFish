const fs=require('node:fs');
const sets=Array.from({length:4},(_,i)=>JSON.parse(fs.readFileSync('table-'+i+'.json')).slice(1)).flat();
const all=sets.flatMap(r=>r.data[4].slice(1).map((b,i)=>({depth:r.depth,a:r.data[2][i+1],b})));
const rows=all.filter(r=>r.a.depth===r.depth&&r.b.depth===r.depth);
if(rows.length<80)throw Error('Insufficient equal-depth turns');
console.log('Coverage',rows.length,all.length);
for(const k of ['a','b']){
 const sum=f=>rows.reduce((a,r)=>a+f(r[k]),0);
 const ms=sum(s=>s.ms),nodes=sum(s=>s.nodes);
 console.log('Cache',JSON.stringify({size:k==='a'?2:4,ms,nodes,nps:1000*nodes/ms,agree:rows.filter(r=>r.a.move===r.b.move).length,quicker:rows.filter(r=>r[k].ms<r[k==='a'?'b':'a'].ms).length}));
}
