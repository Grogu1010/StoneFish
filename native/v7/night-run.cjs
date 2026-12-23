'use strict';
const {execFileSync}=require('node:child_process');
const fs=require('node:fs');
const deadline=Date.parse('2026-12-23T20:28:00Z');
const env=process.env;
const [task,shard]=process.argv.slice(2);
function output(k,v){fs.appendFileSync(env.GITHUB_OUTPUT,k+'='+v+'\n');}
function run(program,...args){
  const ms=deadline-Date.now();
  if(ms<=0)process.exit(0);
  try{execFileSync(program,args,{stdio:'inherit',timeout:ms,killSignal:'SIGKILL'});}
  catch(e){if(e.code==='ETIMEDOUT'||Date.now()>=deadline)process.exit(0);throw e;}
}
const node=(name,...args)=>run(process.execPath,'native/v7/'+name+'.cjs',...args);
if(task==='play'){
  if(Date.now()>=deadline)process.exit(0);
  node('make-host');node('build');node('bench','verify',shard);
  node('learn',shard);
  node('bench','match',shard);
  output('done','yes');
}else if(task==='fit'){
  if(Date.now()>=deadline||!Array.from({length:16},(_,i)=>fs.existsSync('games-'+i+'.jsonl')&&fs.existsSync('learn-'+i+'.jsonl')).every(Boolean))process.exit(0);
  node('bench','report');
  node('night-fit');
  fs.copyFileSync('heads.json','native/v7/heads.json');
  node('make-host');node('build');node('bench','verify','0');
  run(process.execPath,'reference/native/v7/build.cjs');
  node('night-arena');node('make-host');node('bench','verify','0');
  output('done','yes');
  output('again',Date.now()<deadline-180000?'yes':'no');
}else throw Error(task);
