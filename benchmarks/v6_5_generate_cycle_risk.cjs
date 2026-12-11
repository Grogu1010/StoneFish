'use strict';
// Learn probability of an actual near-term cycle from observed game histories,
// not preference for a move. All labels are offline, with disjoint opening groups.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict'),{createHash}=require('node:crypto');
const [control,foresight,out,...dirs]=process.argv.slice(2);
assert.equal(dirs.length,6); // four primary train sources, one secondary validation, one failed-candidate audit
const hash=x=>createHash('sha256').update(x).digest('hex');
const source=fs.readFileSync(foresight,'utf8');assert.equal(hash(source),'c27cf1c99a7b5d85d38563316c183768caa3b548e621ec1b5716eecda89e7f01');
const base=fs.readFileSync(control,'utf8');assert.equal(hash(base),'d441059836c6671f49fbe4b95ca037e009318ad46f244af1491ba8593dd4d60c');
const a=source.indexOf('function repetitionPressure('),z=source.indexOf('  const M_BOARD = 0x0000;',a);assert.ok(a>=0&&z>a);
const classify=vm.runInNewContext('('+source.slice(a,z).trim()+')');
const {longCycleTargets,longCyclePressure}=require('../scripts/experiment_v6_5_long_cycle.cjs');
const common=['StonefishChess.js','ARMX/ARMX-preview.js','ARMX/ARMX.js','ARMX/ARMX_1_1.js','ARMX/ARMX_1_5.js','ARMX/ARMX_1_5_Ultra.js','models/v6_2.js','models/v6_2_zero.js','models/v6_4.js'].map(f=>fs.readFileSync(f,'utf8')).join('\n;\n');
const c=vm.createContext({console,performance,atob,btoa,TextEncoder,TextDecoder,setTimeout,clearTimeout});vm.runInContext(common+'\n;\n'+base+'\n;globalThis.Chess=Chess;',c);
function read(dir){const rows=fs.readdirSync(dir).sort().flatMap(sub=>fs.readFileSync(path.join(dir,sub,'results.jsonl'),'utf8').split('\n').filter(l=>l.startsWith('{"type":"game"')).map(JSON.parse));assert.equal(rows.length,16);return rows;}
const clip=(x,a,b)=>Math.max(a,Math.min(b,x));
function parse(g,uci){return g.fastMoves().find(m=>g._alg(m.from)+g._alg(m.to)+(m.promotion?({2:'n',3:'b',4:'r',5:'q'})[m.promotion]:'')===uci);}
function reverses(a,b){return !!a&&!!b&&a.from===b.to&&a.to===b.from&&a.piece===b.piece;}
function analyzeGame(g,split,sourceIndex){
 assert.equal(g.baseline,'StaticContext');assert.ok(!g.truncated);
 const b=new c.Chess(),play=m=>assert.ok(b.move({from:m.slice(0,2),to:m.slice(2,4),...(m.length===5?{promotion:m[4]}:{})}),m);
 g.opening.split(' ').forEach(play);c.stonefishV65ResetSearch();
 const rows=[],post=[];
 for(const [i,t] of g.trace.entries()){
  const legal=b.fastMoves(),m=parse(b,t.move);assert.ok(m,t.move);
  const castle=b.castling,half=b.halfmove,side=b.side,board=b.boardState;
  const reversible=m.piece!==1&&!m.promotion&&!board[m.to]&&!(m.flags&14);
  if(reversible&&half>=4){
   const raw=c.stonefishV65EvaluateRaw(b),key=b.fen().split(' ').slice(0,4).join(' ')+'|'+t.move,check=b.in_check(),history=b.historyStack;
   const table=new Uint8Array(4096);classify(b,legal.map(m=>m.from|(m.to<<6)),table);
   const short=table[m.from|(m.to<<6)],riskMoves=legal.filter(m=>table[m.from|(m.to<<6)]>0).length;
   const targets=longCycleTargets(b,[...b.positionCounts].filter(([k])=>k[0]===(side===1?'w':'b')&&k.slice(66)==='|'+castle+'|-1'));
   let previousReversals=0,previousCount=0;for(let k=Math.max(2,history.length-8);k<history.length;k++){previousCount++;previousReversals+=Number(reverses(history[k].move,history[k-2].move));}
   const recent=new Set(),start=Math.max(0,history.length-half-1);
   for(let k=start;k<history.length;k++){const k2=history[k].repKey;if(k2&&(b.positionCounts.get(k2)||0)>=2)recent.add(k2);}
   const ownReverse=Number(reverses(m,history[history.length-2]?.move)),phase=board.reduce((n,p)=>n+(p?[0,1,1,2,4,0][Math.abs(p)-1]:0),0);
   b._applyRaw(m,false);
   try{
    if(b.castling===castle){
     const direct=b.positionCounts.get(b.fastPositionKey())||0,long=longCyclePressure(board,side,m.from,m.to,targets);
     const x=[short/48,Math.min(2,direct)/2,long/14,Math.min(2,half/40),Math.min(2,recent.size/8),riskMoves/Math.max(1,legal.length),ownReverse,previousReversals/Math.max(1,previousCount),clip(raw/400,-3,3),Math.min(24,phase)/24,Number(m.piece===6),Number(check),Number(b.in_check()),Math.min(2,legal.length/40)];
     rows.push({i,split,sourceIndex,group:g.opening,game:g.id,side:t.side,outcome:g.outcome,termination:g.termination,key,raw,score:t.score,short,long,riskMoves,x});
    }
   }finally{b._undoRaw();}
  }
  play(t.move);post.push({count:b.positionCounts.get(b.fastPositionKey())||0,reset:b.halfmove===0||b.castling!==castle});
 }
 for(const r of rows){
  let label=0,distance=null;for(let j=r.i;j<Math.min(post.length,r.i+12);j++){if(post[j].reset)break;if(post[j].count>=3){label=1;distance=j-r.i;break;}}
  r.label=label;r.distance=distance;
 }
 return rows;
}
const all=[];for(let i=0;i<dirs.length;i++){const split=i<4?'train':i===4?'validation':'audit';const rows=read(dirs[i]).flatMap(g=>analyzeGame(g,split,i));all.push(...rows);console.log(JSON.stringify({type:'source',split,sourceIndex:i,rows:rows.length,positives:rows.filter(r=>r.label).length}));}
const train=all.filter(r=>r.split==='train'),trainGroups=new Set(train.map(r=>r.group)),trainKeys=new Set(train.map(r=>r.key));
const validation=all.filter(r=>r.split==='validation'&&!trainGroups.has(r.group)&&!trainKeys.has(r.key));
assert.ok(validation.length>0&&validation.every(r=>!trainGroups.has(r.group)&&!trainKeys.has(r.key)));
const audit=all.filter(r=>r.split==='audit');
const counts=rows=>({rows:rows.length,positives:rows.filter(r=>r.label).length,groups:new Set(rows.map(r=>r.group)).size});
const auditSummary={};
for(const side of ['v65','v64'])for(const [name,pred] of [['ahead',r=>r.raw>=80],['behind',r=>r.raw<=-80],['balanced',r=>Math.abs(r.raw)<80]]){
 const rows=audit.filter(r=>r.side===side&&pred(r));auditSummary[side+'-'+name]={...counts(rows),chosenShortRisk:rows.filter(r=>r.short>0).length,chosenImmediateRisk:rows.filter(r=>r.short===48).length,alternativeRiskAvailable:rows.filter(r=>r.riskMoves>0).length,chosenLongRisk:rows.filter(r=>r.long>0).length};
}
fs.mkdirSync(out,{recursive:true});fs.writeFileSync(path.join(out,'data.json'),JSON.stringify({train,validation,audit}));
console.log(JSON.stringify({type:'data-summary',train:counts(train),validation:counts(validation),audit:counts(audit),auditSummary,note:'Observed path associations, not causal counterfactual move comparisons; only development openings.'}));
