'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict');
const models=require('../../field/models.json');
const originals=[1,4].map(id=>fs.readFileSync('field/'+id+'.js','utf8'));
function candidate(id,name,policy){
 let code=originals[id===3?1:0];
 function edit(a,b){assert.equal(code.split(a).length,2,a);code=code.replace(a,b)}
 edit('function mobility(b,s,side){','function mobility(b,s,side,vacated=-1){');
 edit('const p=b[8*r+f]*side;', 'const p=8*r+f===vacated?0:b[8*r+f]*side;');
 edit('const copy=b.slice();copy[from]=0;copy[to]=side*3;', '');
 edit('mobility(copy,to,side)','mobility(b,to,side,from)');
 // With no separate full plan, the existing fallbacks use 1.6's review and draw rules.
 edit("const armxPlan = typeof scope.armx15FullPlanSearch === 'function'", "const armxPlan = !scope.ARMX_1_6 && typeof scope.armx15FullPlanSearch === 'function'");
 if(policy){
  edit('let lastFullDepth = 0;', 'let lastFullDepth = 0, armxSaved=false, armxSpent=0;');
  edit('const budget=extraEffort*',`// Assess instability only after a complete root sweep. Never trust an interrupted pass.
    const armxEligible=natural && full && !race && !critical && !recurring && !largeEdge &&
      !rootInCheck && !recovery && game.halfmove<85 && Math.abs(prevScore)<230;
    const armxSwing=Math.abs(prevScore-prevPrevScore);
    const armxDifficult=armxEligible && (retried || armxSwing>=32 ||
      (bestMove!==prevBestMove && secondBestGap<=25));
    if(armxDifficult && !armxSpent && lastFullDepth<=17 && elapsed>=fullMaxTimeMs*0.40){
      armxSpent=Math.min(115,0.19*fullMaxTimeMs);
      fullMaxTimeMs+=armxSpent;
      maxTimeMs=fullMaxTimeMs;
      searchDeadline=startTime+maxTimeMs;
      unstableUntil=Math.max(unstableUntil,lastFullDepth+1);
    }
    const budget=extraEffort*`);
  edit('if(settled && defendReady',`if(armxEligible && !armxSpent && !sharp && !danger && !exposed && !contested &&
       !ending && !verifyLead && !unsettled && !retried && !replyFailures && defendReady &&
       lastFullDepth>=14 && completedRootRun>=4 && secondBestGap>=65 && armxSwing<=10 &&
       prevScore>=-35 && prevScore!==-contempt && bestMove===prevBestMove &&
       memI32[rootMoveBase]===bestMove && elapsed>=budget*0.40 && elapsed+forecastMs>budget){
      armxSaved=stableExit=convergenceExit=true;
      break;
    }
    if(settled && defendReady`);
  edit('delta = Math.max(aspMin, Math.min(aspMax, osc + aspPad));',`delta = Math.max(aspMin, Math.min(aspMax, osc + aspPad));
      if(natural && !race && !rootInCheck && depth>=10 && !ending){
        if(!sharp && completedRootRun>=3 && osc<=10 && !unsettled && !retried)
          delta=Math.min(delta,26+osc);
        else if(osc>=40 || retried)delta=Math.max(delta,Math.min(160,osc+65));
      }`);
  edit('strategyChanges, extraEffort,','strategyChanges, armxSaved, armxSpent, extraEffort,');
 }
 const binary=Buffer.from(code.match(/__WASM_B64_START__ \*\/ '([^']+)'/)[1],'base64');
 const checks=require('../ten/check.cjs')(code,binary,false);
 const original=models[id===3?3:0];
 fs.writeFileSync('field/'+id+'.js',code);
 console.log('Checked',name,JSON.stringify(checks));
 return {...original,id,name,description:policy?'Live score and root stability control':'Single planner',checks};
}
const built=[candidate(1,'Stream',false),candidate(2,'Pulse',true),candidate(3,'CentrePulse',true)];
fs.writeFileSync('field/models.json',JSON.stringify(built,null,2));
