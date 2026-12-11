'use strict';
// Counterfactual audit: only sample non-PV qsearch lazy evaluations
// with a verified pawn-cache hit, including those currently NOT cut off.
// Never change the decision or warm the full-eval cache.
const fs=require('node:fs'),path=require('node:path');
const margins=[80,120,160,200],bands=['end','mid','early'];
const counters=['eligible','sampled',...bands.flatMap(b=>['sample_'+b,...margins.flatMap(m=>['extra_'+b+'_'+m,'wrong_'+b+'_'+m])])];
const read=f=>fs.readFileSync(path.join(__dirname,f),'utf8'),write=(f,s)=>fs.writeFileSync(path.join(__dirname,f),s);
function patch(s,a,b){if(s.split(a).length!==2)throw Error('LazyMarginAudit anchor '+a);return s.replace(a,b);}
const get=k=>"d.gget('marginAudit_"+k+"')",set=(k,v)=>"d.gset('marginAudit_"+k+"',"+v+")",inc=k=>set(k,"d.add("+get(k)+",d.i32(1))");
let layout=read('wasm_v64_layout.cjs');
layout=patch(layout,"    ['nodeCount', 0],",counters.map(k=>"    ['marginAudit_"+k+"',0],").join('\n')+"\n    ['nodeCount', 0],");
write('wasm_v64_layout.cjs',layout);
let s=read('wasm_v64_search.cjs'),start=s.indexOf("  b.addFunc('qsearch'"),end=s.indexOf('  // 14. runProbCut',start);
if(start<0||end<0)throw Error('Missing qsearch');
let q=s.slice(start,end);
q=patch(q,"['legalCount', T_I32], ['bestQScore', T_I32], ['bestQMove', T_I32], ['score', T_I32]",
"['legalCount', T_I32], ['bestQScore', T_I32], ['bestQMove', T_I32], ['score', T_I32], ['auditCache',T_I32], ['auditFull',T_I32], ['auditPawnIdx',T_I32]");
const bandExpr={end:"d.le(d.gget('incPhase'),d.i32(6))",mid:"d.and(d.gt(d.gget('incPhase'),d.i32(6)),d.le(d.gget('incPhase'),d.i32(14)))",early:"d.gt(d.gget('incPhase'),d.i32(14))"};
const blocks=bands.map(b=>"d.if_("+bandExpr[b]+",[\n"+inc('sample_'+b)+",\n"+margins.map(m=>"d.if_(d.and(d.lt(d.sub(d.get('lazy'),d.get('lazyMargin')),d.get('beta')),d.ge(d.sub(d.get('lazy'),d.i32("+m+")),d.get('beta'))),["+inc('extra_'+b+'_'+m)+",d.if_(d.lt(d.get('auditFull'),d.get('beta')),["+inc('wrong_'+b+'_'+m)+"])])").join(',\n')+"\n])").join(',\n');
const audit=`d.set('auditPawnIdx',h.pawnTTIdx()),
          d.if_(andThen(d.eqz(d.get('isPV')),andThen(h.ld8uA(M.pawnTTValid,d.get('auditPawnIdx')),d.i64_eq(h.ld64A(M.pawnTTKey,d.get('auditPawnIdx')),d.gget('pawnHash')))),[
            ${inc('eligible')},
            d.if_(d.eqz(d.and(${get('eligible')},d.i32(15))),[
              ${inc('sampled')},
              d.set('auditCache',d.gget('evalCacheEnabled')),
              d.gset('evalCacheEnabled',d.i32(0)),
              d.set('auditFull',d.add(d.call('evaluateMiss',d.i32(0)),d.get('corr'))),
              d.gset('evalCacheEnabled',d.get('auditCache')),
              ${blocks}
            ])
          ]),
          `;
const key="d.if_(d.ge(d.sub(d.get('lazy'), d.get('lazyMargin')), d.get('beta')), [";
q=patch(q,key,audit+key);
s=s.slice(0,start)+q+s.slice(end);
s=patch(s,"    d.gset('nodeCount', d.i32(0)),","    d.gset('nodeCount', d.i32(0)),\n"+counters.map(k=>"    "+set(k,"d.i32(0)")+",").join('\n'));
const exp="  b.addFunc('getMarginAudit',[['index',T_I32]],T_I32,[],()=>d.seq(\n"+counters.map((k,i)=>"    d.if_(d.eq(d.get('index'),d.i32("+i+")),[d.ret("+get(k)+")]),").join('\n')+"\n    d.i32(0)\n  ),true);\n";
s=patch(s,"  b.addFunc('getNodeCount'",exp+"  b.addFunc('getNodeCount'");
write('wasm_v64_search.cjs',s);
const model=path.resolve(__dirname,'..','models','v6_5.js');
let js=fs.readFileSync(model,'utf8');
js=patch(js,'        nodes: totalNodes,','        nodes: totalNodes,\n        nativeProfile: Object.fromEntries('+JSON.stringify(counters)+'.map((k,i)=>[k,W.getMarginAudit(i)])),');
fs.writeFileSync(model,js);
