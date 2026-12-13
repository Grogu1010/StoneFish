'use strict';
const fs=require('node:fs');
const original=fs.readFileSync('models/dev/v6_7_j_sprint.js','utf8');
fs.writeFileSync('sprint.js',original);
for(const name of ['raceguard','shield']){
 let code=original;
 function edit(a,b){
  if(code.split(a).length!==2)throw Error('Anchor '+a);
  code=code.replace(a,b);
 }
 // A material windfall can be temporary if a pawn has a clear promotion route.
 edit('const race = natural && (queensAndPawns || advancedPawn) && Math.abs(staticScore) < 450;',
 `const runner = natural && advancedPawn && game.boardState.some((p,sq)=>{
        if(Math.abs(p)!==1)return false;
        const rank=p>0?sq>>3:7-(sq>>3);
        if(rank<5)return false;
        for(let t=sq+8*p;t>=0&&t<64;t+=8*p)if(game.boardState[t])return false;
        return rank===6 || (p!==game.side && staticScore>0) || Math.abs(staticScore)<700;
      });
      const race = runner || (natural && queensAndPawns && Math.abs(staticScore)<450);`);
 edit('const fullMaxTimeMs =','let recovery=false;\n      let fullMaxTimeMs =');
 edit('startingDepth, stableExit,','startingDepth, recovery, runner, stableExit,');
 // Restore the discounted allowance once a supposedly decisive root
 // proves close. Preserve the normal hard node safeguard.
 edit('if(natural && depth >= 10 && (iterBestScore <= alpha ||',`if(natural && !recovery && depth>=10 && largeEdge && !race &&
             Math.abs(iterBestScore)<260 && Math.abs(iterBestScore-staticScore)>300){
            recovery=true;
            fullMaxTimeMs=Math.max(fullMaxTimeMs,baseTimeMs*0.46);
            maxTimeMs=fullMaxTimeMs;
            searchDeadline=startTime+maxTimeMs;
            unstableUntil=Math.max(unstableUntil,depth+2);
          }
          if(natural && depth >= 10 && (iterBestScore <= alpha ||`);
 // Require a completed verification before cutting a close contested search short.
 edit('lastFullDepth>=minDepth-1 && completedRootRun>=2 &&',
      'lastFullDepth>=minDepth-1 && completedRootRun>=2 && (!contested || Math.abs(prevScore)>175 || lastFullDepth>=16) &&');
 edit('if (leaderScore > -INF) {','if (leaderScore > -INF && W.getNodeCount()<limit && performance.now()<searchDeadline) {');
 edit('if (rivalScore <= -INF) break;', 'if (rivalScore <= -INF || W.getNodeCount()>=limit || performance.now()>=searchDeadline) break;');
 // Switch to the less aggressive H late-move reductions when promotion
 // or a tactical collapse is plausible. Both tables are generated once.
 edit('function search(game, options = {}) {',`const normalLMR=memU8.slice(M_LMR_TABLE,M_LMR_TABLE+2048);
    const carefulLMR=normalLMR.slice();
    for(let d=1;d<32;d++)for(let i=1;i<64;i++)
      carefulLMR[(d<<6)|i]=(0.85+Math.log(d)*Math.log(i)/1.92)|0;
    function search(game, options = {}) {`);
 edit('const recurring=natural',`const critical=runner;
      memU8.set(critical?carefulLMR:normalLMR,M_LMR_TABLE);
      const recurring=natural`);
 edit('const allowance=natural ? (race?0.75:', 'const allowance=natural ? (critical?1:race?0.75:');
 edit('const verifyLead = (contested', 'const verifyLead = (critical && lastFullDepth<23) || (contested');
 edit('(!race || lastFullDepth>=21)', '(!critical && (!race || lastFullDepth>=21))');
 edit('const settled=natural && full', 'const settled=natural && !critical && full');
 // A close, negative evaluation is where Sprint repeatedly stopped
 // after only two stable sweeps. Require a deeper check before stopping.
 edit('lastFullDepth>=minDepth-1 && completedRootRun>=2 &&',
      'lastFullDepth>=minDepth-1 && completedRootRun>=2 && (!(prevScore<0 && prevScore>-180) || (lastFullDepth>=17 && completedRootRun>=4)) &&');
 if(name==='shield'){
  edit('const floor=prevScore-(contested?14:20);','const floor=prevScore-(contested?10:15);');
  edit('const bound=W.evalCandidate(0,depth,-floor,1-floor,cap);','const bound=W.evalCandidate(0,depth+(contested && depth+2<=targetDepth?1:0),-floor,1-floor,cap);');
  edit('verifiedLeaderDepth=depth+1;', 'verifiedLeaderDepth=depth+(contested && depth+2<=targetDepth?2:1);');
  edit('rootInCheck?0.55:exposed?0.61:0.48','rootInCheck?0.55:exposed?0.65:contested?0.57:0.48');
 }
 code=code.replaceAll('ultra-v67-j-sprint','ultra-v67-m-'+name).replace('v6.7 J sprint','v6.7 M '+name);
 fs.writeFileSync(name+'.js',code);
}
