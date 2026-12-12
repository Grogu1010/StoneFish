'use strict';
// Diagnostic-only histogram of one-ply razor scout outcomes and node cost.
// Use the free region after capture history, before pawn TT.
const fs=require('node:fs'),assert=require('node:assert/strict'),path=require('node:path');
const lp=path.join(__dirname,'wasm_v64_layout.cjs'),sp=path.join(__dirname,'wasm_v64_search.cjs');
let l=fs.readFileSync(lp,'utf8'),s=fs.readFileSync(sp,'utf8');
function once(s,a,b){assert.equal(s.split(a).length,2,a);return s.replace(a,()=>b);}
l=once(l,"  // Hash tables","  razorAudit:0x7E400, // 48*5*i32 = 960B, diagnostics only\n  // Hash tables");
s=once(s,"['R', T_I32], ['score', T_I32], ['rfpBase', T_I32]","['R', T_I32], ['score', T_I32], ['razorAuditStart',T_I32], ['razorAuditIndex',T_I32], ['razorAuditGap',T_I32], ['rfpBase', T_I32]");
const a="d.gset('razorOneProbes',d.add(d.gget('razorOneProbes'),d.i32(1))),\n              d.set('score',d.call('qsearch',d.get('alpha'),d.add(d.get('alpha'),d.i32(1)),d.get('ply'),d.i32(6))),";
assert.equal(s.split(a).length,3);
const blocks=s.split(a);
function injection(site){
 const gap=site===0?"d.sub(d.get('alpha'),d.add(d.add(d.get('lazy'),d.get('lazyMargin')),d.i32(150)))":"d.sub(d.get('alpha'),d.add(d.get('staticEval'),d.i32(150)))";
 const bump=(field,amount)=>"h.st32A(M.razorAudit,d.add(d.get('razorAuditIndex'),d.i32("+field+")),d.add(h.ld32A(M.razorAudit,d.add(d.get('razorAuditIndex'),d.i32("+field+"))),"+amount+"))";
 const cost="d.sub(d.gget('nodeCount'),d.get('razorAuditStart'))";
 const phase="d.mul(d.i32(8),d.ifVal(d.le(d.gget('incPhase'),d.i32(6)),T_I32,d.i32(0),d.ifVal(d.le(d.gget('incPhase'),d.i32(14)),T_I32,d.i32(1),d.i32(2))))";
 const band="d.mul(d.i32(2),d.ifVal(d.lt(d.get('razorAuditGap'),d.i32(32)),T_I32,d.i32(0),d.ifVal(d.lt(d.get('razorAuditGap'),d.i32(96)),T_I32,d.i32(1),d.ifVal(d.lt(d.get('razorAuditGap'),d.i32(192)),T_I32,d.i32(2),d.i32(3)))))";
 return `d.set('razorAuditGap',${gap}),
              d.set('razorAuditIndex',d.mul(d.i32(5),d.add(d.i32(${site*24}),d.add(${phase},d.add(${band},d.ne(d.get('ttBest'),d.i32(0))))))),
              d.set('razorAuditStart',d.gget('nodeCount')),
              ${bump(0,"d.i32(1)")},
              ${a}
              d.if_(d.gget('abortSearch'),[${bump(4,"d.i32(1)")}],[
                d.if_(d.gt(d.get('score'),d.get('alpha')),[
                  ${bump(1,"d.i32(1)")},${bump(3,cost)}
                ],[${bump(2,cost)}])
              ]),`;
}
s=blocks[0]+injection(0)+blocks[1]+injection(1)+blocks[2];
s=once(s,"    d.gset('razorOneProbes',d.i32(0)),d.gset('razorOneRescues',d.i32(0)),","    d.gset('razorOneProbes',d.i32(0)),d.gset('razorOneRescues',d.i32(0)),\n    d.memoryClear(M.razorAudit,960),");
s=once(s,"  // 21. Utility / stats / reset exports",`  b.addFunc('getRazorAudit',[['i',T_I32],['j',T_I32]],T_I32,[],()=>d.seq(
    d.if_(d.or(d.geu(d.get('i'),d.i32(48)),d.geu(d.get('j'),d.i32(5))),[d.ret(d.i32(-1))]),
    h.ld32A(M.razorAudit,d.add(d.mul(d.get('i'),d.i32(5)),d.get('j')))
  ),true);

  // 21. Utility / stats / reset exports`);
fs.writeFileSync(lp,l);fs.writeFileSync(sp,s);
