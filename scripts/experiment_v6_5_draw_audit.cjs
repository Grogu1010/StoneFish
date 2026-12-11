'use strict';
// Diagnostic-only exports for comparing actual native repetition logic
// with independently maintained caller history through make/unmake.
const fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..');
const p=path.join(__dirname,'wasm_v64_search.cjs');
let s=fs.readFileSync(p,'utf8');
const anchor="  b.addFunc('getNodeCount'";
if(s.split(anchor).length!==2)throw Error('Missing native audit anchor');
s=s.replace(anchor,`  b.addFunc('debugExactDraw',[['ply',T_I32]],T_I32,[],()=>d.call('isExactDraw',d.get('ply')),true);
  b.addFunc('debugRememberPath',[['ply',T_I32]],T_VOID,[],()=>h.st64A(M.repPathHash,d.get('ply'),d.gget('hash')),true);
  b.addFunc('debugGeneratePath',[['ply',T_I32]],T_I32,[],()=>d.call('generatePseudoMoves',d.get('ply'),d.i32(0)),true);
`+anchor);
fs.writeFileSync(p,s);
const model=path.join(root,'models','v6_5.js');
let js=fs.readFileSync(model,'utf8');
const key="    function matchRawMove(legalList, m) {";
if(js.split(key).length!==2)throw Error('Missing wrapper audit anchor');
js=js.replace(key,"    scope.__drawAudit={W,loadFromGame};\n\n"+key);
fs.writeFileSync(model,js);
console.log('Diagnostic repetition exports installed.');
