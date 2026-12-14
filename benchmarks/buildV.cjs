'use strict';
const fs=require('node:fs'),vm=require('node:vm');
const base=fs.readFileSync('models/v6_6.js','utf8');
const source=fs.readFileSync('models/dev/v6_7_s_exact.js','utf8');
fs.writeFileSync('exact.js',source);
const anchor='for (const [key, cnt] of game.positionCounts.entries()) {';
if(source.split(anchor).length!==2)throw Error('History code changed');
const short=source.replace(anchor,`// A pawn move or capture cannot be reversed. In insertion order
        // the last halfmove+1 distinct keys include every reachable position.
        // Duplicates may retain extra older keys, never omit a reachable one.
        let skip=Math.max(0,game.positionCounts.size-game.halfmove-1);
        for (const [key, cnt] of game.positionCounts.entries()) {
          if(skip>0){skip--;continue;}`);
function instance(src){
 const c=vm.createContext({performance,Buffer,atob,console});
 for(const p of ['StonefishChess','ARMX/ARMX_1_5','ARMX/ARMX_1_5_Ultra'])
   vm.runInContext(fs.readFileSync(p+'.js','utf8'),c);
 vm.runInContext(src,c);
 return [vm.runInContext('Chess',c),c.createStonefishV67Engine()];
}
function check([Chess,e],line){
 const g=new Chess();
 for(const m of line)if(!g.move({from:m.slice(0,2),to:m.slice(2,4),promotion:m[4]||'q'}))throw Error(m);
 const fen=g.fen(),counts=JSON.stringify([...g.positionCounts]);
 e.stonefishV67ResetSearch();
 const start=performance.now();
 const move=e.getStonefishV67Move(g,{nodes:131072});
 const ms=performance.now()-start;
 if(g.fen()!==fen||JSON.stringify([...g.positionCounts])!==counts)throw Error('Changed game');
 const {score,depth,nodes}=e.SF67_LAST_SEARCH;
 return {key:[move.from,move.to,move.promotion,score,depth,nodes].join(':'),ms};
}
const fixtures=require('../casesH.json').map(x=>x.line);
for(const line of ['g1f3 g8f6 f3g1 f6g8','e2e4 e7e5 g1f3 g8f6 f3g1 f6g8 g1f3 g8f6 f3g1','d2d4 d7d5 c2c4 d5c4 g1f3 g8f6 f3g1 f6g8'])fixtures.push(line.split(' '));
const engines=[instance(source),instance(short)],times=[0,0];
for(let i=0;i<fixtures.length;i++){
 const out=[];
 for(let j=0;j<2;j++){
  const n=(j+i)%2;
  out[n]=check(engines[n],fixtures[i]);
  times[n]+=out[n].ms;
 }
 if(out[0].key!==out[1].key)throw Error('History mismatch '+i+' '+JSON.stringify(out));
}
console.log('History parity',fixtures.length,JSON.stringify(times));
const table=s=>s.match(/const correction = (\[[^\]]+\]);/)[1];
for(const name of ['clean','classic','patient']){
 let code=short;
 const edit=(a,b)=>{if(code.split(a).length!==2)throw Error(a);code=code.replace(a,b)};
 // Isolate the learned evaluation from the search changes.
 if(name!=='clean')edit(table(source),table(base));
 edit('natural && !race && !rootInCheck ? 9 : 6','6');
 edit('const pace=0.49;', 'const pace=material.endgame?0.50:0.46;');
 if(name==='patient'){
  edit('m<5 || d<5 ? 1.92 : 1.76','m<8 || d<6 ? 1.92 : 1.80');
  edit('const budget=(race?0.75:pace*0.66)*','const budget=(race?0.75:pace*0.57)*');
 }
 // Verify stable, modest advantages before accepting narrow bounds.
 edit('prevScore > -400 && prevScore < 100','prevScore > -400 && prevScore < 200');
 edit('const settled=natural &&','const settled=natural && (!danger || lastFullDepth>=16) &&');
 code=code.replaceAll('ultra-v67-s-exact','ultra-v67-v-'+name).replace('v6.7 S exact','v6.7 V '+name);
 fs.writeFileSync(name+'.js',code);
}
