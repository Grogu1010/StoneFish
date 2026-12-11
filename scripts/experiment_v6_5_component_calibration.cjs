'use strict';
// Offline instrumentation or production scaling of six existing nonlazy
// evaluation terms. No new board scans, no learned position lookup.
const fs=require('node:fs'),path=require('node:path');
const p=path.join(__dirname,'wasm_v64_eval.cjs'),lp=path.join(__dirname,'wasm_v64_layout.cjs');
const mode=process.argv[2];if(!['audit','production'].includes(mode))throw Error('mode');
const weights=mode==='production'?JSON.parse(fs.readFileSync(process.argv[3],'utf8')).weights:Array(6).fill(100);
if(weights.length!==6||weights.some(x=>!Number.isInteger(x)||x<50||x>150))throw Error('weights');
let src=fs.readFileSync(p,'utf8'),layout=fs.readFileSync(lp,'utf8');
const start=src.indexOf("  b.addFunc('evaluateMiss'"),end=src.indexOf('  // Two adjacent entries',start);
if(start<0||end<0)throw Error('eval bounds');
let s=src.slice(start,end);
function patch(a,b){if(s.split(a).length!==2)throw Error('Component anchor '+a);s=s.replace(a,b);}
const apply=(i,expr)=>mode==='audit'?'d.gget(\'component'+i+'\')':weights[i]===100?expr:'d.div(d.mul('+expr+',d.i32('+weights[i]+')),d.i32(100))';
function record(i,expr){return mode==='audit'?"d.gset('component"+i+"',"+expr+"),\n    ":"";}
const opening="d.call('evaluateOpeningAndShield',\n      d.get('phase'), d.get('wMinorsHome'), d.get('bMinorsHome'), d.get('wQueenSq'), d.get('bQueenSq'),\n      d.get('wFiles'), d.get('bFiles'), d.get('wPawnAtk'), d.get('bPawnAtk'))";
patch("d.set('mg', d.add(d.get('mg'), "+opening+"))",record(0,opening)+"d.set('mg', d.add(d.get('mg'), "+apply(0,opening)+"))");
const a=s.indexOf("      d.call('evaluatePins',"),z=s.indexOf("    // Optional space",a);
if(a<0||z<0)throw Error('pins/mobility');
let t=s.slice(a,z);
for(const [i,field,term] of [[1,'mg','evalResMg'],[2,'eg','evalResEg'],[3,'mg','evalResMg'],[4,'eg','evalResEg']]){
 const expr="d.gget('"+term+"')",key="d.set('"+field+"', d.add(d.get('"+field+"'), "+expr+"))";
 const at=t.indexOf(key);if(at<0)throw Error('missing stage '+i);
 const replacement=record(i,expr)+"d.set('"+field+"', d.add(d.get('"+field+"'), "+apply(i,expr)+"))";
 // Prevent the second stage replacing the same unchanged first term.
 t=t.slice(0,at)+replacement.replaceAll("d.set('"+field+"'", "d.set( '"+field+"'")+t.slice(at+key.length);
}
s=s.slice(0,a)+t+s.slice(z);
const space="d.call('evaluateSpaceAndLevers', d.get('wPawnAtk'), d.get('bPawnAtk'))";
patch("d.set('mg', d.add(d.get('mg'), "+space+"))",record(5,space)+"d.set('mg', d.add(d.get('mg'), "+apply(5,space)+"))");
if(mode==='audit'){
 const reset=Array.from({length:6},(_,i)=>"    d.gset('component"+i+"',d.i32(0)),").join('\n');
 patch("    d.set('mg', d.gget('incMg')),",reset+"\n    d.set('mg', d.gget('incMg')),");
 const g="    ['nodeCount', 0],";
 if(layout.split(g).length!==2)throw Error('global anchor');
 layout=layout.replace(g,Array.from({length:6},(_,i)=>"    ['component"+i+"',0],").join('\n')+"\n"+g);
 const exportCode="  b.addFunc('debugEvalComponent',[['i',T_I32]],T_I32,[],()=>d.seq(\n"+Array.from({length:6},(_,i)=>"    d.if_(d.eq(d.get('i'),d.i32("+i+")),[d.ret(d.gget('component"+i+"'))]),").join('\n')+"\n    d.i32(0)\n  ),true);\n";
 src=src.slice(0,start)+s+exportCode+src.slice(end);
 const mp=path.join(__dirname,'..','models','v6_5.js');
 let js=fs.readFileSync(mp,'utf8');
 const anchor="        return W.evaluate();\n      },\n      stonefishV65ResetSearch()";
 if(js.split(anchor).length!==2)throw Error('raw wrapper anchor');
 js=js.replace(anchor,"        W.clearEvalCache();\n        const raw=W.evaluate();\n        scope.__evalComponents=Array.from({length:6},(_,i)=>W.debugEvalComponent(i));\n        return raw;\n      },\n      stonefishV65ResetSearch()");
 fs.writeFileSync(mp,js);
}else src=src.slice(0,start)+s+src.slice(end);
fs.writeFileSync(p,src);fs.writeFileSync(lp,layout);
