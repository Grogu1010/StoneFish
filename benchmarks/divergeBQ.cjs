'use strict';
const fs=require('node:fs');
const load=(dir,i)=>JSON.parse(fs.readFileSync(dir+'/game-'+i+'.json'));
const score=g=>g.result==='1/2-1/2' ? .5 : Number((g.white==='v67')===(g.result==='1-0'));
for(const key of ['hold','counter']){
 const groups={};
 for(let i=1;i<=100;i++){
  const a=load('select',i),b=load(key,i);
  if(a.startFen!==b.startFen||a.white!==b.white||a.black!==b.black)throw Error('Invalid comparison');
  const ix=a.moves.findIndex((m,j)=>m.move!==b.moves[j]?.move);
  const m=a.moves[ix],t=b.moves[ix];
  if(m&&t&&m.fen!==t.fen)throw Error('Different position');
  const group=!m||!t?'same':m.model==='v66'?'baseline first':m.ply<=20?'early':m.ply<=60?'middle':'late';
  const r=groups[group]??={n:0,better:0,worse:0,gain:0};
  const delta=score(b)-score(a);
  r.n++;r.better+=Number(delta>0);r.worse+=Number(delta<0);r.gain+=delta;
 }
 console.log('Divergence',key,JSON.stringify(groups));
}