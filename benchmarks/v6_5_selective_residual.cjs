'use strict';
// Preregistered fresh validation of one selective residual rule. No tuning on this sample.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const [fresh,prior1,prior2,prior3,prior4,...files]=process.argv.slice(2);assert.equal(files.length,3);
function load(dir,n){const f=fs.readdirSync(dir).filter(x=>/^teacher-\d+\.json$/.test(x)).sort();assert.equal(f.length,n);const a=f.map(x=>JSON.parse(fs.readFileSync(path.join(dir,x),'utf8')));assert.equal(new Set(a.map(x=>x.shard)).size,n);return a.flatMap(x=>x.rows);}
const old=[...load(prior1,8),...load(prior2,8),...load(prior3,4),...load(prior4,4)],oldGroups=new Set(old.map(r=>r.group)),key=r=>r.fen.split(' ').slice(0,4).join(' '),oldKeys=new Set(old.map(key)),seen=new Set();
const rows=load(fresh,4).filter(r=>{const k=key(r);if(oldGroups.has(r.group)||oldKeys.has(k)||seen.has(k))return false;seen.add(k);return true;});assert.ok(rows.length>=2000&&new Set(rows.map(r=>r.group)).size>=60);
const common=['StonefishChess.js','ARMX/ARMX-preview.js','ARMX/ARMX.js','ARMX/ARMX_1_1.js','ARMX/ARMX_1_5.js','ARMX/ARMX_1_5_Ultra.js','models/v6_2.js','models/v6_2_zero.js','models/v6_4.js'].map(f=>fs.readFileSync(f,'utf8')).join('\n;\n');
function instance(file){const c=vm.createContext({console,performance,atob,btoa,TextEncoder,TextDecoder,setTimeout,clearTimeout});vm.runInContext(common+'\n;\n'+fs.readFileSync(file,'utf8')+'\n;globalThis.Chess=Chess;',c);return c;}
const cs=files.map(instance),names=['CloseProof','StaticContext','PackedV4','Selective'];
let eligible=0,skipped=0;
// Freeze rule before seeing fresh data: no neural correction below 50cp;
// linear ramp 50..200cp, unchanged beyond 200cp. Integer truncation matches WASM.
function blank(){return {n:0,changed:0,signFlips:0,goodFlips:0,badFlips:0,deltaAbs:0,maxCorrection:0,sums:names.map(()=>({abs:0,sq:0,sign:0,bias:0}))};}
const buckets=new Map(),groups=new Map();function add(map,k,r,values){if(!map.has(k))map.set(k,blank());const b=map.get(k);b.n++;const d=values[2]-values[0];b.changed+=Number(d!==0);b.deltaAbs+=Math.abs(d);b.maxCorrection=Math.max(b.maxCorrection,Math.abs(d));const sg0=Math.sign(values[0]),sg2=Math.sign(values[2]),sgT=Math.sign(r.target);b.signFlips+=Number(sg0!==sg2);b.goodFlips+=Number(sg0!==sgT&&sg2===sgT);b.badFlips+=Number(sg0===sgT&&sg2!==sgT);values.forEach((v,i)=>{const e=v-r.target,s=b.sums[i];s.abs+=Math.abs(e);s.sq+=e*e;s.sign+=Number(Math.sign(v)===sgT);s.bias+=e;});}
for(const r of rows){
 const g=new cs[0].Chess(r.fen),values=cs.map(c=>c.stonefishV65EvaluateRaw(new c.Chess(r.fen)));
 assert.equal(values[0],r.raw,'Frozen teacher input mismatch '+r.fen);assert.equal(values[0],values[1],'Classical evaluator mismatch '+r.fen);assert.ok(Math.abs(values[2]-values[0])<=150);
 let ph=0;for(const p of g.boardState)if(p)ph+=[0,1,1,2,4,0][Math.abs(p)-1];
 const phase=ph<=6?'protected-endgame':ph<=14?'late-middle':ph<=20?'middle':'opening';
 if(ph<=6)assert.equal(values[0],values[2]);
 const mag=Math.abs(values[0]);
 const scale=Math.max(0,Math.min(150,mag-50));
 values.push(values[0]+Math.trunc((values[2]-values[0])*scale/150));
 const pc=[...g.boardState].filter(p=>p&&Math.abs(p)!==6);if(ph>6&&mag<=1200&&pc.some(p=>p>0)&&pc.some(p=>p<0)){eligible++;skipped+=Number(mag<=50);}
 const magnitude=Math.abs(values[0])<=50?'0-50':Math.abs(values[0])<=150?'51-150':Math.abs(values[0])<=400?'151-400':'401+';
 for(const k of ['all','phase:'+phase,'raw-magnitude:'+magnitude])add(buckets,k,r,values);
 add(groups,r.group,r,values);
}
function describe(b){return {n:b.n,changed:b.changed,signFlips:b.signFlips,goodFlips:b.goodFlips,badFlips:b.badFlips,meanAbsCorrection:b.deltaAbs/b.n,maxCorrection:b.maxCorrection,metrics:Object.fromEntries(names.map((n,i)=>[n,{mae:b.sums[i].abs/b.n,rmse:Math.sqrt(b.sums[i].sq/b.n),signAgreement:b.sums[i].sign/b.n,bias:b.sums[i].bias/b.n}]))};}
for(const [k,b] of buckets)console.log(JSON.stringify({type:'bucket',bucket:k,...describe(b)}));
const all=describe(buckets.get('all')),m=all.metrics,base=m.StaticContext,full=m.PackedV4,c=m.Selective;
const gate=c.mae<=base.mae*.95&&c.mae<=full.mae&&c.rmse<=base.rmse&&c.signAgreement>=base.signAgreement-.01&&c.signAgreement>=full.signAgreement&&eligible>0&&skipped/eligible>=.15;
console.log(JSON.stringify({type:'summary',...all,groups:groups.size,eligible,skipped,skipFraction:skipped/eligible,gate,note:'Fresh disjoint validation of single frozen selective rule; inference skipping potential only, not measured live speed or match strength.'}));
