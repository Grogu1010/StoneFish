const fs=require('node:fs');
const all=Array.from({length:4},(_,i)=>JSON.parse(fs.readFileSync('table-'+i+'.json')).slice(1)).flat();
const rows=all.filter(r=>Object.values(r.data).every(s=>s.depth===r.depth));
console.log('Coverage',rows.length,all.length);
if(rows.length<30)throw Error('Too few matched roots');
for(const size of [2,4,8,16]){
 const sum=f=>rows.reduce((a,r)=>a+f(r.data[size]),0);
 const ms=sum(s=>s.ms),nodes=sum(s=>s.nodes);
 console.log('Cache',JSON.stringify({size,ms,nodes,nps:1000*nodes/ms,agree:rows.filter(r=>r.data[size].move===r.data[4].move).length,quicker:rows.filter(r=>r.data[size].ms<r.data[4].ms).length}));
}
