'use strict';
// Sample lazy evaluation decisions against the full evaluator. Do not
// change the actual decision. Disable full-eval cache writes, and only
// sample with a verified pawn-table hit to avoid warming that table.
const fs=require('node:fs'),path=require('node:path');
const dir=__dirname;
const counters=['high','low','eligibleHigh','eligibleLow','sampleHigh','sampleLow','boundHigh','boundLow','wrongHigh','wrongLow','maxHighError','maxLowError','lowHorizon','wrongLowHorizon'];
function read(f){return fs.readFileSync(path.join(dir,f),'utf8');}
function write(f,s){fs.writeFileSync(path.join(dir,f),s);}
function patch(s,from,to){if(s.split(from).length!==2)throw Error('Lazy audit anchor mismatch '+from);return s.replace(from,to);}
const g=k=>"d.gget('lazyAudit_"+k+"')";
const set=(k,v)=>"d.gset('lazyAudit_"+k+"',"+v+")";
const inc=k=>set(k,"d.add("+g(k)+",d.i32(1))");
let layout=read('wasm_v64_layout.cjs');
layout=patch(layout,"    ['nodeCount', 0],",counters.map(k=>"    ['lazyAudit_"+k+"',0],").join('\n')+"\n    ['nodeCount', 0],");
write('wasm_v64_layout.cjs',layout);
let s=read('wasm_v64_search.cjs');
const start=s.indexOf("  b.addFunc('qsearch'"),end=s.indexOf('  // 14. runProbCut',start);
if(start<0||end<0)throw Error('Missing qsearch');
let q=s.slice(start,end);
q=patch(q,"['legalCount', T_I32], ['bestQScore', T_I32], ['bestQMove', T_I32], ['score', T_I32]",
"['legalCount', T_I32], ['bestQScore', T_I32], ['bestQMove', T_I32], ['score', T_I32], ['auditCache',T_I32], ['auditFull',T_I32], ['auditError',T_I32], ['auditPawnIdx',T_I32]");
function audit(high){
 const k=high?'High':'Low',key=high?'high':'low';
 const error=high?"d.sub(d.get('lazy'),d.get('auditFull'))":"d.sub(d.get('auditFull'),d.get('lazy'))";
 const wrong=high?"d.lt(d.get('auditFull'),d.get('beta'))":"d.gt(d.get('auditFull'),d.get('alpha'))";
 return [
 inc(key)+",",
 "d.set('auditPawnIdx',h.pawnTTIdx()),",
 "d.if_(andThen(h.ld8uA(M.pawnTTValid,d.get('auditPawnIdx')),d.i64_eq(h.ld64A(M.pawnTTKey,d.get('auditPawnIdx')),d.gget('pawnHash'))),[",
 inc('eligible'+k)+",",
 "d.if_(d.eqz(d.and("+g('eligible'+k)+",d.i32(31))),[",
 inc('sample'+k)+",",
 "d.set('auditCache',d.gget('evalCacheEnabled')),",
 "d.gset('evalCacheEnabled',d.i32(0)),",
 "d.set('auditFull',d.add(d.call('evaluateMiss',d.i32(0)),d.get('corr'))),",
 "d.gset('evalCacheEnabled',d.get('auditCache')),",
 "d.set('auditError',"+error+"),",
 set('max'+k+'Error',"d.max32("+g('max'+k+'Error')+",d.get('auditError'))")+",",
 "d.if_(d.gt(d.get('auditError'),d.get('lazyMargin')),["+inc('bound'+k)+"]),",
 "d.if_("+wrong+",["+inc('wrong'+k)+"]),",
 ...(!high?["d.if_(d.le(d.get('qDepth'),d.i32(0)),["+inc('lowHorizon')+",d.if_("+wrong+",["+inc('wrongLowHorizon')+"])])"]:[]),
 "])","]),"
 ].join('\n              ');
}
q=patch(q,"d.ret(d.sub(d.get('lazy'), d.get('lazyMargin')))",""+audit(true)+"\n              d.ret(d.sub(d.get('lazy'), d.get('lazyMargin')))");
q=patch(q,"d.if_(d.le(d.get('qDepth'), d.i32(0)), [d.ret(d.add(d.get('lazy'), d.get('lazyMargin')))]),",audit(false)+"\n              d.if_(d.le(d.get('qDepth'), d.i32(0)), [d.ret(d.add(d.get('lazy'), d.get('lazyMargin')))]),");
s=s.slice(0,start)+q+s.slice(end);
s=patch(s,"    d.gset('nodeCount', d.i32(0)),","    d.gset('nodeCount', d.i32(0)),\n"+counters.map(k=>"    "+set(k,"d.i32(0)")+",").join('\n'));
const exp="  b.addFunc('getLazyAudit',[['index',T_I32]],T_I32,[],()=>d.seq(\n"+counters.map((k,i)=>"    d.if_(d.eq(d.get('index'),d.i32("+i+")),[d.ret("+g(k)+")]),").join('\n')+"\n    d.i32(0)\n  ),true);\n";
s=patch(s,"  b.addFunc('getNodeCount'",exp+"  b.addFunc('getNodeCount'");
write('wasm_v64_search.cjs',s);
const model=path.resolve(dir,'..','models','v6_5.js');
let js=fs.readFileSync(model,'utf8');
js=patch(js,'        nodes: totalNodes,','        nodes: totalNodes,\n        nativeProfile: Object.fromEntries('+JSON.stringify(counters)+'.map((k,i)=>[k,W.getLazyAudit(i)])),');
fs.writeFileSync(model,js);
console.log('Lazy cutoff audit installed.');
