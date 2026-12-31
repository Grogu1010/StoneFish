'use strict'
process.env.WAREHOUSE_RUN_ID='1'
const assert=require('node:assert/strict')
const {initial,stage,control,finish,pending,recovered}=require('./cloud.cjs')
const s=initial()
const game={i:0,side:'white',outcome:'draw',moves:[['e2e4'],['e7e5'],['g1f3'],['b8c6'],['f1c4']],
  trace:[{score:15},{score:-40},{score:-80}],cuts:[0,2,4].map(ply=>({ply,randomCalls:0,prior:null}))}
s.base=[game,{...game,i:1,cuts:undefined}]
s.generation=2
stage(s,'Candidate',[0,1],{...s.champion,rules:[[['score','<=',-20]]],wide:[false]})
const p=control(s).prefixes
assert.equal(p[0].ply,2)
assert.deepEqual(p[0].trace,[game.trace[0]])
assert.deepEqual(p[0].moves,game.moves.slice(0,2))
assert.equal(p[1],undefined)
assert.deepEqual(control({...s,phase:'Verification'}).prefixes,{})
assert.deepEqual(control({...s,phase:'Holdout'}).prefixes,{})
assert.deepEqual(control({...s,model:s.champion}).prefixes,{})
const saved=s.stage
finish(s,new Map([[0,{...game,skipped:2,outcome:'white'}],[1,s.base[1]]]))
assert.equal(s.best,1)
assert.equal(s.stage,saved+1)
assert.deepEqual(pending(s),[0])
assert.deepEqual(control(s).prefixes,{})
const restart=JSON.parse(JSON.stringify(s))
const rows=recovered(restart)
assert.deepEqual([...rows.keys()],[1])
rows.set(0,{...game,trace:[],outcome:'black'})
restart.base[1].trace=[]
rows.get(1).trace=[]
finish(restart,rows)
assert.equal(restart.best,1)
assert.equal(restart.history[0].accepted,false)
const confirmed=recovered(s)
confirmed.set(0,{...game,trace:[],outcome:'white'})
confirmed.get(1).trace=[]
finish(s,confirmed)
assert.equal(s.best,2)
assert(!s.base.some(g=>g.skipped))
console.log('Prefix, fallback, checkpoint recovery, rejection and promotion tests passed')

const fs=require('node:fs'),vm=require('node:vm'),cp=require('node:child_process'),path=require('node:path')
const dir=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'prefix-test-'))
try{
  for(const folder of ['models','native/v7','warehouse'])fs.mkdirSync(path.join(dir,folder),{recursive:true})
  const put=(p,v)=>fs.writeFileSync(path.join(dir,p),v)
  const chess=fs.readFileSync(path.join(__dirname,'../StonefishChess.js'),'utf8')
  put('StonefishChess.js',chess)
  put('warehouse/game.cjs',fs.readFileSync(path.join(__dirname,'game.cjs')))
  for(const n of ['1','2','3','4','4_5','5','6_7'])put('models/v'+n+'.js','')
  put('test-worker.js','function seededRandom(){return ()=>0} function applyVariedOpening(){} function commitChosenMove(g,m){g.move(m)};self.onmessage')
  put('native/v7/rule-policy.cjs','module.exports={policy:()=>()=>({})}')
  put('native/v7/index.cjs',`exports.create=()=>({reset(){},last:{nodes:1,depth:1,stopReason:'forced'},move(g){
    const u=['f2f3','e7e5','g2g4','d8h4'][g.historyStack.length]
    if(process.env.SKIP && g.historyStack.length<2)throw Error('Repeated a search')
    return g.moves({verbose:true}).find(m=>m.from+m.to===u)
  }})`)
  put('model.json','{}')
  const job={seed:1,games:2,i:0,opponent:'Gravity I',root:dir,model:path.join(dir,'model.json')}
  function run(){
    put('job',JSON.stringify(job))
    cp.execFileSync(process.execPath,['warehouse/game.cjs','play','job'],{cwd:dir,env:{...process.env,SKIP:job.prefix?'yes':''}})
    return JSON.parse(fs.readFileSync(path.join(dir,'job.result')))
  }
  const full=run()
  job.prefix={...p[0],fen:full.fen,openingIndex:full.openingIndex,moves:full.moves.slice(0,2)}
  const fast=run()
  assert.equal(fast.skipped,2)
  assert.equal(fast.outcome,'black')
  assert.deepEqual(fast.moves,full.moves)
  assert.equal(fast.plies,full.plies)
  console.log('Real chess board, scripted mate: two searches skipped, identical game')
}finally{fs.rmSync(dir,{recursive:true,force:true})}
