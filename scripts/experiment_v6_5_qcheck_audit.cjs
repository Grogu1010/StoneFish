'use strict';
// Diagnostic: sample retained delta-pruned pseudo-captures, check legal
// status and actual child check. Search selection remains identical.
const fs=require('node:fs'),assert=require('node:assert/strict'),path=require('node:path');
const lp=path.join(__dirname,'wasm_v64_layout.cjs'),sp=path.join(__dirname,'wasm_v64_search.cjs');
function once(s,a,b){assert.equal(s.split(a).length,2,a);return s.replace(a,()=>b);}
let l=fs.readFileSync(lp,'utf8'),s=fs.readFileSync(sp,'utf8');
l=once(l,"['qCheckDeltaKeeps',0],","['qCheckDeltaKeeps',0], ['qAuditSampled',0], ['qAuditLegal',0], ['qAuditChecks',0], ['qAuditNonchecks',0], ['qAuditIllegal',0],");
fs.writeFileSync(lp,l);
const a=s.indexOf("  b.addFunc('qsearch',"),z=s.indexOf("  // 14. runProbCut",a);assert.ok(a>=0&&z>a);
let q=s.slice(a,z);
const anchor="          d.gset('qCheckDeltaKeeps',d.add(d.gget('qCheckDeltaKeeps'),d.i32(1)))";
q=once(q,anchor,anchor+`,
          d.if_(d.eqz(d.and(d.gget('qCheckDeltaKeeps'),d.i32(255))),[
            d.gset('qAuditSampled',d.add(d.gget('qAuditSampled'),d.i32(1))),
            d.if_(d.call('makeMove',d.get('m'),d.get('ply'),d.i32(0)),[
              d.gset('qAuditLegal',d.add(d.gget('qAuditLegal'),d.i32(1))),
              d.if_(checkChild(d.add(d.get('ply'),d.i32(1))),[
                d.gset('qAuditChecks',d.add(d.gget('qAuditChecks'),d.i32(1)))
              ],[
                d.gset('qAuditNonchecks',d.add(d.gget('qAuditNonchecks'),d.i32(1)))
              ]),
              d.call('unmakeMove',d.get('m'),d.get('ply'))
            ],[
              d.gset('qAuditIllegal',d.add(d.gget('qAuditIllegal'),d.i32(1)))
            ])
          ])`);
s=s.slice(0,a)+q+s.slice(z);
const counters=['qAuditSampled','qAuditLegal','qAuditChecks','qAuditNonchecks','qAuditIllegal'];
s=once(s,"    d.gset('qCheckDeltaKeeps',d.i32(0)),","    d.gset('qCheckDeltaKeeps',d.i32(0)),\n"+counters.map(k=>"    d.gset('"+k+"',d.i32(0)),").join('\n'));
s=once(s,"  // 21. Utility / stats / reset exports",counters.map(k=>"  b.addFunc('get"+k+"',[],T_I32,[],()=>d.gget('"+k+"'),true);").join('\n')+"\n  // 21. Utility / stats / reset exports");
fs.writeFileSync(sp,s);
