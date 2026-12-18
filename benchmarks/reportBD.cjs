const fs=require('node:fs');
const rows=Array.from({length:16},(_,i)=>JSON.parse(fs.readFileSync('sample-'+i+'.json'))).flat();
if(rows.length<25)throw Error('Insufficient positions '+rows.length);
const mean=f=>rows.reduce((a,r)=>a+f(r),0)/rows.length;
console.log('Sample',rows.length,mean(r=>r.depth));
for(const name of ['precision','relay','shield','bridge']){
 const stats={name,depth:mean(r=>r.results[name].depth),ms:mean(r=>(r.results[name].warm+r.results[name].ms)/3),
 scoreGap:mean(r=>Math.min(300,Math.abs(r.score-r.results[name].score))),changedDrop:rows.filter(r=>r.drop&&r.results[name].move!==r.move).length,
 stableAgreement:rows.filter(r=>!r.drop&&r.results[name].move===r.move).length,
 drops:rows.filter(r=>r.drop).length};
 console.log('Result',JSON.stringify(stats));
}
