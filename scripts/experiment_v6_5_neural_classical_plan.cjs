'use strict';
const fs=require('node:fs'),path=require('node:path');
const file=path.join(__dirname,'..','models','v6_5.js');
let s=fs.readFileSync(file,'utf8');
function rep(a,b){if(s.split(a).length!==2)throw Error('anchor '+a);s=s.replace(a,b);}
rep('      const staticScore = W.evaluate();\n      const phasePacked', '      const staticScore = W.evaluate();\n      const planScore = nodeLimit === null && options.timeMs === undefined && !options.requireFullDepth && !options.requireFullRootDepth ? W.evaluateClassicalRoot() : staticScore;\n      const phasePacked');
rep('scope.armx15FullPlanSearch(game, { phase, pieces }, staticScore)', 'scope.armx15FullPlanSearch(game, { phase, pieces }, planScore)');
rep('scope.ARMX_1_5_ULTRA.plan(game, { phase, pieces }, staticScore)', 'scope.ARMX_1_5_ULTRA.plan(game, { phase, pieces }, planScore)');
rep('(staticScore <= -30 ? -12 : 18)', '(planScore <= -30 ? -12 : 18)');
fs.writeFileSync(file,s);
