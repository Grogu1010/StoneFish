'use strict';
const fs=require('node:fs');
require('./buildBA.cjs');
let src=fs.readFileSync('precision.js','utf8');
function change(a,b){
 if(src.split(a).length!==2)throw Error(a);
 src=src.replace(a,b);
}
// Coefficients from riskBE.cjs. Time allocation only, no move labels.
const model={"w":[-3.6393152531026103,-0.01968079721941344,-0.4879603803857656,-0.0653254031957011,0.22564760630553177,0.0705673217330871,0.013799522627570778,0.06433369444129547,0.2584594883379423,0.036314476502904286,0.06100941203288871,-0.21748344349573326,-0.08672733170455696,0.0545802216381068,0.1782382270405225,0.20925491699387896,0.1294894603085256,-0.026231811561109836,0.2165252825387049],"hi":-2.8540942673664147,"lo":-3.488796226507671};
change('const normalLMR=',`function features(game,staticScore,rootLen,rootHint,rootInCheck){
 const side=game.side, counts=new Array(7).fill(0);
 let balance=0,advanced=0;
 for(let i=0;i<64;i++){
  const p=game.boardState[i],t=Math.abs(p);
  if(!p)continue;
  counts[t]++;
  balance+=Math.sign(p)*side*[0,100,320,335,505,975,0][t];
  if(t===1 && (p>0?i>>3:7-(i>>3))>=5)advanced++;
 }
 const clip=x=>Math.max(-2,Math.min(2,x));
 return [1,clip(staticScore/200),Math.min(3,Math.abs(staticScore)/200),
  clip(balance/200),Math.min(3,Math.abs(staticScore-balance)/150),
  clip((rootLen-25)/15),+(rootLen<=8),Math.min(2,rootHint/12),+(rootHint===0),
  +rootInCheck,+(game.halfmove===0),Math.min(2,game.halfmove/12),counts[1]/8,
  (counts[2]+counts[3])/4,counts[4]/2,counts[5],Math.min(2,advanced),
  +(counts[2]+counts[3]+counts[4]+counts[5]===0),+(counts[5]===0 && counts[4]>0)];
}

    const riskWeights=${JSON.stringify(model.w)};
    const normalLMR=`);
const hint='const rootHint = adaptive ? (W.rootDepthHint?.() ?? 0) : 0;';
change(hint,'');
change('const pace=0.43;',`${hint}
      const riskScore=natural ? features(game,staticScore,rootLen,rootHint,rootInCheck)
        .reduce((sum,v,i)=>sum+v*riskWeights[i],0) : 0;
      // Keep promotion races and extreme scores on their existing budgets.
      const riskFactor=!natural || race || Math.abs(staticScore)>450 ? 1 :
        riskScore>=${model.hi} ? 1.32 :
        riskScore<${model.lo} && !rootInCheck && !recurring ? 0.75 : 0.96;
      const pace=0.43*riskFactor;`);
change('startingDepth, recovery, refutation, runner,','startingDepth, recovery, refutation, runner, riskScore, riskFactor,');
src=src.replaceAll('ultra-v67-ba-precision','ultra-v67-be-sentinel').replace('v6.7 BA precision','v6.7 BE Sentinel');
fs.writeFileSync('v6_7.js',src);
