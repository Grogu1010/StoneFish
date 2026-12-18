'use strict';
const fs=require('node:fs');
const starts=new Map();
for(let i=1;i<=100;i++){
 const g=JSON.parse(fs.readFileSync('game-'+i+'.json'));
 if(g.jobId!==i || g.openingIndex!==3200+((i-1)>>1) ||
   !['1-0','0-1','1/2-1/2'].includes(g.result))throw Error('Game incomplete');
 const result=g.result==='1/2-1/2' ? 0 : (g.result==='1-0')===(g.white==='v67') ? 1 : -1;
 starts.set(g.startFen,(starts.get(g.startFen)||0)+result);
}
const diffs=[...starts.values()];
let dist=new Map([[0,1]]);
for(const d of diffs){
 const next=new Map();
 for(const [s,p] of dist)for(const x of [s-d,s+d])next.set(x,(next.get(x)||0)+p/2);
 dist=next;
}
const observed=diffs.reduce((s,d)=>s+d,0);
let p=0;
for(const [s,prob] of dist)if(Math.abs(s)>=Math.abs(observed))p+=prob;
console.log('Matched distinct opening results',JSON.stringify({won:diffs.filter(n=>n>0).length,tied:diffs.filter(n=>n===0).length,lost:diffs.filter(n=>n<0).length,p}));
