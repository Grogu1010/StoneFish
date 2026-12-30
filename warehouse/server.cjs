'use strict'
const fs=require('fs'),path=require('path'),http=require('http'),cp=require('child_process'),os=require('os')
const {discover,win}=require('./search.cjs')
process.chdir(path.dirname(__dirname))
const home=path.resolve('.warehouse'), port=Number(process.env.PORT||7347)
fs.mkdirSync(home,{recursive:true})
const read=f=>fs.readFileSync(f,'utf8')
function save(f,obj){
  fs.writeFileSync(f+'.tmp',JSON.stringify(obj))
  fs.renameSync(f+'.tmp',f)
}
const state=path.join(home,'state.json')
let s=fs.existsSync(state)?JSON.parse(read(state)):{status:'Ready',history:[]}
let running=false,children=new Map(),live={},pending=false
const persist=()=>save(state,s)
if(s.status==='Running'){s.status='Paused';persist()}
const file=name=>path.join(home,s.id,name)
const row=(id,i)=>JSON.parse(read(file(id+'-'+i+'.result')))
const rows=()=>s.base.map((id,i)=>row(id,i))
function roman(n){
  let r=''
  for(const [v,c] of [[1000,'M'],[900,'CM'],[500,'D'],[400,'CD'],[100,'C'],[90,'XC'],[50,'L'],[40,'XL'],[10,'X'],[9,'IX'],[5,'V'],[4,'IV'],[1,'I']])
    while(n>=v){r+=c;n-=v}
  return r
}
function model(id){return file('model-'+id+'.json')}
function stage(phase,id,list){
  Object.assign(s,{phase,current:id,list,done:[],results:[],carried:s.games-list.length})
  persist()
}
function start(c){
  if(running||children.size)throw Error('Stop the current run first')
  const {name,games,target,workers,opponent,limit,source}=c
  if(!/^[a-zA-Z0-9 _-]{1,36}$/.test(name)||!Number.isInteger(games)||games<2||games%2||games>2000||
    !Number.isInteger(workers)||workers<1||workers>64||!(Number.isFinite(target)&&target>0&&target<=100)||
    !Number.isSafeInteger(limit)||limit<0||!['Gravity I','v6.7'].includes(opponent))throw Error('Check settings. Games must be even.')
  if(os.availableParallelism()<2)throw Error('At least two CPUs required for rule review')
  if(!fs.existsSync('native/v7/engine.node'))throw Error('Run bash warehouse/build.sh first')
  let base={mode:'hybrid',rules:[],wide:[]}
  if(source&&source.replaceAll('\r','').trim()!==read('models/dev/v7.js').replaceAll('\r','').trim()){
    try{
      const m=JSON.parse(source)
      if(!Array.isArray(m.rules)||!m.rules.every(r=>Array.isArray(r)&&r.length&&r.every(t=>Array.isArray(t)&&t.length===3&&/^(score|mean|run|repeat|quiet|check|capture|pawn|clock|loss|fall|decline|retreat|balance|replies|checks|captures|mobility|passers|pressure|plan([1-9]|[1-9][0-9]|1[0-4][0-9]|150))$/.test(t[0])&&['>=','<='].includes(t[1])&&Number.isFinite(t[2]))))throw Error()
      base.rules=m.rules;base.wide=m.rules.map((_,i)=>m.mode==='drift'||(m.mode==='hybrid'&&!!m.wide?.[i]))
    }catch{throw Error('Use the Gravity I v7.js host or an exported compact.json')}
  }
  const id=Date.now().toString()
  s={id,name,games,target,workers,opponent,limit,status:'Running',history:[],best:1,gen:1,attempt:0,base:[],wins:0,verified:null}
  fs.mkdirSync(file('reference/native'),{recursive:true})
  for(const p of ['native/v7','models'])fs.cpSync(p,file('reference/'+p),{recursive:true})
  save(model(1),base)
  stage('Baseline',1,all())
  launch()
}
const all=()=>Array.from({length:s.games},(_,i)=>i)
function play(i){
  const key=s.phase+'-'+s.gen+'-'+i, job=file(key)
  save(job,{i,seed:s.phase==='Holdout'?90001+s.games*10+500:90001,games:s.games,root:file('reference'),opponent:s.opponent,model:model(s.current)})
  return new Promise((resolve,reject)=>{
    const p=cp.fork(path.resolve('warehouse/game.cjs'),['play',job],{env:{...process.env,V7_THREADS:'2'},silent:true})
    children.set(i,p);live[i]=0
    let error=''
    p.stdout.resume();p.stderr.on('data',d=>error=(error+d).slice(-700))
    p.on('message',m=>live[i]=m.ply)
    p.on('error',e=>error=e.message)
    p.on('close',code=>{
      children.delete(i);delete live[i]
      if(s.status!=='Running')return resolve()
      try{
        if(code!==0)throw Error(error||'Worker stopped')
        const g=row(key.slice(0,-String(i).length-1),i)
        if(g.i!==i||!['white','black','draw'].includes(g.outcome))throw Error('Invalid result')
        s.done.push(i);s.results.push({i,outcome:win(g)?'W':g.outcome==='draw'?'D':'L',plies:g.moves.length})
        persist();resolve()
      }catch(e){reject(e)}
    })
  })
}
function next(){
  const list=all().filter(i=>!win(row(s.base[i],i)))
  if(s.wins*100>=s.target*s.games)return stage('Verification',s.best,all())
  if(s.limit&&s.gen>=s.limit){s.status='Limit reached';return}
  const extra=discover(rows(),s.attempt++)
  if(!extra.rules.length){s.status='No safe rule found';return}
  const m=JSON.parse(read(model(s.best)))
  m.rules.push(...extra.rules);m.wide.push(...extra.wide)
  save(model(++s.gen),m)
  stage('Candidate',s.gen,list)
}
function finish(){
  const ids=s.base.slice()
  for(const i of s.list)ids[i]=s.phase+'-'+s.gen
  const data=ids.map((id,i)=>row(id,i))
  const wins=data.filter(win).length,draws=data.filter(g=>g.outcome==='draw').length
  const accept=s.phase!=='Candidate'||wins>s.wins
  const stats=k=>{
    let moves=0,time=0,nodes=0,depth=0
    for(const g of data){
      moves+=g.metrics[k].moves;time+=g.metrics[k].thinkMs
      g.moves.forEach((m,j)=>{if(((g.fen.split(' ')[1]==='w')===(j%2===0))===(g.side==='white')===(k==='plan')){nodes+=m[1];depth+=m[2]||0}})
    }
    return {ms:Math.round(time/moves),nodes:Math.round(nodes/moves),depth:+(depth/moves).toFixed(1)}
  }
  const h={model:s.name+' '+roman(s.current),phase:s.phase,wins,draws,losses:s.games-wins-draws,carried:s.carried,plan:stats('plan'),reference:stats('reference'),rules:JSON.parse(read(model(s.current))).rules.length,accepted:accept}
  s.history.push(h)
  if(s.phase==='Holdout'){s.status='Verified';s.holdout=wins;return}
  if(s.phase==='Verification'){
    s.verified=wins
    h.changed=data.filter((g,i)=>g.moves.map(m=>m[0]).join()!==row(s.base[i],i).moves.map(m=>m[0]).join()).length
    if(wins*100>=s.target*s.games){s.wins=wins;s.base=ids;return stage('Holdout',s.best,all())}
  }
  if(accept){s.best=s.current;s.base=ids;s.wins=wins}
  next()
}
async function launch(){
  running=true
  try{
    while(s.status==='Running'){
      const q=s.list.filter(i=>!s.done.includes(i))
      await Promise.all(Array.from({length:Math.min(q.length,s.workers)},async()=>{
        while(q.length&&s.status==='Running')await play(q.shift())
      }))
      if(s.status==='Running'){finish();persist()}
    }
  }catch(e){s.status='Error';s.error=e.message;for(const p of children.values())p.kill()}
  finally{running=false;persist();if(pending){pending=false;resume()}}
}
function resume(){
  if(running||children.size){pending=true;return}
  s.status='Running';s.error='';persist();launch()
}
function exportModel(res,url){
  const data=JSON.parse(read(model(url.includes('candidate')?s.current:s.best)))
  const pretty=JSON.stringify(data,null,2)+'\n'
  if(url.endsWith('.cjs')){
    res.setHeader('Content-Disposition','attachment; filename="index.cjs"')
    return res.end(read('native/v7/index.cjs').replace('require("./compact.json")',pretty.trim()))
  }
  const patch=url.endsWith('patch')
  res.setHeader('Content-Disposition','attachment; filename="warehouse.'+(patch?'patch':'json')+'"')
  if(!patch)return res.end(pretty)
  const lines=x=>x.trimEnd().split('\n'), before=lines(read('native/v7/compact.json')),after=lines(pretty)
  res.end(['--- a/native/v7/compact.json','+++ b/native/v7/compact.json','@@ -1,'+before.length+' +1,'+after.length+' @@',...before.map(x=>'-'+x),...after.map(x=>'+'+x),''].join('\n'))
}
http.createServer(async(req,res)=>{
  try{
    const url=req.url,host='127.0.0.1:'+port
    if(req.headers.host!==host||req.headers.origin&&req.headers.origin!=='http://'+host)throw Error('Local requests only')
    res.setHeader('Cache-Control','no-store')
    if(url==='/'){res.setHeader('Content-Type','text/html; charset=utf-8');return res.end(read('warehouse/index.html'))}
    if(url==='/state')return res.end(JSON.stringify({...s,live,running,label:s.id?s.name+' '+roman(s.current):'',champion:s.id?s.name+' '+roman(s.best):''}))
    if(s.id&&/^\/(candidate|best)\.(json|patch|cjs)$/.test(url))return exportModel(res,url)
    if(req.method!=='POST'||req.headers['content-type']!=='application/json')throw Error('Invalid request')
    let body=''
    for await(const d of req){body+=d;if(body.length>2000000)throw Error('File too large')}
    if(url==='/start')start(JSON.parse(body))
    else if(url==='/resume'&&['Paused','Stopped','Error'].includes(s.status)&&!children.size)resume()
    else if((url==='/pause'||url==='/stop')&&s.id&&['Running','Paused'].includes(s.status)){
      s.status=url==='/pause'?'Paused':'Stopped'
      for(const p of children.values())p.kill()
      persist()
    }else throw Error('Action unavailable')
    res.end('{}')
  }catch(e){res.writeHead(400);res.end(e.message)}
}).listen(port,'127.0.0.1',()=>console.log('Warehouse   http://127.0.0.1:'+port))
