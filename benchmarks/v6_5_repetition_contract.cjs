'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const models=process.argv.slice(2);assert.ok(models.length);
const common=['StonefishChess.js','ARMX/ARMX-preview.js','ARMX/ARMX.js','ARMX/ARMX_1_1.js','ARMX/ARMX_1_5.js','ARMX/ARMX_1_5_Ultra.js','models/v6_2.js','models/v6_2_zero.js','models/v6_4.js'].map(f=>fs.readFileSync(f,'utf8')).join('\n;\n');
function instance(file){const c=vm.createContext({console,performance,atob,btoa,TextEncoder,TextDecoder,setTimeout,clearTimeout});vm.runInContext(common+'\n;\n'+fs.readFileSync(file,'utf8')+'\n;globalThis.Chess=Chess;',c);return c;}
const move=(g,m)=>assert.ok(g.move({from:m.slice(0,2),to:m.slice(2,4),...(m.length===5?{promotion:m[4]}:{})}),m);
const uci=(g,m)=>g._alg(m.from)+g._alg(m.to)+(m.promotion?({2:'n',3:'b',4:'r',5:'q'})[m.promotion]:'');
function mirrorFen(f){const [board,turn,...rest]=f.split(' ');return board.split('/').reverse().map(row=>[...row].map(p=>/[a-z]/.test(p)?p.toUpperCase():p.toLowerCase()).join('')).join('/')+' '+(turn==='w'?'b':'w')+' '+rest.join(' ');}
function mirrorMove(m){return m[0]+(9-Number(m[1]))+m[2]+(9-Number(m[3]))+m.slice(4);}
function fixture(c,piece,advantage,mirror){
 let f='7k/8/8/8/8/8/8/K'+piece+'6 '+(advantage?'b':'w')+' - - 0 1';
 let cycle=advantage?['h8g8','b1c1','g8h8','c1b1']:['b1c1','h8g8','c1b1','g8h8'];
 if(mirror){f=mirrorFen(f);cycle=cycle.map(mirrorMove);}
 const g=new c.Chess(f);for(const m of [...cycle,...cycle.slice(0,3)])move(g,m);
 assert.ok(!g.game_over());
 return {g,repeat:cycle[3]};
}
let failed=0;const failedBy={};
for(const file of models){
 const c=instance(file);
 for(const piece of ['Q','R'])for(const advantage of [true,false])for(const mirror of [false,true]){
  c.stonefishV65ResetSearch();const {g,repeat}=fixture(c,piece,advantage,mirror);
  const before=g.fen(),hist=JSON.stringify([...g.positionCounts]),ply=g.historyStack.length;
  const raw=c.stonefishV65EvaluateRaw(g);
  assert.ok(advantage?raw>100:raw< -100,JSON.stringify({raw,advantage}));
  const legal=g.fastMoves();let repetitionMoves=[];
  for(const m of legal){g._applyRaw(m,true);try{if((g.positionCounts.get(g.fastPositionKey())||0)>=3)repetitionMoves.push(uci(g,m));}finally{g._undoRaw();}}
  assert.ok(repetitionMoves.includes(repeat));assert.ok(repetitionMoves.length<legal.length);
  const m=c.getStonefishV65Move(g),s=c.SF65_LAST_SEARCH;
  assert.equal(g.fen(),before);assert.equal(JSON.stringify([...g.positionCounts]),hist);assert.equal(g.historyStack.length,ply);
  assert.ok(m&&s&&g.move(m));
  const actual=m.from+m.to+(m.promotion||''),repeated=(g.positionCounts.get(g.fastPositionKey())||0)>=3;
  const pass=advantage?!repeated:repeated&&(s.cycleRiskCount??0)===0;
  if(!pass){failedBy[file]=(failedBy[file]||0)+1;if(file===models.at(-1))failed++;}
  console.log(JSON.stringify({type:'repetition-contract',file,piece,advantage,mirror,raw,selected:actual,repeat,repetitionMoves,repeated,score:s.score,risk:s.cycleRiskCount??null,pass}));
 }
}
console.log(JSON.stringify({type:'summary',models:models.length,cases:models.length*8,candidateFailed:failed,failedBy,note:'Concrete direct threefold choice regressions, not proof against all longer cycles.'}));
assert.equal(failed,0,'At least one clear winning/losing repetition contract failed');
