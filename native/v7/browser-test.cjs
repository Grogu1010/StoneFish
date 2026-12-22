'use strict';
const assert=require('node:assert/strict');
const {chromium}=require('playwright-core');
const api=require('../../stonefish-node.cjs');
const native=require('./index.cjs');
async function test(){
  const browser=await chromium.launch({executablePath:process.env.CHROME});
  try{
    const page=await browser.newPage();
    const errors=[];
    page.on('pageerror',e=>{errors.push(e.message);console.error(e);});
    await page.goto('http://127.0.0.1:8088/dev.html');
    assert.equal(await page.locator('#model-select').inputValue(),'v7');
    assert.equal(await page.locator('#hero-model').innerText(),'Stonefish_v7');
    for(const moves of [[],['e2e4','e7e5','g1f3'],['g1f3','g8f6','f3g1','f6g8'],['e2e4','d7d5','e4d5','d8d5','b1c3','d5e6','f1e2','e6e2'],['d2d4','g8f6','c2c4','e7e6','b1c3']]){
      const game=api.createGame();
      for(const s of moves)api.playMove(game,{from:s.slice(0,2),to:s.slice(2)});
      native.reset();
      const move=native.move(game,{nodes:100000});
      const expected=[move.from,move.to,native.last.nodes,native.last.depth,native.last.score];
      const actual=await page.evaluate(moves=>{
        const g=new Chess();
        for(const s of moves)g.move({from:s.slice(0,2),to:s.slice(2)});
        stonefishV7ResetSearch();
        const m=getStonefishV7Move(g,{nodes:100000});
        return [m.from,m.to,SF7_LAST_SEARCH.nodes,SF7_LAST_SEARCH.depth,SF7_LAST_SEARCH.score];
      },moves);
      console.log('C++ parity',actual,expected);
      assert.deepEqual(actual,expected);
      const pick=()=>{
        const m=native.move(game);
        const {nodes,depth,score,stopReason}=native.last;
        assert(nodes<=4194304 && stopReason);
        return [m.from,m.to,m.promotion||'',nodes,depth,score,stopReason];
      };
      const reference=pick();
      if(moves.length===4)assert.equal(native.last.repetitionRisk,true);
      assert.equal(native.last.armx.seen,Math.ceil(moves.length/2));
      if(moves.length===8){
        assert(native.last.armx.threatened && native.last.armx.tactical);
        game.armxObservationStartPly=game.historyStack.length;
        pick();
        assert.equal(native.last.armx.seen,0);
        delete game.armxObservationStartPly;
      }
      assert.deepEqual(pick(),reference);
      const profile=JSON.stringify(native.last.armx);
      const repeated=await page.evaluate(({moves,profile})=>{
        const g=new Chess();
        for(const s of moves)g.move({from:s.slice(0,2),to:s.slice(2)});
        const results=[];
        try {
          for(const step of [0,100000]){
            let t=0;
            Object.defineProperty(performance,'now',{configurable:true,value:()=>t+=step});
            const m=getStonefishV7Move(g);
            const {nodes,depth,score,stopReason}=SF7_LAST_SEARCH;
            if(JSON.stringify(SF7_LAST_SEARCH.armx)!==profile)throw Error('ARMX profile mismatch');
            results.push([m.from,m.to,m.promotion||'',nodes,depth,score,stopReason]);
          }
        } finally { delete performance.now; }
        return results;
      },{moves,profile});
      console.log('Repeatability',JSON.stringify({moves,reference,repeated}));
      assert.deepEqual(repeated,[reference,reference]);
    }
    await page.evaluate(()=>{
      const g=new Chess();
      stonefishV7ResetSearch();
      if(!g.move(getStonefishV7Move(g,{timeMs:100})) || SF7_LAST_SEARCH.ms<=0)throw Error('Timed v7 search failed');
    });
    assert.deepEqual(errors,[]);
  }finally{await browser.close();}
}
test().catch(e=>{console.error(e);process.exitCode=1;});
