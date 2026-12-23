'use strict';
const fs=require('node:fs');
const dir='out',history=[];
if(fs.existsSync(dir))for(const name of fs.readdirSync(dir)){
  const file=dir+'/'+name+'/score.json';
  if(fs.existsSync(file))history.push(JSON.parse(fs.readFileSync(file)));
}
history.sort((a,b)=>a.round-b.round);
const sum=k=>history.reduce((a,x)=>a+x[k],0);
const lines=['# Stonefish v7 overnight results','','Only completed 100-game sets are included. Scores come from different openings and different model generations.','','|Round|Opening seed|Wins|Draws|Losses|Points|ms/move|','|---|---|---|---|---|---|---|'];
for(const x of history)lines.push('|'+[x.round,x.seed,x.wins,x.draws,x.losses,x.score,Math.round(x.v7.ms)].join('|')+'|');
lines.push('','Total across builds = '+sum('wins')+' wins, '+sum('draws')+' draws, '+sum('losses')+' losses.');
console.log('OVERNIGHT',JSON.stringify({rounds:history.length,wins:sum('wins'),draws:sum('draws'),losses:sum('losses')}));
console.log(lines.join('\n'));fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,lines.join('\n')+'\n');
fs.writeFileSync('history.json',JSON.stringify(history,null,2));
