'use strict';
// Compare SEE's material-exchange sign against a legal recapture minimax
// on the same target square. This is a local exchange diagnostic, not
// a full chess evaluation; either side may stop the exchange.
const fs=require('node:fs'),path=require('node:path');
const p=path.join(__dirname,'wasm_v64_search.cjs'),bp=path.join(__dirname,'build_v6_4.cjs');
let s=fs.readFileSync(p,'utf8'),b=fs.readFileSync(bp,'utf8');
function patch(src,a,c){if(src.split(a).length!==2)throw Error('SeeAudit anchor '+a);return src.replace(a,c);}
s=patch(s,"  b.addFunc('getNodeCount'","  b.addFunc('debugSEE',[['m',T_I32]],T_I32,[],()=>d.call('seeCapture',d.get('m')),true);\n  b.addFunc('getNodeCount'");
b=patch(b,"  let checkedMoves = 0;",`  const seeValues=[0,100,320,335,505,975,20000];
  const gain=m=>seeValues[m.captured||0]+(m.promotion?seeValues[m.promotion]-100:0);
  const stats={captures:0,nativeNegative:0,exactNegative:0,falseNegative:0,falsePositive:0,severeFalseNegative:0,severeFalsePositive:0,truncated:0,recaptureNodes:0};
  const examples=[];
  function exchange(g,to,budget){
    if(++budget.nodes>4096)throw Error('exchange budget');
    let best=0;
    for(const m of g.fastMoves()){
      if(m.to!==to||!m.captured)continue;
      g._applyRaw(m,false);
      try{best=Math.max(best,gain(m)-exchange(g,to,budget));}
      finally{g._undoRaw();}
    }
    return best;
  }
  function checkExchange(g,raw,m){
    if(!raw.captured&&!raw.promotion)return;
    if(g._isAttacked(g.kingSq[-g.side],g.side))return;
    stats.captures++;
    const native=w.debugSEE(m),fen=g.fen(),budget={nodes:0};let exact=null;
    g._applyRaw(raw,false);
    try{exact=gain(raw)-exchange(g,raw.to,budget);}
    catch(e){if(e.message!=='exchange budget')throw e;stats.truncated++;}
    finally{g._undoRaw();}
    if(g.fen()!==fen)throw Error('SEE audit failed to restore '+fen);
    stats.recaptureNodes+=budget.nodes;
    if(exact===null)return;
    if(native<0)stats.nativeNegative++;
    if(exact<0)stats.exactNegative++;
    if(native<0&&exact>=0){
      stats.falseNegative++;
      if(native<=-80)stats.severeFalseNegative++;
      if(examples.length<24)examples.push({fen,from:raw.from,to:raw.to,promotion:raw.promotion,native,exact});
    }
    if(native>=0&&exact<0){stats.falsePositive++;if(exact<=-80)stats.severeFalsePositive++;}
  }
  let checkedMoves = 0;`);
b=patch(b,"  for (const game of checkPositions) {",`  for(const f of require('../benchmarks/v6_5_positional_calibration_fixtures.json').fixtures){
    const g=new ctx.Chess();
    for(const m of [f.opening,f.moves].filter(Boolean).join(' ').split(' ')){
      if(!g.move({from:m.slice(0,2),to:m.slice(2,4),...(m.length===5?{promotion:m[4]}:{})}))throw Error('Invalid recorded move '+m);
    }
    if(!g.game_over())checkPositions.push(g);
  }
  for (const game of checkPositions) {`);
b=patch(b,"      if (!w.makeMove(m, 0, checked))","      checkExchange(game,raw,m);\n      if (!w.makeMove(m, 0, checked))");
b=patch(b,"  console.log('Check detector parity: '","  console.log(JSON.stringify({type:'see-exchange-audit',...stats,examples,note:'Optional-stop legal recapture minimax, not full chess value.'}));\n  console.log('Check detector parity: '");
fs.writeFileSync(p,s);fs.writeFileSync(bp,b);
