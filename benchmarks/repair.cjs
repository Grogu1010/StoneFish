// Apply to a trained build only. Keep learn.cjs's input free of fitted weights.
const fs = require('node:fs');
let source = fs.readFileSync('trained.js','utf8');
function edit(a,b){
 if(source.split(a).length!==2)throw Error('Unexpected engine source: '+a);
 source=source.replace(a,b);
}
edit('function createEngineInstance(customWasmB64) {','function createEngineInstance(customWasmB64, priorOnly = false) {');
edit('if (sharedStaticSnapshot) {','if (sharedStaticSnapshot && !priorOnly) {');
edit('if (!customWasmB64) {','if (!customWasmB64 && !priorOnly) {');
edit('for(let t=1;t<=6;t++) for(let sq=0;sq<64;sq++){','if (!priorOnly) for(let t=1;t<=6;t++) for(let sq=0;sq<64;sq++){');
// Restore the released v6.5 evaluation as the independent judge.
edit('[0, 0, 12, 26, 55, 102, 180, 0]', 'priorOnly ? [0, 0, 16, 34, 68, 125, 215, 0] : [0, 0, 12, 26, 55, 102, 180, 0]');
edit('r * r * 2 + fCenter', 'r * r * (priorOnly ? 5 : 2) + fCenter');
edit('nMg -= 23', 'nMg -= (priorOnly ? 16 : 23)');
edit('bMg -= 22', 'bMg -= (priorOnly ? 16 : 22)');
edit('cScore * 13', 'cScore * (priorOnly ? 10 : 13)');
edit('kingAtkScale: 115', 'kingAtkScale: priorOnly ? 100 : 115');
edit('let replyEngine;', 'let replyEngine, priorReviewer;');
edit('const challenge = move => {','const challenge = (move, priorOnly=false) => {');
edit('replyEngine ||= createEngineInstance();','const reviewer = priorOnly ? (priorReviewer ||= createEngineInstance(undefined,true)) : (replyEngine ||= createEngineInstance());');
edit('const result = replyEngine.getStonefishV66Move','const result = reviewer.getStonefishV66Move');
edit('if (original !== null && original <= prevScore - 45) {',`// A modest drop can hide a real refutation. In a close retreat
            // require agreement across both the learned and original tables.
            const closeRetreat = retreat && value >= prevScore - 35;
            if (original !== null && original <= prevScore - (closeRetreat ? 20 : 45)) {`);
edit('if (alternative !== null && alternative >= original + 30 && alternative >= value - 45) {',`let accept = original <= prevScore - 45 && alternative !== null
                && alternative >= original + 30 && alternative >= value - 45;
              if (!accept && closeRetreat && alternative !== null && alternative >= original + 10
                && alternative >= value - 20 && Math.abs(original) < MATE_BOUND
                && W.getNodeCount() + extraNodes + 2097152 <= hardNodeLimit) {
                const before = challenge(bestMove,true), after = challenge(alt,true);
                reversal.prior = {before,after};
                accept = before !== null && after !== null && after >= before + 10
                  && (after - before) + (alternative - original) >= 40;
              }
              if (accept) {`);
fs.writeFileSync('models/v6_6.js',source);
