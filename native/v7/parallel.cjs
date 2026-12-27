'use strict';
// Native only. Explicit diagnostic searches remain identical to serial Scout.
module.exports=function parallel(source){
  const patch=(anchor,value)=>{
    if(!source.includes(anchor))throw Error('Missing parallel hook '+anchor);
    source=source.replace(anchor,value);
  };
  patch('const leaders = [];',`let launched=false,joined=false,count=0,helperNodes=0,completedWork=0;
      let suggestion=0;
      const lines=[];
      function join(){
        if(!launched||joined)return;
        joined=true;
        W.finishTeam();
        for(let i=0;i<count;i++){
          const get=k=>W.laneValue(i,k);
          const wide=k=>(get(k)>>>0)+(get(k+1)>>>0)*4294967296;
          const word=get(0),depth=get(1),score=get(2),nodes=wide(3),complete=wide(5);
          helperNodes+=nodes;completedWork+=complete;
          lines.push({word,depth,score,nodes,complete});
        }
      }
      const leaders = [];`);
  patch('if (reducedRoot) continue;\n          const focus=',`if (reducedRoot) continue;
          if(!launched && depth>=9 && teamSize>1){
            launched=true;
            count=W.launchTeam(teamSize-1,depth,rootLen);
          }
          const focus=`);
  patch('if(!confirmed&&!equivalent&&!settled)continue;',`if(!confirmed&&!equivalent&&!settled)continue;
          if(launched&&!joined){
            join();
            // Only completed full-window results guide the main search.
            // A promising alternative must still pass Scout's own verification.
            const alt=lines.filter(l=>l.depth>=depth-1 && l.word!==bestMove &&
              l.score>=prevScore-24 && plan.rows.some(r=>r.word===l.word&&!r.plan.draw))
              .sort((a,b)=>b.score-a.score)[0];
            if(alt){
              suggestion=alt.word;
              if(alt.depth>=depth && alt.score>prevScore+24){
                pending=null;
                continue;
              }
            }
          }`);
  patch('rank:4*Number(r.word===recent','rank:8*Number(r.word===suggestion)+4*Number(r.word===recent');
  patch('const p=Number(leaders.some','const p=8*Number(r.word===suggestion)+Number(leaders.some');
  patch('const totalNodes = nodesRead();',`join();
      const mainNodes=nodesRead(),totalNodes=mainNodes+helperNodes;`);
  patch('const searchInfo = { reuse,','const searchInfo = { mainNodes,helperNodes,completedWork,lines,suggestion,reuse,');
  return source;
};