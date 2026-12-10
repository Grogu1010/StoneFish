'use strict';
// Wrapper experiment on the exact screened CloseProof artifact.
// Contempt is root-oriented: positive values make draws less attractive.
const fs=require('node:fs');
const path=require('node:path');
function drawPressure(base, score, game) {
  // Never increase draw avoidance when the static assessment is unfavorable.
  if (score < -15 || base <= 0) return base;
  let repeated=0;
  const counts=game.positionCounts;
  if(counts && typeof game.fastPositionKey==='function') {
    if((counts.get(game.fastPositionKey())||0)>=2) repeated=1;
    const history=game.historyStack||[];
    const limit=Math.min(8,Math.max(0,game.halfmove||0),history.length);
    for(let i=history.length-limit;i<history.length;i++){
      const key=history[i].repKey;
      if(key && (counts.get(key)||0)>=2) repeated++;
    }
  }
  // Reward alternatives through normal live search; never prohibit a move.
  const favorable=score>=100?Math.min(90,35+Math.floor(score/5)):base;
  const pressure=repeated?Math.min(90,base+18+Math.min(24,6*repeated)):base;
  return Math.max(base,favorable,pressure);
}
function patchSource(src) {
  const old="const contempt = armxPlan?.contempt ?? ultraPlan?.drawRecovery ?? (staticScore <= -30 ? -12 : 18);";
  if(src.indexOf(old)<0 || src.indexOf(old)!==src.lastIndexOf(old)) throw Error('CloseProof anchor missing or ambiguous');
  return src.replace(old,
    "const baseContempt = armxPlan?.contempt ?? ultraPlan?.drawRecovery ?? (staticScore <= -30 ? -12 : 18);\n"+
    "      const contempt = adaptive ? ("+drawPressure.toString()+")(baseContempt, staticScore, game) : baseContempt;");
}
if(require.main===module) {
  const file=path.join(__dirname,'..','models','v6_5.js');
  fs.writeFileSync(file,patchSource(fs.readFileSync(file,'utf8')));
}
module.exports={drawPressure,patchSource};
