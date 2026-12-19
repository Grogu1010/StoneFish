'use strict';
const fs=require('node:fs'),vm=require('node:vm'),zlib=require('node:zlib');
const bundle=require('../../worker-assets.cjs').buildWorkerBundle('test-worker.js');
function context(){
 const c=vm.createContext({atob,Buffer,console,performance,postMessage(){}});
 c.self=c;
 c.importScripts=()=>vm.runInContext(bundle,c);
 vm.runInContext(fs.readFileSync('diagnostic-worker.js','utf8'),c);
 return c;
}
const previous=require('../../field/schedule.json');
const seen=new Set(Object.values(previous).flat().map(x=>x.fen.split(' ').slice(0,4).join(' ')));
for(const batch of Object.values(require('../../original/schedule.json')))for(const row of batch)seen.add(row.fen.split(' ').slice(0,4).join(' '));
for(const rows of Object.values(require('../../prior/schedule.json')))for(const row of rows)seen.add(row.fen.split(' ').slice(0,4).join(' '));
const c=context();
function make(from,count){
  const schedule=[];
  for(let openingIndex=from;schedule.length<count;openingIndex++){
   if(openingIndex>=from+500)throw Error('Not enough distinct starts');
   c.index=openingIndex;
   const fen=vm.runInContext('(()=>{const b=new Chess();applyVariedOpening(b,index);return b.fen()})()',c);
   const key=fen.split(' ').slice(0,4).join(' ');
   if(seen.has(key))continue;
   seen.add(key);schedule.push({openingIndex,fen});
  }
  return schedule;
 }

const schedule={screen:make(13800,16),test:make(15400,50),confirm:make(17200,50)};
fs.writeFileSync('field/schedule.json',JSON.stringify(schedule,null,2));
console.log('Verified boards including previous schedule',seen.size);
