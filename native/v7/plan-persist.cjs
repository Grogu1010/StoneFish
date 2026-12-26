'use strict';
// A separate process publishes checkpoints even when the engine is inside a
// synchronous, arbitrarily long search. Session cutoff never chooses a move.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{spawn,spawnSync}=require('node:child_process');
const {score}=require('./plan-match.cjs');
const prefix='v7-progress-51928645546-';
const shard=Number(process.argv[3]),mode=process.argv[2];
const ref=i=>'refs/heads/'+prefix+i;
function git(args,cwd=process.cwd(),allowFailure=false){
  const r=spawnSync('git',args,{cwd,encoding:'utf8',maxBuffer:32*1024*1024,timeout:60000});
  if(r.status!==0&&!allowFailure)throw Error('git '+args[0]+': '+(r.stderr||r.error||r.status));
  return r;
}
function fetch(i){
  const exists=git(['ls-remote','--exit-code','--heads','origin',ref(i)],undefined,true);
  if(exists.status===2)return false;
  if(exists.status!==0)throw Error('Could not check checkpoint branch '+i);
  git(['fetch','--no-tags','origin',ref(i)]);
  return true;
}
function readState(p){return JSON.parse(fs.readFileSync(p,'utf8'));}
if(mode==='collect'){
  for(let i=0;i<16;i++){
    if(!fetch(i))continue;
    const state=JSON.parse(git(['show','FETCH_HEAD:tournament-state.json']).stdout);
    assert.equal(state.shard,i);
    for(const opponent of ['v67','checkpoint'])for(let phase=1;phase<=6;phase++){
      const rows=state.rows.filter(x=>x.opponent===opponent&&x.phase===phase);
      if(rows.length)fs.writeFileSync('plan-'+opponent+'-'+phase+'-'+i+'.jsonl',rows.map(x=>JSON.stringify(x)).join('\n')+'\n');
    }
    if(state.active)console.log('UNFINISHED',i,state.active.opponent,state.active.phase,state.active.i,state.active.moves.length,state.active.position);
  }
}else if(mode==='play'){
  assert(Number.isInteger(shard)&&shard>=0&&shard<16);
  const dir=fs.mkdtempSync(path.join(process.env.RUNNER_TEMP||'/tmp','sf-state-'));
  fs.rmdirSync(dir);
  const found=fetch(shard);
  git(['worktree','add','--detach',dir,found?'FETCH_HEAD':'HEAD']);
  git(['config','user.email','41898282+github-actions[bot]@users.noreply.github.com'],dir);
  git(['config','user.name','github-actions[bot]'],dir);
  const stateFile=path.join(dir,'tournament-state.json');
  let previous=fs.existsSync(stateFile)?fs.readFileSync(stateFile,'utf8'):'',lastWrite=Date.now(),lastGames=previous?JSON.parse(previous).rows.length:0;
  // Snapshot a completed-game change immediately on the next poll; otherwise
  // publish the latest completed ply at most every two minutes.
  function publish(force=false){
    if(!fs.existsSync(stateFile))return;
    const content=fs.readFileSync(stateFile,'utf8'),state=JSON.parse(content);
    if(content===previous)return;
    if(!force&&state.rows.length===lastGames&&Date.now()-lastWrite<120000)return;
    // Stage the exact bytes read, not a newer file concurrently written by child.
    const blob=spawnSync('git',['hash-object','-w','--stdin'],{cwd:dir,input:content,encoding:'utf8'});
    assert.equal(blob.status,0);
    git(['update-index','--add','--cacheinfo','100644,'+blob.stdout.trim()+',tournament-state.json'],dir);
    if(git(['diff','--cached','--quiet'],dir,true).status!==0)git(['commit','-m','Tournament shard '+shard+': '+state.rows.length+' completed games'],dir);
    // A transient push fault must not discard a local checkpoint.
    let pushed=false;
    for(let n=0;n<3&&!pushed;n++)pushed=git(['push','origin','HEAD:'+ref(shard)],dir,true).status===0;
    if(!pushed)throw Error('Unable to publish checkpoint');
    previous=content;lastWrite=Date.now();lastGames=state.rows.length;
    console.log('SAVED',shard,JSON.stringify(score(state.rows.filter(x=>x.opponent==='v67'))),'active',state.active&&[state.active.opponent,state.active.phase,state.active.i,state.active.moves.length]);
  }
  let child,closed=false,exiting=false;
  function run(opponent){
    return new Promise((resolve,reject)=>{
      child=spawn(process.execPath,[path.join(__dirname,'plan-match.cjs'),'play',String(shard)],{stdio:'inherit',env:{...process.env,PLAN_STATE:stateFile,PLAN_REFERENCE:opponent,PLAN_RECOVER:'1'}});
      child.once('error',reject);
      child.once('exit',(code,signal)=>{child=null;resolve({code,signal});});
    });
  }
  const poll=setInterval(()=>{
    try{publish();}catch(e){console.error(e.message);}
  },10000);
  const heartbeat=setInterval(()=>{
    if(!fs.existsSync(stateFile))return;
    const s=readState(stateFile);
    console.log('HEARTBEAT',shard,'games',s.rows.length,'active',s.active&&[s.active.opponent,s.active.phase,s.active.i,s.active.moves.length,s.active.position], 'seconds since last move checkpoint',Math.round((Date.now()-fs.statSync(stateFile).mtimeMs)/1000));
  },60000);
  // GitHub's six-hour job ceiling is external. Leave ample time for final
  // checkpoint publication; an interrupted search is retried, never adjudicated.
  const cutoff=setTimeout(()=>{exiting=true;console.log('Session ending; unfinished search will be retried');child?.kill('SIGTERM');},330*60*1000);
  async function main(){
    try{
      const initial=fs.existsSync(stateFile)?readState(stateFile):null;
      if(!initial||initial.active?.opponent!=='checkpoint'){
        const r=await run('v67');publish(true);
        if(r.code!==0||exiting){process.exitCode=75;return;}
      }
      const r=await run('checkpoint');publish(true);
      if(r.code!==0||exiting)process.exitCode=75;
    }finally{
      closed=true;clearInterval(poll);clearInterval(heartbeat);clearTimeout(cutoff);
      try{publish(true);}catch(e){console.error(e);process.exitCode=1;}
    }
  }
  process.on('SIGTERM',()=>{if(!closed){exiting=true;child?.kill('SIGTERM');try{publish(true);}catch(e){console.error(e);}}});
  main().catch(e=>{console.error(e);process.exitCode=1;});
}else throw Error('use play <shard> or collect');
