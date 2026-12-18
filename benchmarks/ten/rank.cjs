'use strict';
const fs=require('node:fs');
const list=fs.readdirSync('scores');
const rows=list.filter(f=>f.endsWith('.json')).flatMap(f=>JSON.parse(fs.readFileSync('scores/'+f)));
const metrics=list.filter(f=>f.endsWith('.txt')).map(f=>JSON.parse(fs.readFileSync('scores/'+f)));
if(rows.length!==10||metrics.length!==10||new Set(rows.map(x=>x.id)).size!==10)throw Error('Missing models');
const name=id=>require('../../field/models.json')[id-1].name;
for(const r of rows){
 r.bishop=metrics.find(x=>x.id===r.id);
 if(name(r.id)!==r.name||r.bishop?.name!==r.name||r.w+r.d+r.l+r.u!==100)throw Error('Mismatched records');
}
rows.sort((a,b)=>Number(b.pass)-Number(a.pass)||b.points-a.points||b.speed-a.speed||a.id-b.id);
const lines=['# Development and bishop trials','','| Candidate | W/D/L | Points | Speed | Direct trades | Linked after trade | Linked and active | Reach | King pressure |','|---|---|---:|---:|---:|---:|---:|---:|---:|'];
for(const r of rows){
 const b=r.bishop;
 lines.push('| '+[r.name,[r.w,r.d,r.l].join('/'),r.points,r.speed.toFixed(3)+'×',b.directTrades,b.chainGames,b.activeChain,b.meanReach,(100*b.kingRate).toFixed(1)+'%'].join(' | ')+' |');
 console.log('Result',JSON.stringify(r));
}
fs.writeFileSync('standings.json',JSON.stringify(rows,null,2));
fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,lines.join('\n'));
fs.appendFileSync(process.env.GITHUB_OUTPUT,'winner='+(rows[0].pass?rows[0].id:'')+'\n');
