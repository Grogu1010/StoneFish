'use strict';
const fs = require('node:fs');
const examples = Array.from({length:16},(_,i)=>JSON.parse(fs.readFileSync('trace-'+i+'.json'))).flat();
const train=examples.filter(r=>r.opening%5<3);
const tune=examples.filter(r=>r.opening%5===3);
const test=examples.filter(r=>r.opening%5===4);
if(new Set(examples.map(r=>r.opening)).size!==100)throw Error('Missing trace openings');
const rows=train.flatMap(r=>r.trace.map(t=>({
 x:t.features, weight:1/Math.sqrt(r.trace.length),
 // Avoid treating every change of move as a blunder. Weight consequential
 // reversals more heavily, with a small cost for changing a near tie.
 y:t.same?0:0.12+0.88*Math.max(0,Math.min(1,t.cost/100))
})));
const w=new Float64Array(24);
w[0]=-2;
const dot=x=>x.reduce((s,v,i)=>s+v*w[i],0);
const mass=rows.reduce((s,r)=>s+r.weight,0);
for(let epoch=0;epoch<450;epoch++){
 const grad=new Float64Array(w.length);
 for(const {x,y,weight} of rows){
  const residual=weight*(y-1/(1+Math.exp(-dot(x))));
  for(let i=0;i<w.length;i++)grad[i]+=residual*x[i];
 }
 for(let i=0;i<w.length;i++)w[i]+=1.6*(grad[i]/mass-(i?0.001*w[i]:0));
}
const weights=Array.from(w);
function simulate(set,limit){
 let ms=0,saved=0,exits=0,changes=0,bad=0,cost=0;
 for(const r of set){
  ms+=r.ms;
  const t=r.trace.find(t=>eligible(t.features,t.ms,t.score,weights,limit));
  if(!t)continue;
  exits++;saved+=Math.max(0,r.ms-t.ms);changes+=Number(!t.same);
  bad+=Number(t.cost>=100);
  cost+=Math.max(0,Math.min(300,t.cost));
 }
 return {n:set.length,exits,changes,bad,cost:cost/set.length,estimatedSpeed:ms/(ms-saved),limit};
}
function eligible(x,ms,score,weights,limit){
 // Only accept a completed search. Guard king exposure, promotion races,
 // checks, and lines that recently failed their aspiration bounds.
 const minDepth=x[11]||x[10]?17:x[8]||x[9]?15:13;
 if(x[1]*20<minDepth||x[2]*8<3||x[3]>.4||ms<65||x[20]||x[8]||x[11]||Math.abs(score)>28000)return false;
 return x.reduce((s,v,i)=>s+v*weights[i],0)<=limit;
}
const trials=Array.from({length:35},(_,i)=>simulate(tune,-6+i*.15));
function choose(maxCost,maxBad){
 const chosen=trials.filter(r=>r.cost<=maxCost && r.bad<=maxBad).at(-1);
 if(!chosen)return -10;
 return chosen.limit;
}
const safe=choose(1,1),fast=choose(2.5,3);
const report={openings:100,positions:examples.length,iterations:rows.length,safe:simulate(test,safe),fast:simulate(test,fast)};
console.log('Depth validation',JSON.stringify(report));
fs.writeFileSync('policy.json',JSON.stringify({weights,safe,fast,report,trials}));
const source=fs.readFileSync('models/dev/v6_7_c.js','utf8');
for(const [name,limit] of Object.entries({safe,fast})){
 const inject=require('./instrumentD.cjs');
 const body=`if (depth>unstableUntil && !unsettled && !rootInCheck && !race &&
                !(prior && (bestMove & 63) === prior.to && ((bestMove >>> 6) & 63) === prior.from) && !recoveredMove && !replyFailures &&
                eligible(features,elapsedMs,prevScore,weights,${limit})) {
              learnedExit=convergenceExit=true;
              break;
            }`;
 const code=inject(source,body)
  .replace('const M_BOARD =',eligible.toString()+'\n  const weights = '+JSON.stringify(weights)+';\n  const M_BOARD =')
  .replace('let convergenceExit = false;', 'let learnedExit = false, convergenceExit = false;')
  .replace('convergenceExit, race,','convergenceExit, learnedExit, race,')
  .replaceAll('ultra-v67-measured','ultra-v67-d-'+name)
  .replace('v6.7 C measured','v6.7 D '+name);
 if(!code.includes('const weights =')||!code.includes('let learnedExit'))throw Error('Missing injection');
 new (require('node:vm').Script)(code);
 fs.writeFileSync(name+'.js',code);
}
