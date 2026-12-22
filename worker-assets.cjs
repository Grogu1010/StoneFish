'use strict';
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const manifest=Object.freeze({
  'test-worker.js':Object.freeze([
  "StonefishChess.js",
  "models/v1.js",
  "models/v2.js",
  "models/v3.js",
  "models/v4.js",
  "models/v4_5.js",
  "models/v5.js",
  "models/v5_pro.js",
  "models/v5_5.js",
  "models/v6.js",
  "models/v6_1.js",
  "ARMX/ARMX-preview.js",
  "ARMX/ARMX.js",
  "ARMX/ARMX_1_1.js",
  "ARMX/ARMX_1_5.js",
  "ARMX/ARMX_1_5_Ultra.js",
  "models/v6_2.js",
  "models/v6_2_zero.js",
  "models/v6_3.js",
  "models/v6_4.js",
  "models/v6_5.js",
  "models/v6_6.js",
  "models/v6_7.js",
  "models/v6_7_reserve.js",
  "models/v6_7_relay.js",
  "models/v6_7_stride.js",
  "models/v6_7_anchor.js",
  "models/dev/closeproof.js",
  "models/dev/packed-v4.js"
]),
  'eval-worker.js':Object.freeze([
  "StonefishChess.js",
  "ARMX/ARMX-preview.js",
  "ARMX/ARMX.js",
  "ARMX/ARMX_1_1.js",
  "ARMX/ARMX_1_5.js",
  "models/v6_2.js",
  "models/v6_2_zero.js",
  "ARMX/ARMX_1_5_Ultra.js",
  "models/v6_3.js",
  "models/v6_4.js"
]),
  'coach-worker.js':Object.freeze([
  "StonefishChess.js",
  "ARMX/ARMX-preview.js",
  "ARMX/ARMX.js",
  "ARMX/ARMX_1_1.js",
  "ARMX/ARMX_1_5.js",
  "ARMX/ARMX_1_5_Ultra.js",
  "models/v6_6.js",
  "models/v6_7.js"
])
});
const marker='// END WORKER IMPORTS';
function buildWorkerBundle(name,root=__dirname){
  if(!Object.hasOwn(manifest,name))throw new Error('Unknown worker '+name);
  const source=fs.readFileSync(path.join(root,name),'utf8');
  const offset=source.indexOf(marker);
  if(offset<0)throw new Error('Missing worker import marker in '+name);
  const parts=manifest[name].map(file=>'\n// Asset: '+file+'\n'+fs.readFileSync(path.join(root,file),'utf8'));
  const code=parts.concat(source.slice(offset+marker.length)).join('\n;\n');
  // Fail at server startup rather than shipping a malformed worker.
  new vm.Script(code,{filename:name});
  return code;
}
module.exports={manifest,buildWorkerBundle};
