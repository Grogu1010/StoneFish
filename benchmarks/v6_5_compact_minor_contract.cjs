'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const [parent,candidate,data]=process.argv.slice(2);
const common=['StonefishChess.js','ARMX/ARMX-preview.js','ARMX/ARMX.js','ARMX/ARMX_1_1.js','ARMX/ARMX_1_5.js','ARMX/ARMX_1_5_Ultra.js','models/v6_2.js','models/v6_2_zero.js','models/v6_4.js'];
function load(file){const c=vm.createContext({performance,console,atob,btoa,TextEncoder,TextDecoder,setTimeout,clearTimeout});vm.runInContext([...common,file].map(f=>fs.readFileSync(f,'utf8')).join('\n;')+'\n;globalThis.Chess=Chess;',c);return c}
const [a,b]=[parent,candidate].map(load);
const rows=fs.readFileSync(data,'utf8').trim().split('\n').map(JSON.parse).filter(r=>r.type==='row');
assert.equal(rows.length,288);
let checked=0;
function compare(f,scale){
 const x=a.stonefishV65EvaluateRaw(new a.Chess(f)),y=b.stonefishV65EvaluateRaw(new b.Chess(f));
 assert.equal(y,Math.trunc(x*scale/100),f);checked++;
}
for(const row of rows){
 compare(row.fen,45);
 const [placement,turn,...rest]=row.fen.split(' ');
 const mirror=placement.split('/').reverse().map(r=>r.replace(/[a-zA-Z]/g,p=>p===p.toLowerCase()?p.toUpperCase():p.toLowerCase())).join('/');
 compare([mirror,turn==='w'?'b':'w',...rest].join(' '),45);
}
for(const f of [new a.Chess().fen(),'8/8/8/4k3/8/8/8/R3K3 w - - 0 1','8/8/8/4k3/4n3/8/4P3/R3K3 w - - 0 1','k7/1n6/8/8/8/8/8/R3K3 w - - 0 1','8/8/8/4k3/4n3/8/8/4R2K w - - 0 1'])compare(f,100);
console.log(JSON.stringify({type:'compact-contract',checked,mirrored:288}));
