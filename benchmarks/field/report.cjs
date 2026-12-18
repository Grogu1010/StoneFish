'use strict';
const fs=require('node:fs');
const [mode,key,list,phase='test']=process.argv.slice(2);
const write=(p,v)=>fs.writeFileSync(p,JSON.stringify(v,null,2));
const model=require('../../field/models.json'),board=require('../../field/schedule.json')[phase];
function compare(a,b){return Number(b.pass)-Number(a.pass)||b.points-a.points||b.speed-a.speed||a.id-b.id}
function show(title,data){
 const lines=['# '+title,'','| Model | W / D / L | Incomplete | Points | Mean ms / v6.6 | Speed | Pass |','|---|---:|---:|---:|---:|---:|---|'];
 for(const r of data.sort(compare)){
  console.log('Score',JSON.stringify(r));
  lines.push('| '+[r.id+' '+r.name,[r.w,r.d,r.l].join(' / '),r.u,r.points,r.ms.toFixed(1)+' / '+r.base.toFixed(1),r.speed.toFixed(3)+'×',r.pass?'Yes':'No'].join(' | ')+' |');
 }
 fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,lines.join('\n')+'\n');
}
function score(id,rows){
 const entry=model[id-1],games=rows.filter(r=>r.id===id).sort((a,b)=>a.jobId-b.jobId);
 if(games.length!==100)throw Error('Wrong count for '+id);
 let w=0,d=0,l=0,u=0;
 const t=[[0,0],[0,0]];
 for(const [i,r] of games.entries()){
  const pair=i>>1,white=(i%2+pair)%2?'v66':'v67';
  if(r.name!==entry.name||r.phase!==phase||r.jobId!==i+1||r.openingIndex!==board[pair].openingIndex||
    r.fen!==board[pair].fen||r.white!==white)throw Error('Invalid pair '+id+'/'+i);
  if(r.result==='*')u++;
  else if(r.result==='1/2-1/2')d++;
  else if(!['1-0','0-1'].includes(r.result))throw Error('Invalid outcome');
  else if((r.result==='1-0')===(white==='v67'))w++;
  else l++;
  for(let k=0;k<2;k++)for(let h=0;h<2;h++){
   const x=r.times[k][h];
   if(!Number.isSafeInteger(x)||x<0)throw Error('Bad timing');
   t[k][h]+=x;
  }
 }
 const [base,ms]=t.map(([n,v])=>v/(100*n)),speed=base/ms,points=w+d/2;
 if(!Number.isFinite(speed)||ms<=0||base<=0)throw Error('No valid timing');
 const pass=u===0&&points>=50&&t[0][1]*t[1][0]>=3*t[1][1]*t[0][0];
 return {id,name:entry.name,w,d,l,u,points,ms,base,speed,pass};
}
if(mode==='batch'){
 const lines=fs.readdirSync('logs').filter(f=>f.endsWith('.jsonl')).flatMap(f=>fs.readFileSync('logs/'+f,'utf8').trim().split('\n').map(x=>JSON.parse(x)));
 const ids=list.split(',').map(Number);
 if(lines.length!==ids.length*100)throw Error('Unexpected records');
 const data=ids.map(id=>score(id,lines));
 show(phase==='confirm'?'Independent confirmation':'Batch '+key,data);
 write('results-'+key+'.json',data);
 const best=data[0];
 fs.appendFileSync(process.env.GITHUB_OUTPUT,'tag='+best.name+'-'+best.points+'pts-'+best.speed.toFixed(3)+'x-'+(best.pass?'pass':'miss')+'\n');
}else{
 const data=fs.readdirSync('scores').filter(f=>f.endsWith('.json')).flatMap(f=>JSON.parse(fs.readFileSync('scores/'+f)));
 if(data.length!==50||new Set(data.map(r=>r.id)).size!==50||data.some(r=>model[r.id-1].name!==r.name))throw Error('Incomplete field');
 show('All 50 candidates',data);
 write('leaderboard.json',data);
 fs.appendFileSync(process.env.GITHUB_OUTPUT,'winner='+(data[0].pass?data[0].id:'')+'\n');
}
