'use strict';
// Audit raw evaluation under vertical reflection and color exchange.
// Do not conflate engine strength or score utility with geometric parity.
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const {fixtures}=require('./v6_5_positional_calibration_fixtures.json');
const common=['StonefishChess.js','ARMX/ARMX-preview.js','ARMX/ARMX.js','ARMX/ARMX_1_1.js','ARMX/ARMX_1_5.js','ARMX/ARMX_1_5_Ultra.js','models/v6_2.js','models/v6_2_zero.js','models/v6_4.js'].map(f=>fs.readFileSync(f,'utf8')).join('\n;\n');
const c=vm.createContext({console,performance,atob,btoa,TextEncoder,TextDecoder,setTimeout,clearTimeout});
vm.runInContext(common+'\n;\n'+fs.readFileSync(process.argv[2],'utf8')+'\n;globalThis.Chess=Chess;',c);
function mirror(fen){
 const [board,side,castle,ep,clock,move]=fen.split(' ');
 const swap=x=>x===x.toUpperCase()?x.toLowerCase():x.toUpperCase();
 const rights=castle==='-'?'-':[...castle].map(swap).sort((a,b)=>'KQkq'.indexOf(a)-'KQkq'.indexOf(b)).join('');
 return [board.split('/').reverse().map(x=>[...x].map(swap).join('')).join('/'),side==='w'?'b':'w',rights,ep==='-'?'-':ep[0]+(9-Number(ep[1])),clock,move].join(' ');
}
const seen=new Set(),rows=[];
for(const f of fixtures){
 const g=new c.Chess();
 for(const m of [f.opening,f.moves].filter(Boolean).join(' ').split(' '))assert.ok(g.move({from:m.slice(0,2),to:m.slice(2,4),...(m.length===5?{promotion:m[4]}:{})}),m);
 if(g.game_over())continue;
 const fen=g.fen();if(seen.has(fen.split(' ').slice(0,4).join(' ')))continue;seen.add(fen.split(' ').slice(0,4).join(' '));
 const mf=mirror(fen),h=new c.Chess(mf);
 assert.equal(mirror(mf),fen);assert.equal(g.fastMoves().length,h.fastMoves().length);assert.equal(g.in_check(),h.in_check());
 c.stonefishV65ClearEvalCache();const a=c.stonefishV65EvaluateRaw(g);
 c.stonefishV65ClearEvalCache();const b=c.stonefishV65EvaluateRaw(h);
 assert.ok(Number.isFinite(a)&&Number.isFinite(b));
 rows.push({gameId:f.gameId,group:f.group,ply:f.ply,fen,mirrored:mf,score:a,mirrorScore:b,delta:a-b});
}
const ranked=[...rows].sort((a,b)=>Math.abs(b.delta)-Math.abs(a.delta));
console.log(JSON.stringify({type:'summary',n:rows.length,exact:rows.filter(r=>!r.delta).length,meanAbs:rows.reduce((s,r)=>s+Math.abs(r.delta),0)/rows.length,maxAbs:Math.abs(ranked[0].delta),over20:rows.filter(r=>Math.abs(r.delta)>20).length,worst:ranked.slice(0,8),note:'Raw-eval geometric color parity, not a match or performance test.'}));
fs.writeFileSync(process.argv[3],JSON.stringify(rows,null,2));
