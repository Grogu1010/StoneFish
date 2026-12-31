const fs=require('fs'),cp=require('child_process'),assert=require('assert/strict'),path=require('path')
const shard=+process.argv[2], read=p=>fs.readFileSync(p,'utf8')
fs.writeFileSync('I.json',JSON.stringify({mode:'hard',maxLossCp:235,rules:[],wide:[]}))
const src=read('warehouse/game.cjs').replace('ctx.getStonefishV67Move(g)','ctx.getStonefishV67Move(g,{nodes:1048576})')
.replace('id=seed;id<seed+job.games*10','id=90001;id<seed+job.games*10')
.replace('ids.push(id);seen.add(fen);','if(id<seed){seen.add(fen);if(seen.size===50)id=seed-1;continue} ids.push(id);seen.add(fen);')
assert(src.includes('nodes:1048576')&&src.includes('id=90001')&&src.includes('seen.size===50'))
fs.writeFileSync('warehouse/holdout-game.cjs',src)
function play(i,gen){
 const job={seed:170101,games:100,opponent:'v6.7',i,model:path.resolve(gen==='I'?'I.json':'warehouse/gen-x.json')}
 fs.writeFileSync('job',JSON.stringify(job))
 cp.execFileSync(process.execPath,['warehouse/holdout-game.cjs','play','job'],{stdio:'inherit',env:{...process.env,V7_THREADS:'2'}})
 const g=JSON.parse(read('job.result'))
 return {i,gen,fen:g.fen,opening:g.openingIndex,side:g.side,score:g.outcome===g.side?1:g.outcome==='draw'?0.5:0,moves:g.moves.map(m=>m[0]),metrics:g.metrics}
}
fs.mkdirSync('out',{recursive:true})
for(let k=shard;k<50;k+=16)for(const i of [k,k+50]){
 const pair=['I','X'].map(gen=>play(i,gen))
 assert.equal(pair[0].fen,pair[1].fen)
 console.log('PAIR',i,pair.map(x=>x.score))
 fs.writeFileSync('out/'+i+'.json',JSON.stringify(pair))
 if(i===0||i===51)for(const a of pair){
  const b=play(i,a.gen)
  assert.deepEqual(b.moves,a.moves)
  assert.equal(b.score,a.score)
  console.log('REPEAT PASS',i,a.gen)
 }
}