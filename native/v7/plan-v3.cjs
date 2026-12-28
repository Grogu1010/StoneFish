'use strict';
const assert=require('node:assert/strict'), fs=require('node:fs');
// Gravity I 587631bfc13b42b43fcb89fdb0c822ecf4c54d77. Reporting only.
const baseline=[[90001,"white","white"],[90002,"white","black"],[90003,"white","draw"],[90004,"white","white"],[90005,"white","white"],[90006,"white","white"],[90007,"white","white"],[90008,"white","white"],[90009,"white","white"],[90010,"white","white"],[90011,"white","draw"],[90012,"white","white"],[90013,"white","black"],[90014,"white","white"],[90015,"white","white"],[90016,"white","white"],[90017,"white","white"],[90018,"white","white"],[90019,"white","white"],[90020,"white","white"],[90021,"white","white"],[90022,"white","black"],[90023,"white","white"],[90024,"white","white"],[90025,"white","black"],[90026,"white","white"],[90027,"white","white"],[90028,"white","black"],[90029,"white","black"],[90030,"white","white"],[90031,"white","white"],[90032,"white","white"],[90033,"white","white"],[90034,"white","white"],[90035,"white","black"],[90036,"white","white"],[90037,"white","white"],[90038,"white","white"],[90039,"white","white"],[90040,"white","white"],[90041,"white","white"],[90042,"white","white"],[90043,"white","white"],[90044,"white","draw"],[90045,"white","draw"],[90046,"white","white"],[90047,"white","draw"],[90048,"white","white"],[90049,"white","white"],[90050,"white","white"],[90001,"black","black"],[90002,"black","black"],[90003,"black","black"],[90004,"black","black"],[90005,"black","black"],[90006,"black","black"],[90007,"black","black"],[90008,"black","draw"],[90009,"black","black"],[90010,"black","black"],[90011,"black","draw"],[90012,"black","black"],[90013,"black","black"],[90014,"black","black"],[90015,"black","black"],[90016,"black","white"],[90017,"black","black"],[90018,"black","black"],[90019,"black","black"],[90020,"black","black"],[90021,"black","black"],[90022,"black","black"],[90023,"black","draw"],[90024,"black","black"],[90025,"black","black"],[90026,"black","black"],[90027,"black","white"],[90028,"black","black"],[90029,"black","black"],[90030,"black","black"],[90031,"black","white"],[90032,"black","black"],[90033,"black","white"],[90034,"black","white"],[90035,"black","black"],[90036,"black","black"],[90037,"black","black"],[90038,"black","black"],[90039,"black","draw"],[90040,"black","draw"],[90041,"black","white"],[90042,"black","black"],[90043,"black","white"],[90044,"black","black"],[90045,"black","black"],[90046,"black","black"],[90047,"black","black"],[90048,"black","black"],[90049,"black","draw"],[90050,"black","white"]];
function compare(rows){
  assert.equal(rows.length,100);
  assert.equal(new Set(rows.map(x=>x.i)).size,100);
  let gained=0,lost=0,kept=0,points=0;
  for(const x of rows){
    const [opening,side,old]=baseline[x.i];
    assert.equal(x.openingIndex,opening);
    assert.equal(x.side,side);
    assert(['white','black','draw'].includes(x.outcome));
    const won=x.outcome===side;
    if(old===side)won?kept++:lost++;
    else if(won)gained++;
    points+=won?1:x.outcome==='draw'?.5:0;
  }
  return {gained,lost,kept,net:gained-lost,points};
}
if(process.argv[2]==='test'){
  const eligible=require('./parallel.cjs').eligible;
  const args=[4,-160,-180,-165,2399999,21];
  assert(eligible(...args));
  for(const [k,val] of [[0,1],[1,null],[1,-124],[2,-110],[3,-150],[3,-821],[4,2400000],[5,22]]){
    const copy=args.slice();copy[k]=val;assert(!eligible(...copy));
  }
  const rows=baseline.map(([openingIndex,side,outcome],i)=>({i,openingIndex,side,outcome}));
  assert.deepEqual(compare(rows),{gained:0,lost:0,kept:74,net:0,points:79.5});
  rows.find(x=>x.side!==x.outcome&&x.side==='white').outcome='white';
  assert.equal(compare(rows).net,1);
  assert.throws(()=>compare(rows.slice(1)));
  assert.throws(()=>compare([...rows.slice(1),rows[1]]));
}else if(process.argv[2]==='report'){
  const rows=Array.from({length:16},(_,i)=>fs.readFileSync('plan-v67-6-'+i+'.jsonl','utf8').trim().split('\n').map(JSON.parse)).flat();
  const delta=compare(rows);
  const [result]=JSON.parse(fs.readFileSync('summary-v67.json','utf8'));
  assert.equal(result.wins,74+delta.net);
  const strict=result.accepted && delta.gained>=8 && delta.lost===0;
  Object.assign(result,{strengthAndSpeed:result.accepted,accepted:strict,...delta});
  fs.writeFileSync('summary-v67.json',JSON.stringify([result],null,2));
  const better=delta.net>0 && delta.points>=79.5 && result.timeRatio>0 && result.timeRatio<=6;
  const line='Gravity I comparison — '+delta.kept+' wins retained, '+delta.gained+' gained, '+delta.lost+' lost. Improved within time limit: '+better+'. Strict target met: '+strict;
  console.log(line);
  if(process.env.GITHUB_STEP_SUMMARY)fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,'\n'+line+'\n');
}else throw Error('Use test or report');
