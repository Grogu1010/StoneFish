'use strict';
const fs=require('node:fs');
for(const folder of ['deep','.']){
 const rows={behind:[0,0,0],other:[0,0,0]},reasons={},policy={};
 for(let i=1;i<=100;i++){
  const read=dir=>JSON.parse(fs.readFileSync(dir+'/game-'+i+'.json'));
  const g=read(folder),control=read('deep');
  const pair=control.moves.filter(m=>m.ply>=20).slice(0,2);
  const behind=pair.length===2&&pair.every(m=>m.legalMoves>1&&Number.isFinite(m.playerWhiteScore)&&
    m.playerWhiteScore*(control.white==='v67'?1:-1)<-100);
  rows[behind?'behind':'other'][g.result==='1/2-1/2'?1:(g.result==='1-0')===(g.white==='v67')?0:2]++;
  reasons[g.reason]=(reasons[g.reason]||0)+1;
  for(const m of g.moves)if(m.model==='v67'&&m.legalMoves>1){
   const k=m.search.drawPolicy;
   policy[k]=(policy[k]||0)+1;
  }
 }
 console.log('Defense',folder,JSON.stringify({rows,reasons,policy}));
}
