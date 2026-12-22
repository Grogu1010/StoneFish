/* Dev-only self-play diagnostics. All report data stays in this browser. */
(() => {
  'use strict';
  if (document.body.dataset.stonefishPage !== 'dev') return;
  const panel = document.createElement('section');
  panel.className = 'dev-tournament';
  panel.innerHTML = `
    <div class="dev-tournament-header"><div><p class="eyebrow">Developer Tools</p>
      <h2>Self-play &amp; Match Diagnostics</h2></div></div>
    <div class="developer-panel">
      <p class="developer-note">Both sides use their normal Stonefish settings. Self-play uses a different seeded opening each game. Different models play both colours on each opening.</p>
      <div class="test-controls">
        <div class="test-control-group"><label for="diag-a">Model A</label><select id="diag-a" class="model-select"><option value="v67" selected>Stonefish_v6.7 Vanguard</option><option value="v67reserve">Stonefish_v6.7 Reserve</option><option value="v67forge">Stonefish_v6.7 Forge</option><option value="v67compass">Stonefish_v6.7 Compass</option><option value="v67pulse">Stonefish_v6.7 Pulse</option><option value="v66">Stonefish_v6.6</option><option value="v65">Stonefish_v6.5</option><option value="v64">Stonefish_v6.4</option></select></div>
        <div class="test-control-group"><label for="diag-b">Model B</label><select id="diag-b" class="model-select"><option value="v67">Stonefish_v6.7 Vanguard</option><option value="v67reserve">Stonefish_v6.7 Reserve</option><option value="v67forge">Stonefish_v6.7 Forge</option><option value="v67compass">Stonefish_v6.7 Compass</option><option value="v67pulse">Stonefish_v6.7 Pulse</option><option value="v66" selected>Stonefish_v6.6</option><option value="v65">Stonefish_v6.5</option><option value="v64">Stonefish_v6.4</option></select></div>
        <div class="test-control-group"><label for="diag-count">Games</label><input id="diag-count" type="number" min="1" max="1000" value="100"></div>
        <div class="test-control-group"><label for="diag-start">Starting opening index</label><input id="diag-start" type="number" min="0" max="1000000" value="0"></div>
        <div class="test-control-group"><label for="diag-opening">Starting position</label><select id="diag-opening" class="model-select"><option value="varied">Varied seeded openings (10 plies)</option><option value="standard">Standard initial position</option></select></div>
        <div class="test-control-group"><label for="diag-workers">Concurrent games</label><select id="diag-workers" class="model-select"><option>1</option><option>2</option><option>4</option><option>8</option><option selected>16</option></select></div>
        <div class="test-control-group"><label for="diag-cap">Maximum plies (unfinished if reached)</label><input id="diag-cap" type="number" min="12" max="2000" value="1000"></div>
      </div>
      <p class="helper-text">Scores come directly from each player’s search. Parallel games share your CPU, so use one game at a time for precise timings. Keep the tab active.</p>
      <div class="test-row" style="flex-wrap:wrap">
        <button id="diag-run" type="button" class="new-game-button compact">Run diagnostics</button>
        <button id="diag-stop" type="button" class="secondary-button compact" disabled>Finish active games</button>
        <button id="diag-cancel" type="button" class="secondary-button compact" disabled>Cancel active games</button>
      </div>
      <p id="diag-status" role="status" aria-live="polite">Ready · v6.7 vs v6.6 · 100 games · 16 at a time</p>
      <progress id="diag-progress" value="0" max="100" style="width:100%"></progress>
      <div class="test-controls">
        <div class="test-control-group"><label for="diag-range-start">Report from game</label><input id="diag-range-start" type="number" min="1" value="1"></div>
        <div class="test-control-group"><label for="diag-range-end">Report through game (blank = all completed)</label><input id="diag-range-end" type="number" min="1" placeholder="All"></div>
      </div>
      <div class="test-row" style="flex-wrap:wrap">
        <button id="diag-copy" type="button" class="secondary-button compact" disabled>Copy report</button>
        <button id="diag-txt" type="button" class="secondary-button compact" disabled>Download full report (.txt)</button>
        <button id="diag-json" type="button" class="secondary-button compact" disabled>Download raw data (.json)</button>
        <button id="diag-preview" type="button" class="secondary-button compact" disabled>Show selected report</button>
      </div>
      <p id="diag-export-status" role="status" aria-live="polite"></p>
      <textarea id="diag-report" readonly rows="18" aria-label="Diagnostic report" style="width:100%;box-sizing:border-box;resize:vertical;font-family:monospace" placeholder="Reports appear here when requested."></textarea>
    </div>`;
  const footer = document.querySelector('.site-footer');
  footer.before(panel);
  const get = id => document.getElementById('diag-' + id);
  const controls = ['a','b','count','start','opening','workers','cap'];
  const exportButtons = ['copy','txt','json','preview'];
  let games = [], config = null, activeRun = null, busy = false, runError = null;
  const n = (v, digits = 1) => Number.isFinite(v) ? v.toFixed(digits) : 'n/a';
  const mean = list => list.length ? list.reduce((a,b) => a+b,0)/list.length : null;
  const percentile = (list, p) => list.length ? [...list].sort((a,b)=>a-b)[Math.ceil(list.length*p)-1] : null;
  const position = m => Math.ceil(m.ply/2) + (m.color === 'w' ? '.' : '...') + m.move;
  const score = r => r?.terminal && r.terminal !== '1/2-1/2' ? 'terminal ' + r.terminal : n(r?.score,0);
  const clamp = (v,min,max) => Number.isInteger(v) && v >= min && v <= max;
  function stats() {
    const groups = new Map();
    const add = (key, m) => { if (!groups.has(key)) groups.set(key, []); groups.get(key).push(m.ms); };
    for (const g of games) for (const m of g.moves) { add(m.model,m); add(m.model+'/'+m.phase,m); }
    return new Map([...groups].map(([key,values]) => [key,{count:values.length,avg:mean(values),median:percentile(values,.5),p95:percentile(values,.95),max:values.reduce((a,b)=>Math.max(a,b),0)}]));
  }
  function flags(m, aggregates) {
    const out = [];
    const baseline = aggregates.get(m.model), local = aggregates.get(m.model+'/'+m.phase);
    if (baseline?.avg > 0 && m.ms >= 2*baseline.avg) out.push('SLOW '+n(m.ms/baseline.avg,2)+'x model mean');
    if (local?.count >= 5 && local.avg > 0 && m.ms >= 2*local.avg) out.push('SLOW '+n(m.ms/local.avg,2)+'x phase mean');
    if (m.loss >= 200) out.push('LARGE EVAL LOSS '+m.loss+' cp');
    else if (m.loss >= 100) out.push('EVAL LOSS '+m.loss+' cp');
    const sign = m.color === 'w' ? 1 : -1;
    const before = m.reviewBefore?.score, after = m.reviewAfter?.score;
    if (Number.isFinite(m.loss) && sign*before >= 150 && sign*after <= 50) out.push('ADVANTAGE LOST');
    if (Number.isFinite(m.loss) && sign*before >= -50 && sign*after <= -150) out.push('FELL BEHIND');
    if (Number.isFinite(before) && Number.isFinite(after) && Math.abs(before)<29000 && Math.abs(after)>=29000) out.push('MATE SCORE APPEARED '+(sign*after>0?'for mover':'against mover'));
    if (Number.isFinite(before) && Number.isFinite(after) && Math.abs(before)>=29000 && Math.abs(after)<29000) out.push('MATE SCORE DISAPPEARED');
    if (m.reviewAfter?.terminal) out.push('TERMINAL '+m.reviewAfter.terminal);
    if (m.repetitionCount >= 2) out.push('POSITION REPEATED '+m.repetitionCount+'x');
    if (m.nextTurnLoss >= 100) out.push('NEXT TURN DROP '+m.nextTurnLoss+' cp');
    if (m.legalMoves === 1) out.push('FORCED MOVE');
    return out;
  }
  function report(from=1,to=config.count) {
    const aggregates = stats(), out = [];
    const all = games.flatMap(g=>g.moves.map(m=>({g,m})));
    const counts = {}, reasons = {}, openings = new Set(), gameLines = new Set();
    for (const g of games) {
      counts[g.result] = (counts[g.result]||0)+1; reasons[g.reason] = (reasons[g.reason]||0)+1;
      openings.add(g.startFen); gameLines.add([...g.opening,...g.moves.map(m=>m.move)].join(' '));
    }
    out.push('STONEFISH SELF-PLAY DIAGNOSTICS v2',JSON.stringify(config),
      'Completed '+games.length+'/'+config.count+' games; report range '+from+'-'+to,
      'Results (White perspective): '+JSON.stringify(counts),'Termination reasons: '+JSON.stringify(reasons),
      'Distinct opening FENs: '+openings.size+'; distinct complete move sequences: '+gameLines.size,
      'Played moves: '+all.length+'; mean game length (including opening): '+n(mean(games.map(g=>g.opening.length+g.moves.length))),
      'Times in milliseconds; phase buckets: early <=20 plies, middle <=60, late >60.',
      'Live White-perspective scores. Loss compares the mover with the opponent’s next search. Next turn drop compares the same player across two plies. Both are estimates. Forced searches and mate scores are excluded from cp swings.',
      'Timing means use all completed games, not just selected range. No external time limit imposed on players.');
    if(runError) out.push('Run error: '+runError);
    if(config.a!==config.b){
      const totals={};
      for(const g of games){if(g.result==='*')continue;for(const [key,color] of [[g.white,'1-0'],[g.black,'0-1']]){const t=totals[key] ||= {wins:0,draws:0,losses:0};t[g.result==='1/2-1/2'?'draws':g.result===color?'wins':'losses']++;}}
      out.push('Head-to-head by model: '+JSON.stringify(totals));
    }
    out.push('\nMODEL AND PHASE TIMING');
    for (const [key,v] of aggregates) out.push(key+' moves='+v.count+' mean='+n(v.avg)+' median='+n(v.median)+' p95='+n(v.p95)+' max='+n(v.max));
    function reference(entry) {
      const {g,m}=entry;return 'Game '+g.jobId+' '+m.model+' '+position(m)+' | '+n(m.ms)+'ms | loss='+n(m.loss,0)+' | FEN '+m.fen;
    }
    const flagCounts = {};
    for (const {m} of all) {
      const tally = flagCounts[m.model] ||= {moves:0, slowModelMean:0, slowPhaseMean:0, loss100:0, loss200:0, advantageLost:0, fellBehind:0, repeated:0};
      tally.moves++;
      for (const f of flags(m,aggregates)) {
        if(f.includes('x model mean'))tally.slowModelMean++;
        if(f.includes('x phase mean'))tally.slowPhaseMean++;
        if(f.startsWith('EVAL LOSS')||f.startsWith('LARGE EVAL LOSS'))tally.loss100++;
        if(f.startsWith('LARGE EVAL LOSS'))tally.loss200++;
        if(f==='ADVANTAGE LOST')tally.advantageLost++;
        if(f==='FELL BEHIND')tally.fellBehind++;
        if(f.startsWith('POSITION REPEATED'))tally.repeated++;
      }
    }
    out.push('Diagnostic flag counts by model: '+JSON.stringify(flagCounts));
    out.push('\nTOP EVALUATION LOSSES (batch-wide)');
    for (const entry of all.filter(x=>Number.isFinite(x.m.loss)&&x.m.loss>0).sort((a,b)=>b.m.loss-a.m.loss).slice(0,20))out.push(reference(entry));
    out.push('\nSLOWEST RELATIVE TO MODEL MEAN (batch-wide)');
    for (const entry of [...all].sort((a,b)=>b.m.ms/(aggregates.get(b.m.model)?.avg||1)-a.m.ms/(aggregates.get(a.m.model)?.avg||1)).slice(0,20))out.push(reference(entry));
    out.push('\nFULL GAME RECORDS (coordinate/UCI notation; replay from standard start)');
    for (const g of games.filter(g=>g.jobId>=from && g.jobId<=to)) {
      out.push('\n=== GAME '+g.jobId+' | '+g.white+' (White) vs '+g.black+' (Black) | '+g.result+' | '+g.reason+' ===',
        'Opening index '+g.openingIndex+'; start FEN: '+g.startFen,
        'Moves: '+[...g.opening,...g.moves.map(m=>m.move)].join(' ')+' '+g.result,
        'Final FEN: '+g.finalFen,
        'Mean timed move: '+n(mean(g.moves.map(m=>m.ms)))+'ms; total think: '+n(g.moves.reduce((s,m)=>s+m.ms,0))+'ms');
      const worst = g.moves.filter(m=>Number.isFinite(m.loss)).sort((a,b)=>b.loss-a.loss)[0];
      if(worst&&worst.loss>0)out.push('Largest estimated deterioration: '+position(worst)+' '+worst.model+' loss='+worst.loss+' cp; FEN '+worst.fen);
      out.push('Significant moves:');
      let count=0;
      for(const m of g.moves){const f=flags(m,aggregates);if(!f.length)continue;count++;
        out.push(position(m)+' '+m.model+' | '+f.join('; ')+' | '+n(m.ms)+'ms | live '+score(m.reviewBefore)+' -> '+score(m.reviewAfter)+' | FEN '+m.fen);}
      if(!count)out.push('None at configured thresholds.');
      for (const m of g.moves) {
        const s = m.search;
        if (s?.replyChecks || s?.extraNodes || s?.forecastExit) {
          out.push('ReplyGuard '+position(m)+' '+JSON.stringify({
            checks:s.replyChecks, failed:s.replyFailures, forecastExit:s.forecastExit,
            opponentNodes:s.extraNodes, reversal:s.reversal
          }));
        }
      }
      out.push('Every timed move: move model ms live-before/after loss depth nodes legal player-white-score');
      for(const m of g.moves)out.push([position(m),m.model,n(m.ms),score(m.reviewBefore)+'/'+score(m.reviewAfter),n(m.loss,0),m.search?.depth??'-',m.search?.nodes??'-',m.legalMoves,n(m.playerWhiteScore,0)].join(' '));
    }
    return out.join('\n');
  }
  function rangeReport(){
    const start=Number(get('range-start').value), end=get('range-end').value?Number(get('range-end').value):config.count;
    if(!clamp(start,1,config.count)||!clamp(end,start,config.count)||!games.some(g=>g.jobId>=start&&g.jobId<=end))throw new Error('Choose a range containing at least one completed game.');
    return report(start,end);
  }
  function download(content,type,extension){
    const url=URL.createObjectURL(new Blob([content],{type}));
    const a=document.createElement('a');a.href=url;a.download='stonefish-diagnostics-'+new Date().toISOString().replace(/[:.]/g,'-')+'.'+extension;
    document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  function exportsEnabled(){for(const id of exportButtons)get(id).disabled=!games.length;}
  function setBusy(value){busy=value;for(const id of controls)get(id).disabled=value;get('run').disabled=value;get('stop').disabled=!value;get('cancel').disabled=!value;}
  function showProgress(run) {
    const slots = [...run.pool.values()];
    const plies = slots.reduce((sum,s)=>sum+s.ply,0);
    get('status').textContent = (run.stopping ? 'Finishing · ' : '') +
      games.length+'/'+config.count+' completed · '+slots.length+' active · '+plies+' plies in progress';
  }
  function finish(run, label, error) {
    if(activeRun!==run)return;
    activeRun=null;
    for(const worker of run.pool.keys())worker.terminate();
    run.pool.clear();
    runError=error ? String(error.message||error) : null;
    setBusy(false);
    exportsEnabled();
    get('status').textContent=(runError?'Error: '+runError:label)+' · '+games.length+'/'+config.count+' completed games retained.';
  }
  function assign(run, worker) {
    if(run.stopping || run.next>=config.count){
      run.pool.delete(worker);
      worker.terminate();
      if(!run.pool.size)finish(run,run.stopping?'Stopped':'Finished');
      return;
    }
    const i=run.next++, same=config.a===config.b, swap=!same && i%2===1;
    const job={jobId:i+1,whiteModelKey:swap?config.b:config.a,blackModelKey:swap?config.a:config.b,
      openingIndex:config.start+(same?i:Math.floor(i/2)),varied:config.varied,maxPlies:config.maxPlies};
    run.pool.set(worker,{jobId:job.jobId,ply:0});
    worker.postMessage(job);
  }
  function addWorker(run) {
    const worker=new Worker('diagnostic-worker.js?v=pulse01');
    worker.onerror=e=>finish(run,null,e.message||'Diagnostic worker failed to load');
    worker.onmessageerror=()=>finish(run,null,'Unreadable worker response');
    worker.onmessage=({data})=>{
      const slot=run.pool.get(worker);
      if(activeRun!==run||!slot||data.jobId!==slot.jobId)return;
      if(data.progress){
        slot.ply=data.progress.ply;
        showProgress(run);
        return;
      }
      if(data.error||data.result?.jobId!==slot.jobId){
        finish(run,null,data.error||'Invalid game result');
        return;
      }
      games.push(data.result);
      games.sort((a,b)=>a.jobId-b.jobId);
      get('progress').value=games.length;
      exportsEnabled();
      try{assign(run,worker);}catch(e){finish(run,null,e);}
      if(activeRun===run)showProgress(run);
    };
    assign(run,worker);
  }
  get('run').onclick=()=>{
    if(busy)return;
    const count=Number(get('count').value), start=Number(get('start').value), cap=Number(get('cap').value);
    const workers=Number(get('workers').value);
    if(!clamp(count,1,1000)||!clamp(start,0,1000000)||!clamp(cap,12,2000)||!clamp(workers,1,16)){
      get('status').textContent='Invalid game count, concurrency, opening index or ply cap.';return;
    }
    if(games.length&&!confirm('Starting a new run replaces the previous results. Export them first if needed. Continue?'))return;
    config={a:get('a').value,b:get('b').value,count,start,varied:get('opening').value==='varied',
      maxPlies:cap,workers:Math.min(workers,count),scoreSource:'live-players',started:new Date().toISOString(),userAgent:navigator.userAgent};
    games=[];runError=null;get('report').value='';get('range-start').value='1';get('range-end').value='';get('export-status').textContent='';
    setBusy(true);exportsEnabled();get('progress').max=count;get('progress').value=0;
    const run=activeRun={pool:new Map(),next:0,stopping:false};
    try{
      for(let i=0;i<config.workers;i++)addWorker(run);
      showProgress(run);
    }catch(e){finish(run,null,e);}
  };
  get('stop').onclick=()=>{
    if(!activeRun)return;
    activeRun.stopping=true;
    get('stop').disabled=true;
    showProgress(activeRun);
  };
  get('cancel').onclick=()=>{if(activeRun)finish(activeRun,'Cancelled');};
  get('preview').onclick=()=>{try{get('report').value=rangeReport();get('export-status').textContent='Selected report ready.';}catch(e){get('export-status').textContent=e.message;}};
  get('copy').onclick=async()=>{try{const value=rangeReport();get('report').value=value;
    if(navigator.clipboard?.writeText){try{await navigator.clipboard.writeText(value);get('export-status').textContent='Report copied ('+value.length+' characters).';return;}catch{}}
    get('report').focus();get('report').select();get('export-status').textContent='Clipboard unavailable. Report selected; copy manually or download.';
  }catch(e){get('export-status').textContent=e.message;}};
  get('txt').onclick=()=>download(report(),'text/plain;charset=utf-8','txt');
  get('json').onclick=()=>download(JSON.stringify({format:'stonefish-diagnostics-v2',config,runError,games},null,2),'application/json','json');
})();
