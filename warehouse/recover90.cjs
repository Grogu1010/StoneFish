'use strict'
const fs=require('fs'),cp=require('child_process'),assert=require('assert/strict')
const git=(...a)=>cp.execFileSync('git',a,{encoding:'utf8',maxBuffer:64*1024*1024}).trim()
const base='warehouse-cloud-52693134323-'
function read(branch,file){
 git('fetch','--quiet','origin',base+branch)
 return JSON.parse(git('show','FETCH_HEAD:'+file+'.json'))
}
const control=read('control','control'),report=read('worker-14','results')
if(control.stage!==12||report.stage!==12||report.rows.some(g=>g.i===90))process.exit(0)
assert(control.phase==='Candidate'&&control.generation===12&&control.tasks.indexOf(90)%16===14)
assert.deepEqual(control.model,require('../model.json'))
fs.mkdirSync('reference/native',{recursive:true})
for(const p of ['native/v7','models'])fs.cpSync(p,'reference/'+p,{recursive:true})
fs.writeFileSync('job',JSON.stringify({i:90,seed:control.seed,games:100,root:require('path').resolve('reference'),model:require.resolve('../model.json'),opponent:'Gravity I'}))
const child=cp.fork('warehouse/game.cjs',['play','job'],{env:{...process.env,V7_THREADS:'2'}})
let ply=0,last=Date.now(),published=0
function publish(status){
 const data={stage:12,game:90,status,ply,lastMove:new Date(last),updated:new Date(),secondsOnMove:Math.floor((Date.now()-last)/1000)}
 console.log(data)
 try{
 fs.writeFileSync('progress90.json',JSON.stringify(data,null,2))
 git('add','progress90.json')
 if(status==='complete')git('add','-f','job.result')
 git('commit','-qm','Game 90 '+status+' at ply '+ply)
 git('push','-q','origin','HEAD:refs/heads/warehouse-xii-game90-recovery')
 published=Date.now()
 }catch(e){console.error(e.message)}
}
child.on('message',m=>{ply=m.ply;last=Date.now();console.log('Finished ply',ply);if(last-published>60000)publish('searching')})
const timer=setInterval(()=>{if(Date.now()-published>=60000)publish('searching')},65000)
child.on('exit',code=>{
 clearInterval(timer)
 if(code!==0){publish('failed');process.exitCode=1;return}
 const row=JSON.parse(fs.readFileSync('job.result'))
 assert(row.i===90&&row.moves.length===ply&&['white','black','draw'].includes(row.outcome))
 publish('complete')
})
publish('starting')
