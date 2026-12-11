'use strict';
// Score the actual compiled evaluator on the fresh frozen validation rows.
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),path=require('node:path');
const [model,dir]=process.argv.slice(2);
const {validation,train}=JSON.parse(fs.readFileSync(path.join(dir,'rows.json'),'utf8'));
const fit=JSON.parse(fs.readFileSync(path.join(dir,'fit.json'),'utf8'));
const common=['StonefishChess.js','ARMX/ARMX-preview.js','ARMX/ARMX.js','ARMX/ARMX_1_1.js','ARMX/ARMX_1_5.js','ARMX/ARMX_1_5_Ultra.js','models/v6_2.js','models/v6_2_zero.js','models/v6_4.js'].map(f=>fs.readFileSync(f,'utf8')).join('\n;\n');
const c=vm.createContext({console,performance,atob,btoa,TextEncoder,TextDecoder,setTimeout,clearTimeout});
vm.runInContext(common+'\n;\n'+fs.readFileSync(model,'utf8')+'\n;globalThis.Chess=Chess;',c);
const cache=new Map();
function value(fen){if(!cache.has(fen)){const v=-c.stonefishV65EvaluateRaw(new c.Chess(fen));assert.ok(Number.isFinite(v)&&Math.abs(v)<25000);cache.set(fen,v);}return cache.get(fen);}
for(const r of [...train,...validation])r.adjusted=value(r.highFen)-value(r.lowFen);
function metrics(rows,key){return {n:rows.length,agreement:rows.reduce((s,r)=>s+(r[key]>0?1:r[key]===0?.5:0),0)/rows.length,logLoss:rows.reduce((s,r)=>s+Math.log1p(Math.exp(Math.max(-30,Math.min(30,-r[key]/55)))),0)/rows.length};}
const before=metrics(validation,'raw'),after=metrics(validation,'adjusted');
const groupMetrics=[...new Set(validation.map(r=>r.group))].map(group=>{const q=validation.filter(r=>r.group===group);return {group,before:metrics(q,'raw'),after:metrics(q,'adjusted')};});
const improved=groupMetrics.filter(g=>g.after.logLoss<g.before.logLoss).length;
const gate=after.agreement>=before.agreement+.025&&after.logLoss<before.logLoss*.99&&improved>=Math.ceil(groupMetrics.length*.6);
const result={type:'summary',weights:fit.weights,trainBefore:metrics(train,'raw'),trainAfter:metrics(train,'adjusted'),validationBefore:before,validationAfter:after,groupsImproved:improved,validationGroups:groupMetrics.length,gate,note:'Actual compiled static evaluation on fresh teacher preference pairs; not match evidence.'};
fs.writeFileSync(path.join(dir,'summary.json'),JSON.stringify({...result,groupMetrics},null,2));console.log(JSON.stringify(result));
