'use strict';
// Preserve the caller's static-evaluation stack entry across same-ply
// verification recursion; recursive calls may overwrite this shared slot.
const fs=require('node:fs'),path=require('node:path');
const p=path.resolve(__dirname,'wasm_v64_search.cjs');
let s=fs.readFileSync(p,'utf8');
const a=s.indexOf("  b.addFunc('alphaBeta',"),z=s.indexOf("  b.addFunc('searchDepth',",a);
if(a<0||z<0)throw Error('alphaBeta bounds');
let q=s.slice(a,z);
const anchor="['singularBeta', T_I32], ['singularDepth', T_I32], ['vScore', T_I32],";
if(q.split(anchor).length!==2)throw Error('missing local anchor');
q=q.replace(/^([ \t]*)d\.set\('(vScore|sc)', d\.call\('alphaBeta', ([^\n]+),\n([^\n]+)\),$/gm,(line,indent,local,depth,args)=>{
let n=0;
q=q.replace(/^(\s*)d\.set\('(vScore|sc)', d\.call\('alphaBeta', (d\.sub\(d\.sub\(d\.get\('depth'\), d\.i32\(1\)\), d\.get\('R'\)\)|d\.get\('singularDepth'\)),\n([^\n]+)\),$/gm,(line,indent,local,depth,args)=>{
 if(!depth.startsWith("d.sub(d.sub(d.get('depth'), d.i32(1)), d.get('R'))")&&!depth.startsWith("d.get('singularDepth')"))throw Error('unexpected verification depth');
 if(!args.includes("d.get('ply'), d.i32(0), d.get('prevMove')"))throw Error('not same ply');
 n++;
 return indent+"d.set('callerStatic',h.ld32A(M.staticEvalStack,d.get('ply'))),\n"+line+"\n"+indent+"h.st32A(M.staticEvalStack,d.get('ply'),d.get('callerStatic')),";
});
if(n!==3)throw Error('expected three same-ply verification calls, got '+n);
fs.writeFileSync(p,s.slice(0,a)+q+s.slice(z));
console.log('Preserve caller static evaluation at all '+n+' same-ply verification sites');
