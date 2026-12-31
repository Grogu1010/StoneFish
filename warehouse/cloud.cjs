'use strict'
const fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process'),assert=require('node:assert/strict')
const {discover,win,hits}=require('./search.cjs')
process.chdir(path.dirname(__dirname))
const cfg=require('./cloud.json')
const prefix='warehouse-cloud-'+(process.env.GITHUB_RUN_ID||process.env.WAREHOUSE_RUN_ID)
assert(/^warehouse-cloud-[0-9]+$/.test(prefix),'Missing run ID')
assert(Number.isInteger(cfg.games)&&cfg.games>=2&&cfg.games%2===0&&cfg.target>0&&cfg.target<=100)
const all=Array.from({length:cfg.games},(_,i)=>i), deadline=Date.now()+Number(process.env.WAREHOUSE_MINUTES||335)*60000
const home=path.resolve('.warehouse','cloud-'+prefix)
fs.mkdirSync(home,{recursive:true})
const sleep=ms=>new Promise(r=>setTimeout(r,ms))
const git=(args,input)=>cp.execFileSync('git',args,{input,encoding:'utf8',maxBuffer:128*1024*1024,timeout:120000,stdio:['pipe','pipe','pipe']}).trim()
const ref=name=>'refs/heads/'+prefix+'-'+name
const json=x=>JSON.stringify(x)
const pretty=x=>JSON.stringify(x,null,2)+'\n'
function refs(){
  const raw=git(['ls-remote','--heads','origin',ref('*')])
  return Object.fromEntries(raw.split('\n').filter(Boolean).map(s=>{const [sha,r]=s.split(/\s+/);return [r.slice(ref('').length),sha]}))
}
function fetch(name,sha){
  if(!sha)return null
  git(['fetch','--no-tags','--quiet','origin',ref(name)])
  // FETCH_HEAD may be newer than the listing; use the actual fetched commit.
  return git(['rev-parse','FETCH_HEAD'])
}
function read(sha,file){return JSON.parse(git(['show',sha+':'+file]))}
function publish(name,files,parent,message){
  const tree=git(['mktree'],Object.entries(files).map(([f,v])=>'100644 blob '+git(['hash-object','-w','--stdin'],v)+'\t'+f).join('\n')+'\n')
  const sha=git(['-c','user.name=Warehouse','-c','user.email=warehouse@users.noreply.github.com','commit-tree',tree,'-m',message,...(parent?['-p',parent]:[])])
  for(let i=0;;i++){
    try{git(['push','--quiet','origin',sha+':'+ref(name)]);return sha}
    catch(e){if(refs()[name]===sha)return sha;if(i>=2)throw e;cp.execFileSync('sleep',['3'])}
  }
}
const model0={mode:'hard',maxLossCp:235,rules:[],wide:[]}
const count=rows=>({wins:rows.filter(win).length,draws:rows.filter(g=>g.outcome==='draw').length,losses:rows.filter(g=>!win(g)&&g.outcome!=='draw').length})
const target=rows=>count(rows).wins*100>=cfg.target*cfg.games
function roman(n){let s='';for(const [v,c] of [[1000,'M'],[900,'CM'],[500,'D'],[400,'CD'],[100,'C'],[90,'XC'],[50,'L'],[40,'XL'],[10,'X'],[9,'IX'],[5,'V'],[4,'IV'],[1,'I']])while(n>=v){s+=c;n-=v}return s}
const label=n=>cfg.name+' '+roman(n)
function patch(m){
  const old=fs.readFileSync('native/v7/compact.json','utf8').trimEnd().split('\n'),next=pretty(m).trimEnd().split('\n')
  return ['--- a/native/v7/compact.json','+++ b/native/v7/compact.json','@@ -1,'+old.length+' +1,'+next.length+' @@',...old.map(x=>'-'+x),...next.map(x=>'+'+x),''].join('\n')
}
function initial(){return {stage:1,phase:'Baseline',generation:1,best:1,attempt:0,model:model0,champion:model0,base:[],history:[],tasks:all,status:'Running',verified:null,seen:[]}}
// Only newly appended rules can change a previously accepted decision.
function prefixes(s){
  const out={}
  if(s.phase!=='Candidate'||s.confirming||cfg.opponent!=='Gravity I'||s.model.mode!=='hard'||
     s.champion.mode!=='hard'||s.champion.maxLossCp!==s.model.maxLossCp||
     json(s.model.rules.slice(0,s.champion.rules.length))!==json(s.champion.rules))return out
  const added=s.model.rules.slice(s.champion.rules.length)
  for(const g of s.base){
    if(!s.tasks.includes(g.i)||!Array.isArray(g.cuts)||g.cuts.length!==g.trace.length||g.skipped)continue
    const k=g.trace.findIndex(f=>added.some(r=>hits(f,r)))
    if(k<0)continue
    const cut=g.cuts[k],n=cut?.ply
    if(!Number.isInteger(n)||n<=0||n>=g.moves.length||!Number.isInteger(cut.randomCalls))continue
    out[g.i]={...cut,i:g.i,side:g.side,openingIndex:g.openingIndex,fen:g.fen,
      moves:g.moves.slice(0,n),trace:g.trace.slice(0,k),cuts:g.cuts.slice(0,k)}
  }
  return out
}
function control(s){return {prefixes:prefixes(s),stage:s.stage,phase:s.phase,generation:s.generation,model:s.model,tasks:pending(s),status:s.status,seed:s.phase==='Holdout'?cfg.seed+cfg.games*10+500:cfg.seed}}
function stage(s,phase,tasks,model=s.champion){s.stage++;s.phase=phase;s.tasks=tasks;s.model=model}
function next(s){
  if(target(s.base)){stage(s,'Verification',all);return}
  if(cfg.limit&&s.generation>=cfg.limit){s.status='Limit reached';return}
  for(let t=0;t<64;t++){
    const extra=discover(s.base,s.attempt++)
    if(!extra.rules.length)continue
    const protectedMoves=s.base.filter(win).flatMap(g=>g.trace)
    assert(!extra.rules.some(r=>protectedMoves.some(f=>hits(f,r))),'Unsafe discovered rule')
    const m={mode:'hard',maxLossCp:235,rules:[...s.champion.rules,...extra.rules],wide:[...s.champion.wide,...extra.wide]}
    const key=json(m.rules)
    if(s.seen.includes(key))continue
    s.seen.push(key);s.generation++
    stage(s,'Candidate',s.base.filter(g=>!win(g)).map(g=>g.i),m);return
  }
  s.status='No new safe candidate found'
}
function finish(s,rows){
  const phase=s.phase
  const data=phase==='Candidate'?s.base.map(g=>rows.get(g.i)||g):all.map(i=>rows.get(i))
  assert(data.every(Boolean))
  const stats=count(data), previous=count(s.base)
  // A cold search can differ. Never promote a provisional result.
  const provisional=data.filter(g=>g.skipped>0)
  if(provisional.length){
    assert(phase==='Candidate'&&!s.confirming)
    if(stats.wins>previous.wins){
      s.confirming=[...rows.values()].filter(g=>!g.skipped)
      s.stage++
      return
    }
  }
  delete s.confirming
  const accept=phase!=='Candidate'||stats.wins>previous.wins
  const h={model:label(phase==='Candidate'?s.generation:s.best),phase,...stats,carried:cfg.games-s.tasks.length,rules:s.model.rules.length,accepted:accept}
  if(provisional.length)h.screenedPlies=provisional.reduce((sum,g)=>sum+g.skipped,0)
  s.history.push(h)
  if(phase==='Holdout'){s.holdout=stats;s.status='Verified';return}
  if(phase==='Verification'){
    h.changed=data.filter((g,i)=>json(g.moves.map(m=>m[0]))!==json(s.base[i].moves.map(m=>m[0]))).length
    h.lostProtected=s.base.filter((g,i)=>win(g)&&!win(data[i])).length
    s.verified=stats
    s.base=data
    if(target(data)&&h.lostProtected===0){stage(s,'Holdout',all);return}
    // Actual replay replaces assumptions. If target is met but a protected win
    // changed to a non-win, replay again before marking the model verified.
    if(target(data)){stage(s,'Verification',all);return}
  }else if(accept){
    s.base=data;s.champion=s.model;s.best=s.generation;s.verified=null
  }
  next(s)
}
function progress(s,rows){
  const actual=[...rows.values()]
  const predicted=s.phase==='Candidate'?[...actual,...s.base.filter(g=>!s.tasks.includes(g.i))]:actual
  return {confirming:!!s.confirming,screenedPlies:actual.reduce((n,g)=>n+(g.skipped||0),0),status:s.status,phase:s.phase,generation:label(s.phase==='Candidate'?s.generation:s.best),champion:label(s.best),games:cfg.games,target:cfg.target,opponent:cfg.opponent,workers:cfg.workers,played:actual.length,scheduled:s.tasks.length,carried:cfg.games-s.tasks.length,...count(predicted),championResults:count(s.base),verified:s.verified,holdout:s.holdout||null,mode:s.model.mode,maxLossCp:s.model.maxLossCp,candidateRules:s.model.rules.length,ruleCount:s.champion.rules.length,history:s.history}
}
function pending(s){
  if(s.confirming)return s.tasks.filter(i=>!s.confirming.some(g=>g.i===i))
  return s.phase==='Baseline' && s.imported ? s.tasks.filter(i=>!s.imported.some(g=>g.i===i)) : s.tasks
}
function recovered(s){
  if(s.confirming)return new Map(s.confirming.map(g=>[g.i,g]))
  return new Map((s.phase==='Baseline'?s.imported||[]:[]).map(g=>[g.i,g]))
}
function restoreBaseline(s){
  const source='warehouse-cloud-52677005874-'
  const names=Array.from({length:16},(_,i)=>i).filter(i=>i!==11)
  git(['fetch','--no-tags','origin',...names.map(i=>'refs/heads/'+source+'worker-'+i+':refs/warehouse/import-'+i)])
  s.imported=[]
  for(const i of names){
    const report=read('refs/warehouse/import-'+i,'results.json')
    assert.equal(report.stage,1)
    for(const g of report.rows){
      assert(all.includes(g.i)&&g.i%16===i&&g.opponent===cfg.opponent&&Array.isArray(g.trace)&&g.moves.length&&['white','black','draw'].includes(g.outcome))
      s.imported.push(g)
    }
  }
  assert.equal(recovered(s).size,s.imported.length)
  assert(s.imported.length>=89)
  console.log('Recovered',s.imported.length,'remaining',pending(s))
}
function loadWarehouseI(s){
  const ref='refs/heads/warehouse-cloud-52686329613-control'
  git(['fetch','--no-tags','origin',ref])
  const sha=git(['log','FETCH_HEAD','--reverse','--format=%H','--grep=^Warehouse Candidate 0/60$']).split('\n')[0]
  assert(sha,'Missing first candidate checkpoint')
  const source=read(sha,'checkpoint.json')
  assert(source.best===1 && source.generation===2 && source.history.length===1 && source.champion.rules.length===0)
  assert.equal(source.base.length,100)
  assert.deepEqual(count(source.base),{wins:40,draws:20,losses:40})
  for(const [i,g] of source.base.entries()){
    assert(g.i===i && g.opponent===cfg.opponent && g.moves.length && Array.isArray(g.trace))
    if(i>=50)assert.equal(g.openingIndex,source.base[i-50].openingIndex)
  }
  s.base=source.base
  s.history=source.history
  s.sourceCheckpoint=sha
  next(s)
  assert(s.phase==='Candidate' && s.tasks.length===60 && s.model.mode==='hard')
  console.log('Warehouse I restored',sha,'hard rules',s.model.rules.length)
}
async function coordinator(){
  let sha=fetch('control',refs().control),s=sha?read(sha,'checkpoint.json'):initial(),last='',cached=new Map()
  function save(rows){
    const p=progress(s,rows)
    console.log(JSON.stringify(p))
    sha=publish('control',{'control.json':json(control(s)),'checkpoint.json':json(s),'progress.json':pretty(p),'compact.json':pretty(s.champion),'candidate.json':pretty(s.model),'warehouse.patch':patch(s.champion),'index.cjs':fs.readFileSync('native/v7/index.cjs','utf8').replace('require("./compact.json")',pretty(s.champion).trim())},sha,'Warehouse '+s.phase+' '+p.played+'/'+p.scheduled)
    if(process.env.GITHUB_STEP_SUMMARY)fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,'\n'+p.phase+' '+p.played+'/'+p.scheduled+' | '+p.wins+'W '+p.draws+'D '+p.losses+'L | '+p.carried+' carried | '+p.champion+'\n')
  }
  if(!sha){
    if(process.argv[2]==='hard-start')loadWarehouseI(s)
    if(process.argv[2]==='restore')restoreBaseline(s)
    save(recovered(s))
  }
  if(['restore','hard-start'].includes(process.argv[2]))return
  while(s.status==='Running'&&Date.now()<deadline){
    const heads=refs(),rows=recovered(s)
    for(let i=0;i<cfg.workers;i++){
      const name='worker-'+i,remote=heads[name]
      if(!remote)continue
      let c=cached.get(i)
      if(!c||c.sha!==remote){const actual=fetch(name,remote);c={sha:actual,data:read(actual,'results.json')};cached.set(i,c)}
      if(c.data.stage!==s.stage)continue
      for(const g of c.data.rows){assert(s.tasks.includes(g.i)&&pending(s).indexOf(g.i)%cfg.workers===i&&!rows.has(g.i),'Unexpected result');rows.set(g.i,g)}
    }
    if(rows.size===s.tasks.length){
      finish(s,rows)
      delete s.imported
      if(s.status==='Running'){save(new Map());last=''}
      else save(rows)
      continue
    }
    const snap=json([...rows.keys()].sort((a,b)=>a-b))
    if(snap!==last){save(rows);last=snap}
    await sleep(12000)
  }
  if(s.status==='Running')console.log('Time window ended; re-run all jobs to resume this checkpoint.')
}
function play(i,c,model,root,full=false){
  const file=path.join(home,c.stage+'-'+i+'.json')
  fs.writeFileSync(file,json({i,prefix:full?null:c.prefixes?.[i],seed:c.seed,games:cfg.games,root,opponent:cfg.opponent,model}))
  return new Promise((resolve,reject)=>{
    const child=cp.fork(path.resolve('warehouse/game.cjs'),['play',file],{env:{...process.env,V7_THREADS:'2'},stdio:['ignore','inherit','inherit','ipc']})
    const timer=setTimeout(()=>child.kill(),Math.max(1,deadline-Date.now()))
    child.on('message',m=>{if(m.ply===1||m.ply%10===0)console.log('Game '+i+' · ply '+m.ply)})
    child.on('error',e=>{clearTimeout(timer);reject(e)})
    child.on('close',code=>{
      clearTimeout(timer)
      if(Date.now()>=deadline)return resolve(null)
      try{assert.equal(code,0,'Game failed');const row=JSON.parse(fs.readFileSync(file+'.result','utf8'));assert(row.i===i&&['white','black','draw'].includes(row.outcome)&&Array.isArray(row.trace)&&Array.isArray(row.moves));resolve(row)}catch(e){reject(e)}
    })
  })
}
async function worker(id){
  assert(Number.isInteger(id)&&id>=0&&id<cfg.workers)
  const name='worker-'+id,root=path.join(home,'reference')
  fs.mkdirSync(path.join(root,'native'),{recursive:true})
  for(const p of ['native/v7','models'])fs.cpSync(p,path.join(root,p),{recursive:true})
  let heads=refs(),sha=fetch(name,heads[name]),report=sha?read(sha,'results.json'):{stage:0,rows:[]},controlSha=null,c
  while(Date.now()<deadline){
    heads=refs()
    if(heads.control&&heads.control!==controlSha){controlSha=fetch('control',heads.control);c=read(controlSha,'control.json')}
    if(!c){await sleep(5000);continue}
    if(c.status!=='Running')return
    if(report.stage!==c.stage){report={stage:c.stage,rows:[]}}
    const tasks=c.tasks.filter((i,index)=>index%cfg.workers===id&&!report.rows.some(g=>g.i===i))
    if(!tasks.length){await sleep(12000);continue}
    const model=path.join(home,'model-'+c.stage+'.json')
    fs.writeFileSync(model,pretty(c.model))
    for(const i of tasks){
      if(Date.now()>=deadline)return
      let row
      try {row=await play(i,c,model,root)}
      catch(error){console.error(error);console.log('Retrying game',i);row=await play(i,c,model,root,true)}
      if(!row)return
      report.rows.push(row)
      sha=publish(name,{'results.json':json(report),'progress.json':pretty({stage:c.stage,phase:c.phase,worker:id,completed:report.rows.map(g=>({i:g.i,outcome:win(g)?'W':g.outcome==='draw'?'D':'L',plies:g.moves.length}))})},sha,'Warehouse worker '+id+' game '+i)
    }
  }
}
if(require.main===module)(['control','restore','hard-start'].includes(process.argv[2])?coordinator():worker(Number(process.argv[3]))).catch(e=>{console.error(e);process.exitCode=1})
module.exports={prefixes,pending,recovered,initial,control,stage,finish,progress,next}
