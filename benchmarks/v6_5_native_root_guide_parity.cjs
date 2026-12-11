'use strict';
// Compare actual initial ordering and scores before any tree search.
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),path=require('node:path');
const [js,native,fixtures]=process.argv.slice(2),{fixtures:rows}=require(path.resolve(fixtures));
const common=['StonefishChess.js','ARMX/ARMX-preview.js','ARMX/ARMX.js','ARMX/ARMX_1_1.js','ARMX/ARMX_1_5.js','ARMX/ARMX_1_5_Ultra.js','models/v6_2.js','models/v6_2_zero.js','models/v6_4.js'].map(f=>fs.readFileSync(f,'utf8')).join('\n;\n');
function instance(file){
 const c=vm.createContext({console,performance,atob,btoa,TextEncoder,TextDecoder,setTimeout,clearTimeout});let s=fs.readFileSync(file,'utf8');
 const a='      const startTime = performance.now() - rootGuideMs;';
 assert.equal(s.split(a).length,2);s=s.replace(a,`      scope.__guideOrder={moves:Array.from(memI32.subarray(rootMoveBase,rootMoveBase+rootLen)),scores:Array.from(memI32.subarray(M_ROOT_SCORE_BUF>>>2,(M_ROOT_SCORE_BUF>>>2)+rootLen)),count:rootGuideCount,changed:rootGuideChanged};
      return {move:decodeMoveToPublic(game,memI32[rootMoveBase]),search:null};
`);
 vm.runInContext(common+'\n;\n'+s+'\n;globalThis.Chess=Chess;',c);return c;
}
let checked=0,guided=0;
const cs=[instance(js),instance(native)];
for(const f of rows){
 const out=cs.map(c=>{c.stonefishV65ResetSearch();const g=new c.Chess();for(const m of [f.opening,f.moves].filter(Boolean).join(' ').split(' '))assert.ok(g.move({from:m.slice(0,2),to:m.slice(2,4),...(m.length===5?{promotion:m[4]}:{})}));c.__guideOrder=null;c.getStonefishV65Move(g);return JSON.parse(JSON.stringify(c.__guideOrder));});
 assert.deepEqual(out[0],out[1],JSON.stringify({game:f.gameId,kind:f.kind}));if(out[0]){checked++;guided+=Number(out[0].count>0);}
}
assert.ok(checked>=20&&guided>=10,JSON.stringify({checked,guided}));
console.log(JSON.stringify({type:'native-root-guide-parity',checked,guided,exactMovesAndScores:true}));
