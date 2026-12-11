'use strict';
// Diagnostic kernel counters. The candidate and control must produce
// identical fixed-work results. Never use this instrumented kernel in games.
const fs=require('node:fs'),path=require('node:path');
const dir=__dirname;
const counters=['qNodes','mainNodes','qCheck','mainCheck','qTTProbeHits','mainTTProbeHits','qTTCut','mainTTCut','evalMissCalls','ttStores','nullAttempts','singularAttempts','probCutAttempts','qGenerated','capGenerated','quietGenerated'];
const read=f=>fs.readFileSync(path.join(dir,f),'utf8');
const write=(f,s)=>fs.writeFileSync(path.join(dir,f),s);
function replace(s,from,to,n=1){if(s.split(from).length!==n+1)throw Error('Profile anchor mismatch '+from);return s.replaceAll(from,to);}
const inc=(name,amount='d.i32(1)')=>"d.gset('prof_"+name+"', d.add(d.gget('prof_"+name+"'), "+amount+"))";
let l=read('wasm_v64_layout.cjs');
l=replace(l,"    ['nodeCount', 0],",counters.map(k=>"    ['prof_"+k+"', 0],").join('\n')+"\n    ['nodeCount', 0],");
write('wasm_v64_layout.cjs',l);
let s=read('wasm_v64_search.cjs');
const qStart=s.indexOf("  b.addFunc('qsearch'"),qEnd=s.indexOf('  // 14. runProbCut',qStart);
const mStart=s.indexOf("  b.addFunc('alphaBeta'"),mEnd=s.indexOf('  // 16.',mStart);
if(Math.min(qStart,qEnd,mStart,mEnd)<0)throw Error('Missing native sections');
function section(src,prefix){
 const node="d.gset('nodeCount', d.add(d.gget('nodeCount'), d.i32(1))),";
 src=replace(src,node,node+'\n    '+inc(prefix+'Nodes')+',');
 src=replace(src,"d.set('inCheck', checkAtPly()),","d.set('inCheck', checkAtPly()),\n    "+inc(prefix+'Check',"d.get('inCheck')")+',');
 src=replace(src,"emitTTProbe(),","emitTTProbe(),\n    "+inc(prefix+'TTProbeHits',"d.get('ttHit')")+',');
 const ret="d.ret(d.get('ttVal'))";
 src=replace(src,ret,inc(prefix+'TTCut')+', '+ret,prefix==='q'?3:4);
 return src;
}
let q=section(s.slice(qStart,qEnd),'q');
q=replace(q,"d.set('count', d.call('generatePseudoMoves', d.get('ply'), d.eqz(d.get('inCheck')))),","d.set('count', d.call('generatePseudoMoves', d.get('ply'), d.eqz(d.get('inCheck')))),\n    "+inc('qGenerated',"d.get('count')")+',');
let m=section(s.slice(mStart,mEnd),'main');
m=replace(m,"d.call('makeNullMove', d.get('ply')),",inc('nullAttempts')+",\n              d.call('makeNullMove', d.get('ply')),",2);
m=replace(m,"d.set('sc', d.call('alphaBeta', d.get('singularDepth')",inc('singularAttempts')+",\n        d.set('sc', d.call('alphaBeta', d.get('singularDepth')");
m=replace(m,"d.set('score', d.call('runProbCut',",inc('probCutAttempts')+",\n          d.set('score', d.call('runProbCut',");
m=replace(m,"d.set('capCount', d.call('generatePseudoMoves', d.get('ply'), d.i32(1))),","d.set('capCount', d.call('generatePseudoMoves', d.get('ply'), d.i32(1))),\n    "+inc('capGenerated',"d.get('capCount')")+',');
m=replace(m,"d.set('qLen', d.call('generateQuietMoves', d.get('ply'))),","d.set('qLen', d.call('generateQuietMoves', d.get('ply'))),\n        "+inc('quietGenerated',"d.get('qLen')")+',',2);
s=s.slice(0,qStart)+q+s.slice(qEnd,mStart)+m+s.slice(mEnd);
s=replace(s,"    d.set('p0', h.ttBucketPtr(d.get('ttBucket'))),","    "+inc('ttStores')+",\n    d.set('p0', h.ttBucketPtr(d.get('ttBucket'))),");
s=replace(s,"    d.gset('nodeCount', d.i32(0)),","    d.gset('nodeCount', d.i32(0)),\n"+counters.map(k=>"    d.gset('prof_"+k+"',d.i32(0)),").join('\n'));
const exportLine="  b.addFunc('getNativeProfile', [['index', T_I32]], T_I32, [], () => d.seq(\n"+counters.map((k,i)=>"    d.if_(d.eq(d.get('index'),d.i32("+i+")),[d.ret(d.gget('prof_"+k+"'))]),").join('\n')+"\n    d.i32(0)\n  ),true);\n";
s=replace(s,"  b.addFunc('getNodeCount'",exportLine+"  b.addFunc('getNodeCount'");
write('wasm_v64_search.cjs',s);
let e=read('wasm_v64_eval.cjs');
const p=e.indexOf("  b.addFunc('evaluateMiss'"),first=e.indexOf("  ], () => d.seq(",p);
if(p<0||first<0)throw Error('Evaluation profile anchor mismatch');
const pos=first+"  ], () => d.seq(".length;
e=e.slice(0,pos)+"\n    "+inc('evalMissCalls')+","+e.slice(pos);
write('wasm_v64_eval.cjs',e);
const model=path.resolve(dir,'..','models','v6_5.js');
let js=fs.readFileSync(model,'utf8');
js=replace(js,'        nodes: totalNodes,','        nodes: totalNodes,\n        nativeProfile: Object.fromEntries('+JSON.stringify(counters)+'.map((k,i)=>[k,W.getNativeProfile(i)])),');
fs.writeFileSync(model,js);
console.log('Native profile instrumentation installed.');
