'use strict';
const fs=require('node:fs');
process.argv[2]='select';
require('./buildBN.cjs');
let code=fs.readFileSync('v6_7.js','utf8');
function edit(a,b){
 if(code.split(a).length!==2)throw Error('Anchor changed: '+a);
 code=code.replace(a,b);
}
// Contempt is negated for a draw at the root. Combine material with
// static evaluation so a short tactical fluctuation has less influence.
edit('W.setContempt(contempt | 0);',`let drawPolicy=0;
      if(natural){
        let balance=0;
        for(const p of game.boardState)
          balance+=game.side*Math.sign(p)*[0,100,320,335,505,975,0][Math.abs(p)];
        const outlook=(2*staticScore+balance)/3;
        drawPolicy=outlook<=-70?-1:outlook>=95?1:0;
        contempt=drawPolicy<0?-30:drawPolicy>0?28:0;
      }
      W.setContempt(contempt | 0);`);
// Leave the native repetition search intact. Only run the extra
// cycle-avoidance search when the position warrants playing for a win.
edit('let escape = null;\n      if (adaptive && options.depth === undefined',`let escape = null;
      if ((drawPolicy>0 || prevScore>=100) && adaptive && options.depth === undefined`);
edit('runner, extraEffort,','runner, drawPolicy, extraEffort,');
code=code.replaceAll('ultra-v67-bn-select','ultra-v67-bp-hold').replace('BN Verify select','BP Hold');
fs.writeFileSync('v6_7.js',code);
