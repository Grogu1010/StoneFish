const game = new Chess();

const boardElement = document.getElementById('board');
const statusElement = document.getElementById('status');
const lastMoveElement = document.getElementById('last-move');
const newGameButton = document.getElementById('new-game');
const modelSelect = document.getElementById('model-select');
const heroModel = document.getElementById('hero-model');
const heroSubtitle = document.getElementById('hero-subtitle');
const botTrait = document.getElementById('bot-trait');
const logicLines = document.getElementById('logic-lines');
const watchWhiteSelect = document.getElementById('watch-white');
const watchBlackSelect = document.getElementById('watch-black');
const watchButton = document.getElementById('watch-game');
const testCountInput = document.getElementById('test-count');
const runTestButton = document.getElementById('run-test');
const testResults = document.getElementById('test-results');
const testWorkers = document.getElementById('test-workers');
const isDevPage = document.body.dataset.stonefishPage === 'dev';
const testModelCheckboxes = [...document.querySelectorAll('input[name="test-model"]')];

const pieceSymbols = {
  wp: '♙', wn: '♘', wb: '♗', wr: '♖', wq: '♕', wk: '♔',
  bp: '♟', bn: '♞', bb: '♝', br: '♜', bq: '♛', bk: '♚'
};

const v4Logic = [
  'Take mate in 1 and preserve v3 tactical/material safety',
  'Prefer stronger promotions and immediate castling',
  'Develop minor pieces before positional tie-breaks',
  'Avoid leaving high-value own pieces hanging',
  'When ahead by 2.5+ material, avoid cycling back to an already-seen position',
  'Prefer more legal movement options',
  'Use queen discipline, repetition, 50-move, endgame, support, king, centre, pawn, rook, and control tie-breaks'
];

const v45Logic = [
  'Recognise common forced-mate geometries',
  'Follow a weighted 25-line White / 25-line Black opening repertoire',
  'If the opponent leaves the chosen line, re-weight only openings still compatible with the game',
  'Use Stonefish_v4 tactical/material and positional filtering as the base',
  'Use inverse knowledge to restrict opponent checking chances and mobility',
  'Keep tightening named mating nets such as ladder, triangle, back-rank, smothered, Arabian, kill-box, and Boden patterns'
];

function resolveModelMove(fnName) {
  return function(game, opts) {
    const fn = (typeof globalThis !== 'undefined' && typeof globalThis[fnName] === 'function')
      ? globalThis[fnName]
      : (typeof window !== 'undefined' && typeof window[fnName] === 'function')
        ? window[fnName]
        : null;
    if (fn) return fn(game, opts);
    console.warn('Model function not ready or undefined: ' + fnName);
    return null;
  };
}

const models = {
  v1: { name: 'Stonefish_v1', trait: 'Random-move engine', subtitle: 'It sees every legal move and picks one completely at random.', logic: ['Find every legal move', 'Pick one at random', 'Play it'], getMove: resolveModelMove('getStonefishMove') },
  v2: { name: 'Stonefish_v2', trait: 'One-ply defensive engine', subtitle: 'Takes mate in one, avoids giving mate in one, then minimises the biggest capture available to the opponent next move.', logic: ['Take mate in 1', 'Avoid allowing mate in 1', 'Minimise the opponent’s biggest next capture'], getMove: resolveModelMove('getStonefishV2Move') },
  v3: { name: 'Stonefish_v3', trait: 'Three-ply material engine', subtitle: 'Scores material across its move, the opponent’s best reply, and its own best response. Bishops are worth 3.1.', logic: ['Take mate in 1', 'Avoid opponent mate in 1 whenever possible', 'Maximise the worst three-ply material trade'], getMove: resolveModelMove('getStonefishV3Move') },
  v4: { name: 'Stonefish_v4', trait: 'Same-depth positional engine', subtitle: 'Stonefish_v3 material logic plus the tested same-depth v4 development, safety, mobility, repetition, and positional filters.', logic: v4Logic, getMove: resolveModelMove('getStonefishV4Move') },
  v45: { name: 'Stonefish_v4.5', trait: 'Knowledge-layer engine', subtitle: 'Stonefish_v4 plus weighted openings, forced-mate patterns, and inverse opponent-restriction filters.', logic: v45Logic, getMove: resolveModelMove('getStonefishV45Move') }
};

function ensureLatestModelsRegistered() {
  if (typeof globalThis.getStonefishV67ReserveMove === 'function' && !models.v67reserve) {
    models.v67reserve = {
      name: 'Stonefish_v6.7 Reserve', trait: 'Previous flagship',
      subtitle: 'Adaptive search with deeper reply checks and solved king-and-pawn endings.',
      logic: ['Check tactical replies', 'Verify close alternatives', 'Solve pawn endings'],
      getMove: resolveModelMove('getStonefishV67ReserveMove')
    };
  }
  if (typeof globalThis.getStonefishV67ForgeMove === 'function' && !models.v67forge) {
    models.v67forge = {
      name: 'Stonefish_v6.7 Forge', trait: 'Experimental',
      subtitle: 'Verifies discovered checks and learns which quiet moves improve the position.',
      logic: ['Check tactical replies', 'Verify close alternatives', 'Solve pawn endings'],
      getMove: resolveModelMove('getStonefishV67ForgeMove')
    };
  }
  if (typeof globalThis.getStonefishV67CompassMove === 'function' && !models.v67compass) {
    models.v67compass = {
      name: 'Stonefish_v6.7 Compass', trait: 'Experimental',
      subtitle: 'Ranks quiet moves using learned square safety and game phase.',
      logic: ['Check tactical replies', 'Verify close alternatives', 'Solve pawn endings'],
      getMove: resolveModelMove('getStonefishV67CompassMove')
    };
  }
  if (typeof globalThis.getStonefishV67PulseMove === 'function' && !models.v67pulse) {
    models.v67pulse = {
      name: 'Stonefish_v6.7 Pulse', trait: 'Experimental',
      subtitle: 'Blends the classical evaluation with a small incremental neural network.',
      logic: ['Update both neural perspectives', 'Rank quiet replies', 'Solve pawn endings'],
      getMove: resolveModelMove('getStonefishV67PulseMove')
    };
  }
  if (typeof globalThis.getStonefishV67Move === 'function' && !models.v67) {
    models.v67 = {
      name: 'Stonefish_v6.7 Vanguard', trait: 'King safety · flagship',
      subtitle: 'Looks for safe checks, escape squares and overloaded defenders.',
      logic: ['Find supported threats', 'Assess king escape routes', 'Verify the strongest reply'],
      getMove: resolveModelMove('getStonefishV67Move')
    };
  }
  if (typeof globalThis.getStonefishV66Move === 'function' && !models.v66) {
    models.v66 = {
      name: 'Stonefish_v6.6', trait: 'ReplyGuard · flagship',
      subtitle: 'Uses self-play training to judge piece placement and checks defensive replies before moving.',
      logic: ['Evaluate piece placement using learned scores', 'Check tactical replies', 'Compare quiet retreats with alternatives'],
      getMove: resolveModelMove('getStonefishV66Move')
    };
  }
  if (!models.v65) models.v65 = { name: "Stonefish_v6.5", trait: "RazorRescue · previous flagship", subtitle: "Rechecks tactical threats before pruning shallow lines.", logic: ["Live WebAssembly search", "Check for threefold repetition and drawing replies", "Continue searching when a tactical reply challenges the cutoff"], getMove: resolveModelMove("getStonefishV65Move") };
  if (!models.v63) {
    models.v63 = {
      name: 'Stonefish_v6.3',
      trait: 'ARMX 1.5 Ultra',
      subtitle: 'Stonefish engine with adaptive native search, guarded convergence, and exact basic endgames.',
      logic: ['Search with the Stonefish evaluator', 'Verify the leading move as depth increases', 'Solve basic endgames exactly'],
      getMove: resolveModelMove('getStonefishV63Move')
    };
  }
  if (!models.v64) {
    models.v64 = {
      name: 'Stonefish_v6.4',
      trait: 'WebAssembly search · ARMX 1.5 Ultra',
      subtitle: 'Optimized engine with live WebAssembly search, 2-way transposition table, correction history, and ARMX 1.5 Ultra.',
      logic: ['Search faster with compact WebAssembly and inline 2-way TT', 'Refine evaluation with correction and capture history', 'Control search depth and time with ARMX 1.5 Ultra'],
      getMove: (game, opts) => sfGetV64Move(game, opts)
    };
  }
  if (!models.v61) {
    models.v61 = {
      name: 'Stonefish_v6.1',
      trait: 'Optimized deep search · ARMX 1.1',
      subtitle: 'Reference comparison model for Stonefish_v6.2.',
      logic: ['v6 evaluation and deep PVS search', 'ARMX 1.1 opponent adaptation', 'Optimized evaluation caching and root-history lookup'],
      getMove: resolveModelMove('getStonefishV61Move')
    };
  }
  if (!models.v62) {
    models.v62 = {
      name: 'Stonefish_v6.2',
      trait: 'Premier WebAssembly search · ARMX 1.5',
      subtitle: 'The previous Stonefish release combining WebAssembly search with ARMX 1.5.',
      logic: ['WebAssembly PVS search', 'ARMX 1.5 adaptive search planning', 'Exact evaluation caching and indexed root-history lookup'],
      getMove: resolveModelMove('getStonefishV62Move')
    };
  }
  if (!models.v62zero) {
    models.v62zero = {
      name: 'Stonefish_v6.2 Zero',
      trait: 'Position recovery · WebAssembly',
      subtitle: 'Stonefish v6.2 play with position recovery when behind and exact play in basic endgames.',
      logic: [
        'Use Stonefish v6.2 to search ordinary positions',
        'Recognise exact draws and basic endgames',
        'Search deeper under pressure and compare the opponent’s strongest replies'
      ],
      getMove: resolveModelMove('getStonefishV62ZeroMove')
    };
  }
}
ensureLatestModelsRegistered();

let selectedSquare = null;
let legalTargets = [];
let botThinking = false;
let lastMoveSquares = [];
let selectedModel = 'v67';
let watchTimer = null;
let watchMode = false;
let testing = false;
let testWorker = null;

function clearV45BookState() { if (typeof STONEFISH_V45_BOOK_STATE !== 'undefined') STONEFISH_V45_BOOK_STATE.delete(game); }

function renderBoard() {
  boardElement.innerHTML = '';
  for (let rank = 8; rank >= 1; rank -= 1) {
    for (let fileIndex = 0; fileIndex < 8; fileIndex += 1) {
      const file = String.fromCharCode(97 + fileIndex);
      const square = `${file}${rank}`;
      const piece = game.get(square);
      const squareButton = document.createElement('button');
      squareButton.type = 'button';
      squareButton.className = `square ${(rank + fileIndex) % 2 === 0 ? 'light' : 'dark'}`;
      squareButton.dataset.square = square;
      squareButton.setAttribute('role', 'gridcell');
      squareButton.setAttribute('aria-label', describeSquare(square, piece));
      if (selectedSquare === square) squareButton.classList.add('selected');
      if (legalTargets.includes(square)) squareButton.classList.add('legal-target');
      if (lastMoveSquares.includes(square)) squareButton.classList.add('last-move-square');
      if (piece) {
        const pieceSpan = document.createElement('span');
        pieceSpan.className = `piece ${piece.color === 'w' ? 'white-piece' : 'black-piece'}`;
        pieceSpan.textContent = pieceSymbols[`${piece.color}${piece.type}`];
        squareButton.appendChild(pieceSpan);
      }
      squareButton.addEventListener('click', () => handleSquareClick(square));
      boardElement.appendChild(squareButton);
    }
  }
}

function describeSquare(square, piece) {
  if (!piece) return `${square}, empty`;
  const names = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };
  return `${square}, ${piece.color === 'w' ? 'White' : 'Black'} ${names[piece.type]}`;
}

function clearSelection() { selectedSquare = null; legalTargets = []; }
function selectSquare(square) { selectedSquare = square; legalTargets = game.moves({ square, verbose: true }).map(move => move.to); renderBoard(); }

function handleSquareClick(square) {
  if (watchMode || testing || botThinking || game.game_over() || game.turn() !== 'w') return;
  const piece = game.get(square);
  if (!selectedSquare) { if (piece && piece.color === 'w') selectSquare(square); return; }
  if (square === selectedSquare) { clearSelection(); renderBoard(); return; }
  if (piece && piece.color === 'w') { selectSquare(square); return; }
  const move = game.move({ from: selectedSquare, to: square, promotion: 'q' });
  if (!move) return;
  lastMoveSquares = [move.from, move.to];
  clearSelection();
  lastMoveElement.textContent = `You played ${move.san}.`;
  updateStatus();
  renderBoard();
  if (!game.game_over()) {
    botThinking = true;
    statusElement.textContent = `${models[selectedModel].name} is thinking…`;
    window.setTimeout(makeSelectedBotMove, 450);
  }
}

function playMoveOnGame(targetGame, move) { return move ? targetGame.move({ from: move.from, to: move.to, promotion: move.promotion || 'q' }) : null; }

async function makeSelectedBotMove() {
  const model = models[selectedModel];
  const history = game.historyStack;
  const position = game.fastPositionKey();
  const move = await model.getMove(game);
  if (game.historyStack !== history || game.fastPositionKey() !== position || models[selectedModel] !== model) return;
  if (move) {
    const playedMove = playMoveOnGame(game, move);
    lastMoveSquares = [playedMove.from, playedMove.to];
    lastMoveElement.textContent = `${model.name} played ${playedMove.san}.`;
  }
  botThinking = false;
  updateStatus();
  renderBoard();
}

function updateStatus() {
  if (watchMode) return updateWatchStatus();
  if (game.in_checkmate()) { statusElement.textContent = `Checkmate. ${game.turn() === 'w' ? models[selectedModel].name : 'You'} won.`; return; }
  if (game.in_draw()) { statusElement.textContent = 'Draw.'; return; }
  const checkText = game.in_check() ? ' Check!' : '';
  statusElement.textContent = game.turn() === 'w' ? `Your move. You are White.${checkText}` : `${models[selectedModel].name} to move.${checkText}`;
}

function updateModelUI() {
  const model = models[selectedModel];
  heroModel.textContent = model.name;
  heroSubtitle.textContent = model.subtitle;
  botTrait.textContent = model.trait;
  logicLines.innerHTML = model.logic.map((line, index) => `<div class="logic-line"><span>${String(index + 1).padStart(2, '0')}.</span><p>${line}</p></div>`).join('');
}

function getWatchMatchup() {
  const whiteKey = watchWhiteSelect && models[watchWhiteSelect.value] ? watchWhiteSelect.value : 'v66';
  const blackKey = watchBlackSelect && models[watchBlackSelect.value] ? watchBlackSelect.value : 'v62zero';
  return { whiteKey, blackKey };
}

function updateWatchButtonLabel() {
  if (watchMode) {
    watchButton.textContent = 'Stop watching';
    return;
  }
  const { whiteKey, blackKey } = getWatchMatchup();
  const whiteModel = models[whiteKey];
  const blackModel = models[blackKey];
  if (!whiteModel || !blackModel) return;
  watchButton.textContent = `Watch ${whiteModel.name} vs ${blackModel.name}`;
}

function setWatchSelectsDisabled(disabled) {
  if (watchWhiteSelect) watchWhiteSelect.disabled = disabled;
  if (watchBlackSelect) watchBlackSelect.disabled = disabled;
}

function stopWatching() {
  watchMode = false;
  if (watchTimer) window.clearTimeout(watchTimer);
  watchTimer = null;
  setWatchSelectsDisabled(testing);
  updateWatchButtonLabel();
}

function resetGame() {
  stopWatching();
  game.reset();
  clearV45BookState();
  clearSelection();
  lastMoveSquares = [];
  botThinking = false;
  lastMoveElement.textContent = `${models[selectedModel].name} is waiting.`;
  renderBoard();
  updateStatus();
}

function startWatching() {
  if (testing) return;
  if (watchMode) { stopWatching(); statusElement.textContent = 'Spectator game paused.'; return; }
  if (typeof sfBotTimer !== 'undefined' && sfBotTimer) { window.clearTimeout(sfBotTimer); sfBotTimer = null; }
  botThinking = false;
  game.reset();
  clearV45BookState();
  clearSelection();
  lastMoveSquares = [];
  if (typeof sfMoveLog !== 'undefined') sfMoveLog = [];
  if (typeof sfResigned !== 'undefined') sfResigned = false;
  if (typeof sfPendingPromotion !== 'undefined') sfPendingPromotion = null;
  if (typeof stonefishUiGameEnded !== 'undefined') stonefishUiGameEnded = false;

  const { whiteKey, blackKey } = getWatchMatchup();
  watchMode = true;
  setWatchSelectsDisabled(true);
  updateWatchButtonLabel();
  lastMoveElement.textContent = `${models[whiteKey].name} is White. ${models[blackKey].name} is Black.`;
  renderBoard();
  updateWatchStatus();
  if (typeof sfRefreshPositionUi === 'function') sfRefreshPositionUi();
  if (typeof sfCoach !== 'undefined' && sfCoach.onPositionChanged) sfCoach.onPositionChanged({ resetReview: true, force: true });
  watchTimer = window.setTimeout(playWatchMove, 3000);
}

function updateWatchStatus() {
  const { whiteKey, blackKey } = getWatchMatchup();
  const sameModel = whiteKey === blackKey;
  if (game.in_checkmate()) {
    const winnerColor = game.turn() === 'w' ? 'Black' : 'White';
    const winnerName = models[game.turn() === 'w' ? blackKey : whiteKey].name;
    statusElement.textContent = sameModel
      ? `Checkmate. ${winnerColor} (${winnerName}) won the spectator game.`
      : `Checkmate. ${winnerName} won the spectator game.`;
    stopWatching();
    if (typeof sfRefreshPositionUi === 'function') sfRefreshPositionUi();
    return;
  }
  if (game.in_draw()) {
    statusElement.textContent = 'Spectator game ended in a draw.';
    stopWatching();
    if (typeof sfRefreshPositionUi === 'function') sfRefreshPositionUi();
    return;
  }
  const sideColor = game.turn() === 'w' ? 'White' : 'Black';
  const sideName = models[game.turn() === 'w' ? whiteKey : blackKey].name;
  const label = sameModel ? `${sideName} (${sideColor})` : sideName;
  statusElement.textContent = `${label} to move.${game.in_check() ? ' Check!' : ''}`;
}

async function playWatchMove() {
  if (!watchMode || game.game_over()) return updateWatchStatus();
  const { whiteKey, blackKey } = getWatchMatchup();
  const sameModel = whiteKey === blackKey;
  const color = game.turn();
  const moveNumber = game.fullmove;
  const model = models[color === 'w' ? whiteKey : blackKey];
  const history = game.historyStack;
  const position = game.fastPositionKey();
  const move = await model.getMove(game);
  if (!watchMode || game.historyStack !== history || game.fastPositionKey() !== position) return;
  const playedMove = playMoveOnGame(game, move);
  if (playedMove) {
    lastMoveSquares = [playedMove.from, playedMove.to];
    if (typeof sfRecordMove === 'function') sfRecordMove(playedMove, color, moveNumber);
    if (typeof sfPlayMoveSound === 'function') sfPlayMoveSound(playedMove);
    const moverLabel = sameModel ? `${model.name} (${color === 'w' ? 'White' : 'Black'})` : model.name;
    lastMoveElement.textContent = `${moverLabel} played ${playedMove.san}.`;
  }
  renderBoard();
  updateWatchStatus();
  if (typeof sfRefreshPositionUi === 'function') sfRefreshPositionUi();
  if (typeof sfCoach !== 'undefined' && sfCoach.onPositionChanged) sfCoach.onPositionChanged({ force: true });
  if (watchMode && !game.game_over()) watchTimer = window.setTimeout(playWatchMove, 3000);
}

function percent(value, total) { return total ? `${((value / total) * 100).toFixed(1)}%` : '0.0%'; }
function modelDisplayName(key) { ensureLatestModelsRegistered(); return models[key]?.name || `Unavailable model (${String(key ?? 'missing key')})`; }
function pairKey(a, b) { return [a, b].sort().join('::'); }
function getSelectedTestModels() {
  return Array.from(document.querySelectorAll('#test-models input[name="test-model"]:checked')).map(box => box.value);
}

function createStats(selectedKeys) {
  const overall = {}, matchups = {};
  for (const key of selectedKeys) overall[key] = { wins: 0, losses: 0, draws: 0, games: 0 };
  for (let i = 0; i < selectedKeys.length; i += 1) for (let j = i + 1; j < selectedKeys.length; j += 1) {
    const a = selectedKeys[i], b = selectedKeys[j];
    matchups[pairKey(a, b)] = { a, b, aWins: 0, bWins: 0, draws: 0, games: 0, targetGames: 0 };
  }
  return { overall, matchups };
}

function buildSchedule(selectedKeys, totalGames, stats) {
  const pairs = [];
  for (let i = 0; i < selectedKeys.length; i += 1) for (let j = i + 1; j < selectedKeys.length; j += 1) pairs.push([selectedKeys[i], selectedKeys[j]]);
  const baseGames = Math.floor(totalGames / pairs.length), remainder = totalGames % pairs.length;
  const pairTargets = pairs.map((pair, index) => ({ pair, count: baseGames + (index < remainder ? 1 : 0) }));
  for (const entry of pairTargets) { const [a, b] = entry.pair; stats.matchups[pairKey(a, b)].targetGames = entry.count; }
  const jobs = [], maxRounds = Math.max(...pairTargets.map(entry => entry.count));
  for (let round = 0; round < maxRounds; round += 1) pairTargets.forEach((entry, pairIndex) => {
    if (round >= entry.count) return;
    const [a, b] = entry.pair, aIsWhite = (round + pairIndex) % 2 === 0;
    jobs.push({ a, b, whiteModelKey: aIsWhite ? a : b, blackModelKey: aIsWhite ? b : a });
  });
  return jobs;
}

function applyResult(stats, job, result) {
  const matchup = stats.matchups[pairKey(job.a, job.b)];
  matchup.games += 1; stats.overall[job.a].games += 1; stats.overall[job.b].games += 1;
  if (result === 'draw') { matchup.draws += 1; stats.overall[job.a].draws += 1; stats.overall[job.b].draws += 1; return; }
  const winner = result === 'white' ? job.whiteModelKey : job.blackModelKey;
  const loser = winner === job.a ? job.b : job.a;
  stats.overall[winner].wins += 1; stats.overall[loser].losses += 1;
  if (winner === matchup.a) matchup.aWins += 1; else matchup.bWins += 1;
}

function renderRoundRobin(stats, selectedKeys, completed, total, done = false) {
  const overallRows = selectedKeys.map(key => { const s = stats.overall[key]; return `<div class="result-row"><strong>${modelDisplayName(key)}</strong><span>${s.wins}W · ${s.losses}L · ${s.draws}D · ${s.games} played</span><span>W ${percent(s.wins, s.games)} · L ${percent(s.losses, s.games)} · D ${percent(s.draws, s.games)}</span></div>`; }).join('');
  const matchupRows = Object.values(stats.matchups).map(m => { const aLosses = m.games - m.aWins - m.draws, bLosses = m.games - m.bWins - m.draws; return `<div class="matchup-row"><strong>${modelDisplayName(m.a)} vs ${modelDisplayName(m.b)}</strong><span>${m.games}/${m.targetGames} games</span><span>${modelDisplayName(m.a)}: ${m.aWins}W · ${aLosses}L · ${m.draws}D — W ${percent(m.aWins, m.games)} · D ${percent(m.draws, m.games)}</span><span>${modelDisplayName(m.b)}: ${m.bWins}W · ${bLosses}L · ${m.draws}D — W ${percent(m.bWins, m.games)} · D ${percent(m.draws, m.games)}</span></div>`; }).join('');
  testResults.innerHTML = `<div class="test-progress-heading">${done ? 'Final' : 'Running'} — ${completed} / ${total} total games</div><div class="results-section-title">Overall</div>${overallRows}<div class="results-section-title">Matchups</div>${matchupRows}`;
}

function setTestControlsDisabled(disabled) {
  runTestButton.disabled = disabled; modelSelect.disabled = disabled; testCountInput.disabled = disabled; watchButton.disabled = disabled; newGameButton.disabled = disabled;
  if (testWorkers) testWorkers.disabled = disabled;
  setWatchSelectsDisabled(disabled || watchMode);
  document.querySelectorAll('#test-models input[name="test-model"]').forEach(box => { box.disabled = disabled; });
}
function getTestWorker() { if (!testWorker) testWorker = new Worker(`test-worker.js?v=${Date.now()}`); return testWorker; }
function runWorkerGame(worker, job, onProgress = null) {
  return new Promise((resolve, reject) => {
    const cleanup = () => {
      worker.removeEventListener('message', handler);
      worker.removeEventListener('error', failed);
      worker.removeEventListener('messageerror', unreadable);
    };
    const failed = event => {
      cleanup();
      reject(new Error(event.message || 'Engine worker failed to load. Reload the page and retry.'));
    };
    const unreadable = () => {
      cleanup();
      reject(new Error('Engine worker returned an unreadable message.'));
    };
    const handler = event => {
      if (!event.data || event.data.jobId !== job.jobId) return;
      if (event.data.progress) { if (onProgress) onProgress(event.data.progress); return; }
      cleanup();
      if (event.data.error) reject(new Error(event.data.error)); else resolve(event.data.result);
    };
    worker.addEventListener('message', handler);
    worker.addEventListener('error', failed);
    worker.addEventListener('messageerror', unreadable);
    try { worker.postMessage({ ...job, liveProgress: !!onProgress }); }
    catch (error) { cleanup(); reject(error); }
  });
}

async function runRoundRobinTest() {
  if (testing) return;
  const selectedKeys = getSelectedTestModels();
  if (selectedKeys.length < 2) { testResults.textContent = 'Select at least two models.'; return; }
  stopWatching();
  const requested = Number.parseInt(testCountInput.value, 10);
  const totalGames = Number.isFinite(requested) ? Math.max(1, Math.min(10000, requested)) : 100;
  testCountInput.value = totalGames;
  const stats = createStats(selectedKeys), schedule = buildSchedule(selectedKeys, totalGames, stats);
  testing = true; setTestControlsDisabled(true); renderRoundRobin(stats, selectedKeys, 0, schedule.length);
  try {
    const worker = getTestWorker();
    for (let i = 0; i < schedule.length; i += 1) {
      const job = schedule[i];
      const result = await runWorkerGame(worker, { jobId: i + 1, whiteModelKey: job.whiteModelKey, blackModelKey: job.blackModelKey, maxPlies: 1000 });
      applyResult(stats, job, result); renderRoundRobin(stats, selectedKeys, i + 1, schedule.length);
    }
    renderRoundRobin(stats, selectedKeys, schedule.length, schedule.length, true);
  } catch (error) {
    testResults.textContent = `Test stopped: ${error.message}`;
    if (testWorker) testWorker.terminate();
    testWorker = null;
  } finally { testing = false; setTestControlsDisabled(false); }
}

modelSelect.addEventListener('change', () => { selectedModel = modelSelect.value; updateModelUI(); resetGame(); });
if (watchWhiteSelect) watchWhiteSelect.addEventListener('change', updateWatchButtonLabel);
if (watchBlackSelect) watchBlackSelect.addEventListener('change', updateWatchButtonLabel);
newGameButton.addEventListener('click', () => resetGame());
watchButton.addEventListener('click', startWatching);
runTestButton?.addEventListener('click', runRoundRobinTest);

// Initial rendering is deferred until all model registrations and UI patches load.

// UI registrations and lab enhancements.

// --- Stonefish_ui_speed_patch.js ---
// StoneFish UI latency patch.
// Keep engine choice/search untouched: remove artificial waits and avoid asking
// the rules engine to regenerate moves the UI or bot has already proven legal.
let stonefishUiGameEnded = false;
let stonefishUiSelectedRawMoves = [];

// Commit a raw move that was produced by fastMoves() for this exact position.
// This mirrors Chess.move() after its legal-move lookup, so SAN/history/check
// behavior stays the same while skipping that redundant lookup.
function stonefishUiCommitKnownRaw(targetGame, raw) {
  const publicBefore = targetGame._publicMove(raw, false);
  targetGame._applyRaw(raw, true);
  const check = targetGame.in_check();
  const mate = check && !targetGame.fastHasLegalMove();
  return { ...publicBefore, san: targetGame._notation(raw, check, mate) };
}

// Every StoneFish model returns the exact raw legal move it selected. Reuse it
// instead of converting it to coordinates and generating every legal move again.
playMoveOnGame = function(targetGame, move) {
  if (!move) return null;
  if (move._raw) return stonefishUiCommitKnownRaw(targetGame, move._raw);
  return targetGame.move({ from: move.from, to: move.to, promotion: move.promotion || 'q' });
};

const stonefishUiBaseClearSelection = clearSelection;
clearSelection = function() {
  stonefishUiSelectedRawMoves = [];
  stonefishUiBaseClearSelection();
};

// Highlighting only needs destination squares. Keep the matching raw moves so a
// second click can commit the already-validated move without another fastMoves().
selectSquare = function(square) {
  selectedSquare = square;
  const from = game._sq(square);
  const raw = game.fastMoves();
  stonefishUiSelectedRawMoves = [];
  legalTargets = [];
  for (let i = 0; i < raw.length; i += 1) {
    if (raw[i].from !== from) continue;
    stonefishUiSelectedRawMoves.push(raw[i]);
    legalTargets.push(game._alg(raw[i].to));
  }
  renderBoard();
};

updateStatus = function() {
  if (watchMode) return updateWatchStatus();

  const inCheck = game.in_check();
  if (inCheck && !game.fastHasLegalMove()) {
    stonefishUiGameEnded = true;
    statusElement.textContent = `Checkmate. ${game.turn() === 'w' ? models[selectedModel].name : 'You'} won.`;
    return true;
  }

  if (
    game.halfmove >= 100 ||
    game._insufficientMaterial() ||
    (game.positionCounts.get(game.fastPositionKey()) || 0) >= 3 ||
    (!inCheck && !game.fastHasLegalMove())
  ) {
    stonefishUiGameEnded = true;
    statusElement.textContent = 'Draw.';
    return true;
  }

  stonefishUiGameEnded = false;
  statusElement.textContent = game.turn() === 'w'
    ? `Your move. You are White.${inCheck ? ' Check!' : ''}`
    : `${models[selectedModel].name} to move.${inCheck ? ' Check!' : ''}`;
  return false;
};

handleSquareClick = function(square) {
  if (watchMode || testing || botThinking || stonefishUiGameEnded || game.turn() !== 'w') return;
  const piece = game.get(square);
  if (!selectedSquare) {
    if (piece && piece.color === 'w') selectSquare(square);
    return;
  }
  if (square === selectedSquare) {
    clearSelection();
    renderBoard();
    return;
  }
  if (piece && piece.color === 'w') {
    selectSquare(square);
    return;
  }

  const to = game._sq(square);
  const raw = stonefishUiSelectedRawMoves.find(move =>
    move.to === to && (!move.promotion || move.promotion === 5)
  );
  if (!raw) return;

  const move = stonefishUiCommitKnownRaw(game, raw);
  lastMoveSquares = [move.from, move.to];
  clearSelection();
  lastMoveElement.textContent = `You played ${move.san}.`;
  const ended = updateStatus();
  renderBoard();

  if (!ended) {
    botThinking = true;
    statusElement.textContent = `${models[selectedModel].name} is thinking…`;
    window.setTimeout(makeSelectedBotMove, 0);
  }
};

// A finished spectator game calls stopWatching() and then becomes an ordinary
// board again. Preserve the old terminal-click guard without paying game_over()
// on every normal square click.
const stonefishUiBaseStopWatching = stopWatching;
stopWatching = function() {
  stonefishUiBaseStopWatching();
  stonefishUiGameEnded = game.game_over();
};

// --- Stonefish_v5_ui.js ---
// UI registration kept separate so v5 can land without rewriting the existing lab shell.
const v5Logic = [
  'Score every legal move on one unified points scale instead of eliminating moves through a tie-break chain',
  'Evaluate three-ply tactical safety for every root move, not just a pre-filtered candidate set',
  'Blend material, development, mobility, centre control, king safety, pawn structure, rook activity, board control, and piece safety at the same time',
  'Suppress opponent checking chances and mobility from move one as weighted inverse-pressure signals',
  'Use the v4.5 opening repertoire and named mating patterns as weighted knowledge, never as unconditional overrides',
  'Prefer immediate mate over repeated mating threats and strongly reject repetition when a fresh winning route exists'
];

models.v5 = {
  name: 'Stonefish_v5',
  trait: 'Unified points engine',
  subtitle: 'A new architecture: every legal move competes on one combined tactical, positional, knowledge, inverse-pressure, and conversion score.',
  logic: v5Logic,
  getMove: resolveModelMove('getStonefishV5Move')
};

// --- Stonefish_v5_pro_ui.js ---
// UI registration for Stonefish_v5 Pro.
const v5ProLogic = [
  'Blend opening, attack, defence, conversion, endgame, and pawn-race priorities instead of using one fixed set of weights',
  'Score pins, skewers, loose pieces, overloaded defenders, king-zone pressure, and piece coordination',
  'Reward initiative and multi-purpose threats while actively suppressing the opponent’s checks, promotions, captures, and mobility',
  'Convert advantages by simplifying safely, reducing counterplay, and giving advanced passed pawns much more urgency',
  'Adjust confidence and heritage influence to the position instead of trusting old move patterns equally everywhere',
  'Search five plies selectively — exactly two plies deeper than Stonefish_v5 — with alpha-beta pruning and move ordering'
];

models.v5pro = {
  name: 'Stonefish_v5 Pro',
  trait: 'Adaptive five-ply points engine',
  subtitle: 'Stonefish_v5’s unified scoring upgraded with adaptive context, threat geometry, conversion intelligence, and a selective five-ply search.',
  logic: v5ProLogic,
  getMove: resolveModelMove('getStonefishV5ProMove')
};

// --- Stonefish_v5_5_ui.js ---
// Public registration for the final Stonefish v5.5 release.

models.v55 = {
  name: 'Stonefish_v5.5',
  trait: 'Native PVS + ARMX adaptive engine',
  subtitle: 'The final Stonefish 5.5 model: native PVS search, capture quiescence, Refutation Guard, and per-game ARMX opponent adaptation.',
  logic: [
    'Evaluate material, piece placement, pawn structure and king safety',
    'Consider every legal root move with native PVS',
    'Resolve captures before evaluating a position and keep exact finalist scores',
    'Use Refutation Guard to verify dangerous legal replies outside the normal reply beam',
    'Learn opponent reply preferences during the current game with bounded ARMX adjustments'
  ],
  getMove: resolveModelMove('getStonefishV55Move')
};

// --- Stonefish_v5_5_artemis_ui.js ---
// Public registration for Stonefish v5.5 Artemis release.

models.v55artemis = {
  name: 'Stonefish_v5.5 Artemis',
  trait: 'Full ARMX · adaptive finalist engine',
  subtitle: 'The newest Stonefish 5.5 model: native PVS search with Full ARMX opponent adaptation, causal treatment tracking, and tactical finalist steering.',
  logic: [
    'Evaluate material, piece placement, pawn structure and king safety',
    'Consider every legal root move with native PVS and quiescence',
    'Run Full ARMX with per-game causal treatment/control evidence',
    'Adapt to opponent tactical reply preferences and pressure patterns',
    'Never override mate-scale truth or large native score gaps',
    'Reset all opponent notes every game'
  ],
  getMove: resolveModelMove('getStonefishV55ArtemisMove')
};

models.v6 = {
  name: 'Stonefish_v6',
  trait: 'Deep search · ARMX 1.1 adaptive engine',
  subtitle: 'The newest Stonefish 6 model: 8–11 ply typed-array search with ARMX 1.1 opponent adaptation, anti-blockage opening development, pin awareness, trade discipline, preserved pawn structure, and bare-king checkmate mastery.',
  logic: [
    'Plan search depth, time budget, and dynamic contempt per move using ARMX 1.1 opponent adaptation',
    'Search 8–11+ plies with typed-array PVS, ProbCut, Improving-gated pruning, and passed-pawn extensions',
    'Develop minor pieces and push central pawns without blocking home bishops (no opening book)',
    'Preserve Stonefish pawn structure while detecting absolute and relative pins',
    'Avoid equal piece trades when down in material and verify close finalists with bounded deep re-search',
    'Convert won endgames (K+Q, K+R, K+B+N) with box restriction, opposition, and stalemate avoidance'
  ],
  getMove: resolveModelMove('getStonefishV6Move')
};

models.v61 = {
  name: 'Stonefish_v6.1',
  trait: 'Optimized deep search · ARMX 1.1',
  subtitle: 'The premier Stonefish 6.1 model: high-performance WebAssembly typed-array PVS search with exact static-evaluation reuse, constant-time root-history lookup, and ARMX 1.1 adaptation.',
  logic: [
    'Retain v6 evaluation, PVS, aspiration windows, null-move pruning, ProbCut, LMR, and ARMX 1.1',
    'Reuse exact evaluations for repeated positions using collision-checked Zobrist keys',
    'Use indexed root-game history to avoid scanning every historic position at each search node',
    'Expose cache telemetry for maximum execution speed and search efficiency',
    'Reference comparison model for measuring the v6.2 release'
  ],
  getMove: resolveModelMove('getStonefishV61Move')
};

models.v62 = {
  name: 'Stonefish_v6.2',
  trait: 'Premier WebAssembly search · ARMX 1.5',
  subtitle: 'The premier Stonefish 6.2 model: high-performance WebAssembly typed-array PVS search with exact static-evaluation reuse, constant-time root-history lookup, and ARMX 1.5 opponent adaptation and deception.',
  logic: [
    'Advanced WebAssembly typed-array PVS search with ARMX 1.5 search planning and deception',
    'Reuse exact evaluations for repeated positions using collision-checked Zobrist keys',
    'Use indexed root-game history to avoid scanning every historic position at each search node',
    'Expose cache telemetry for maximum execution speed and search efficiency',
    'Deep positional search with WebAssembly execution'
  ],
  getMove: resolveModelMove('getStonefishV62Move')
};

selectedModel = 'v67';
modelSelect.value = 'v67';
updateModelUI();
updateWatchButtonLabel();
resetGame();

// --- Stonefish_parallel_tests.js ---
// Parallel browser test runner.
// Independent games do not share state, so distribute them across a small
// worker pool. This changes test throughput only; model search is untouched.
//
// The dev lab also records engine-only performance for every model:
// - average think time per move,
// - average moves made per game,
// - average engine time per game = avg think time/move * avg moves/game.
// Opponent think time is excluded from each model's engine-time figure.

const stonefishBaseCreateStats = createStats;
const stonefishBaseApplyResult = applyResult;

function stonefishTimedCreateStats(selectedKeys) {
  const stats = stonefishBaseCreateStats(selectedKeys);
  for (const key of selectedKeys) {
    stats.overall[key].moves = 0;
    stats.overall[key].thinkMs = 0;
    stats.overall[key].compiledMoves = 0;
    stats.overall[key].fallbackMoves = 0;
    stats.overall[key].nativeKernelYes = 0;
    stats.overall[key].nativeKernelNo = 0;
  }
  for (const matchup of Object.values(stats.matchups)) {
    matchup.performance = {
      [matchup.a]: { moves: 0, thinkMs: 0 },
      [matchup.b]: { moves: 0, thinkMs: 0 }
    };
  }
  return stats;
}

function stonefishTimedApplyResult(stats, job, result) {
  const outcome = typeof result === 'string' ? result : result.outcome;
  stonefishBaseApplyResult(stats, job, outcome);
  if (!result || typeof result === 'string' || !result.metrics) return;

  const matchup = stats.matchups[pairKey(job.a, job.b)];
  for (const key of [job.a, job.b]) {
    const metric = result.metrics[key];
    if (!metric) continue;
    const moves = Number(metric.moves) || 0;
    const thinkMs = Number(metric.thinkMs) || 0;
    stats.overall[key].moves += moves;
    stats.overall[key].thinkMs += thinkMs;
    stats.overall[key].compiledMoves += Number(metric.compiledMoves) || 0;
    stats.overall[key].fallbackMoves += Number(metric.fallbackMoves) || 0;
    if (metric.nativeKernelAvailable === true) stats.overall[key].nativeKernelYes += 1;
    if (metric.nativeKernelAvailable === false) stats.overall[key].nativeKernelNo += 1;
    if (matchup.performance && matchup.performance[key]) {
      matchup.performance[key].moves += moves;
      matchup.performance[key].thinkMs += thinkMs;
    }
  }
}

function stonefishFormatDuration(ms) {
  if (!Number.isFinite(ms) || ms <= 0) return '0.00 ms';
  if (ms >= 1000) return `${(ms / 1000).toFixed(2)} s`;
  return `${ms.toFixed(2)} ms`;
}

function stonefishPerformanceSummary(perf, games, live = null) {
  const moves = perf && Number.isFinite(perf.moves) ? perf.moves : 0;
  const thinkMs = perf && Number.isFinite(perf.thinkMs) ? perf.thinkMs : 0;
  const liveMoves = moves + (live?.moves || 0);
  const liveThinkMs = thinkMs + (live?.thinkMs || 0);
  const avgTimePerMove = liveMoves ? liveThinkMs / liveMoves : 0;
  const avgMovesPerGame = games ? moves / games : 0;
  const avgEngineTimePerGame = games ? thinkMs / games : 0;
  return {
    avgTimePerMove,
    avgMovesPerGame,
    avgEngineTimePerGame,
    text: `${stonefishFormatDuration(avgTimePerMove)}/move · ${avgMovesPerGame.toFixed(1)} moves/game · ${stonefishFormatDuration(avgEngineTimePerGame)} engine time/game`
  };
}

function stonefishTimedRenderRoundRobin(stats, selectedKeys, completed, total, done = false) {
  const liveFor = (key, matchupKey = null) => {
    const result = { moves: 0, thinkMs: 0 };
    for (const { job, metrics } of (stats.liveGames || new Map()).values()) {
      if (matchupKey !== null && pairKey(job.a, job.b) !== matchupKey) continue;
      const m = metrics[key];
      if (m) { result.moves += Number(m.moves) || 0; result.thinkMs += Number(m.thinkMs) || 0; }
    }
    return result;
  };
  const overallRows = selectedKeys.map(key => {
    const s = stats.overall[key];
    const performance = stonefishPerformanceSummary(s, s.games, liveFor(key));
    const backend = (key === 'v55' || key === 'v55artemis')
      ? `<span>ARMX backend: ${s.nativeKernelNo ? 'JS fallback detected' : 'compiled WASM available'} · compiled-search moves ${s.compiledMoves} · fallback/base moves ${s.fallbackMoves}</span>`
      : '';
    return `<div class="result-row"><strong>${modelDisplayName(key)}</strong><span>${s.wins}W · ${s.losses}L · ${s.draws}D · ${s.games} played</span><span>Score ${percent(s.wins + s.draws / 2, s.games)} · W ${percent(s.wins, s.games)} · L ${percent(s.losses, s.games)} · D ${percent(s.draws, s.games)}</span><span>${performance.text}</span>${backend}</div>`;
  }).join('');

  const matchupRows = Object.values(stats.matchups).map(m => {
    const aLosses = m.games - m.aWins - m.draws;
    const bLosses = m.games - m.bWins - m.draws;
    const aPerformance = stonefishPerformanceSummary(m.performance ? m.performance[m.a] : null, m.games, liveFor(m.a, pairKey(m.a, m.b)));
    const bPerformance = stonefishPerformanceSummary(m.performance ? m.performance[m.b] : null, m.games, liveFor(m.b, pairKey(m.a, m.b)));
    return `<div class="matchup-row"><strong>${modelDisplayName(m.a)} vs ${modelDisplayName(m.b)}</strong><span>${m.games}/${m.targetGames} games</span><span>${modelDisplayName(m.a)}: ${m.aWins}W · ${aLosses}L · ${m.draws}D — W ${percent(m.aWins, m.games)} · D ${percent(m.draws, m.games)}</span><span>${aPerformance.text}</span><span>${modelDisplayName(m.b)}: ${m.bWins}W · ${bLosses}L · ${m.draws}D — W ${percent(m.bWins, m.games)} · D ${percent(m.draws, m.games)}</span><span>${bPerformance.text}</span></div>`;
  }).join('');

  const workers = stats.workerCount || 1;
  testResults.innerHTML = `<div class="test-progress-heading">${done ? 'Final' : 'Running'} — ${completed} / ${total} total games</div><div class="developer-note">Games use mirrored varied openings: each opening is replayed with colors swapped before moving to the next seed. Timing excludes opponent think time, but it is wall-clock timing under ${workers} concurrent worker${workers === 1 ? '' : 's'}; multi-worker CPU contention can change timing ratios. Time/move includes active games and refreshes at most every 5 seconds. Moves/game and engine time/game use completed games only.</div><div class="results-section-title">Overall</div>${overallRows}<div class="results-section-title">Matchups</div>${matchupRows}`;
}

createStats = stonefishTimedCreateStats;
applyResult = stonefishTimedApplyResult;
renderRoundRobin = stonefishTimedRenderRoundRobin;

const stonefishSequentialRoundRobinTest = runRoundRobinTest;
let stonefishParallelWorkerPool = [];

function stonefishParallelWorkerCount(totalJobs) {
  const hardware = Number(navigator.hardwareConcurrency) || 4;
  const usable = hardware > 2 ? hardware - 1 : 1;
  return Math.max(1, Math.min(totalJobs, Math.min(8, usable)));
}

function stonefishCloseParallelWorkers() {
  for (const worker of stonefishParallelWorkerPool) worker.terminate();
  stonefishParallelWorkerPool = [];
}

function stonefishAssignMirroredOpenings(schedule) {
  const counts = new Map();
  for (const job of schedule) {
    const key = pairKey(job.a, job.b);
    const gameIndex = counts.get(key) || 0;
    job.openingIndex = Math.floor(gameIndex / 2);
    counts.set(key, gameIndex + 1);
  }
  return schedule;
}

async function stonefishParallelRoundRobinTest() {
  if (testing) return;
  const selectedKeys = getSelectedTestModels();
  if (selectedKeys.length < 2) {
    testResults.textContent = 'Select at least two models.';
    return;
  }

  stopWatching();
  const requested = Number.parseInt(testCountInput.value, 10);
  const totalGames = Number.isFinite(requested) ? Math.max(1, Math.min(10000, requested)) : 100;
  testCountInput.value = totalGames;

  const stats = createStats(selectedKeys);
  const schedule = stonefishAssignMirroredOpenings(buildSchedule(selectedKeys, totalGames, stats));
  const requestedWorkers = Number(testWorkers?.value || 1);
  const workerCount = Math.min(schedule.length, stonefishParallelWorkerCount(schedule.length), Math.max(1, Math.min(8, requestedWorkers)));
  stats.workerCount = workerCount;
  let nextJobIndex = 0;
  let completed = 0;
  stats.liveGames = new Map();
  let liveDirty = false;
  let liveTimer = null;

  testing = true;
  setTestControlsDisabled(true);
  renderRoundRobin(stats, selectedKeys, 0, schedule.length);
  stonefishCloseParallelWorkers();
  const assetVersion = Date.now();
  stonefishParallelWorkerPool = Array.from({ length: workerCount }, () => new Worker(`test-worker.js?v=${assetVersion}`));

  try {
    liveTimer = setInterval(() => {
      if (!liveDirty) return;
      liveDirty = false;
      renderRoundRobin(stats, selectedKeys, completed, schedule.length);
    }, 5000);
    async function runQueue(worker) {
      while (true) {
        const scheduleIndex = nextJobIndex;
        nextJobIndex += 1;
        if (scheduleIndex >= schedule.length) return;

        const job = schedule[scheduleIndex];
        const result = await runWorkerGame(worker, {
          jobId: scheduleIndex + 1,
          whiteModelKey: job.whiteModelKey,
          blackModelKey: job.blackModelKey,
          openingIndex: job.openingIndex
        }, metrics => {
          stats.liveGames.set(scheduleIndex, { job, metrics });
          liveDirty = true;
        });

        stats.liveGames.delete(scheduleIndex);
        applyResult(stats, job, result);
        completed += 1;
        liveDirty = true;
      }
    }

    await Promise.all(stonefishParallelWorkerPool.map(worker => runQueue(worker)));
    renderRoundRobin(stats, selectedKeys, schedule.length, schedule.length, true);
  } catch (error) {
    testResults.textContent = `Test stopped: ${error.message}`;
  } finally {
    if (liveTimer !== null) clearInterval(liveTimer);
    stonefishCloseParallelWorkers();
    if (testWorker) testWorker.terminate();
    testWorker = null;
    testing = false;
    setTestControlsDisabled(false);
  }
}

runTestButton?.removeEventListener('click', stonefishSequentialRoundRobinTest);
runRoundRobinTest = stonefishParallelRoundRobinTest;
runTestButton?.addEventListener('click', runRoundRobinTest);


// --- StoneFish core play UX ---
// Standard chess-site interaction layer: choose a side, flip/drag the board,
// choose promotions, inspect material and move history, resign, and load/copy FEN.
// Engine evaluation and search functions are left untouched.

const sfSideButtons = [...document.querySelectorAll('.side-button')];
const sfFlipBoardButton = document.getElementById('flip-board');
const sfWhiteCaptured = document.getElementById('white-captured');
const sfBlackCaptured = document.getElementById('black-captured');
const sfWhiteAdvantage = document.getElementById('white-advantage');
const sfBlackAdvantage = document.getElementById('black-advantage');
const sfMoveHistory = document.getElementById('move-history');
const sfMoveCount = document.getElementById('move-count');
const sfFenInput = document.getElementById('fen-input');
const sfFenMessage = document.getElementById('fen-message');
const sfCopyFenButton = document.getElementById('copy-fen');
const sfLoadFenButton = document.getElementById('load-fen');
const sfResignButton = document.getElementById('resign-game');
const sfPromotionDialog = document.getElementById('promotion-dialog');
const sfPromotionButtons = [...document.querySelectorAll('[data-promotion]')];
const sfCancelPromotion = document.getElementById('cancel-promotion');

let sfPlayerColor = 'w';
let sfBoardOrientation = 'w';
let sfMoveLog = [];
let sfResigned = false;
let sfPendingPromotion = null;
let sfDragFrom = null;
let sfBotTimer = null;

const sfStartingCounts = { p: 8, n: 2, b: 2, r: 2, q: 1 };
const sfPieceValue = { p: 1, n: 3, b: 3, r: 5, q: 9 };
const sfPromotionType = { q: 5, r: 4, b: 3, n: 2 };

function sfHumanName() {
  return sfPlayerColor === 'w' ? 'White' : 'Black';
}

function sfCanHumanMove() {
  return !watchMode && !testing && !botThinking && !sfResigned && !stonefishUiGameEnded && game.turn() === sfPlayerColor;
}

const sfPieceVectorBody = {
  p: c => `<path d="M22.5 9c-2.21 0-4 1.79-4 4 0 .89.29 1.71.78 2.38C17.33 16.5 16 18.59 16 21c0 2.03.94 3.84 2.41 5.03-3 1.06-7.41 5.55-7.41 13.47h23c0-7.92-4.41-12.41-7.41-13.47 1.47-1.19 2.41-3 2.41-5.03 0-2.41-1.33-4.5-3.28-5.62.49-.67.78-1.49.78-2.38 0-2.21-1.79-4-4-4z" fill="${c.fill}" stroke="${c.stroke}" stroke-width="1.6" stroke-linecap="round"/>`,
  r: c => `<g fill="${c.fill}" stroke="${c.stroke}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M9 39h27v-3H9v3zM12 36v-4h21v4H12zM11 14V9h4v2h5V9h5v2h5V9h4v5"/><path d="M34 14l-3 3H14l-3-3"/><path d="M31 17v12.5H14V17"/><path d="M31 29.5l1.5 2.5h-20l1.5-2.5"/><path d="M11 14h23" fill="none"/><path d="M14 17h17M14 29.5h17M12 32h21" fill="none" stroke="${c.detail}" stroke-width="1.2"/></g>`,
  n: c => `<g fill="${c.fill}" stroke="${c.stroke}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M22 10c10.5 1 16.5 8 16 29H15c0-9 10-6.5 8-21"/><path d="M24 18c.38 2.91-5.55 7.37-8 9-3 2-2.82 4.34-5 4-1.042-.94 1.41-3.04 0-3-1 0 .19 1.23-1 2-1 0-4.003 1-4-4 0-2 6-12 6-12s1.89-1.9 2-3.5c-.73-.994-.5-2-.5-3 1-1 3 2.5 3 2.5h2s.78-1.992 2.5-3c1 0 1 3 1 3"/><circle cx="15" cy="15.5" r="1.2" fill="${c.detail}" stroke="none"/><path d="M9.5 25.5a.5.5 0 1 1-1 0 .5.5 0 1 1 1 0z" fill="${c.detail}" stroke="none"/></g>`,
  b: c => `<g fill="${c.fill}" stroke="${c.stroke}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M9 36c3.39-.97 10.11.43 13.5-2 3.39 2.43 10.11 1.03 13.5 2 0 0 1.65.54 3 2-.68.97-1.65.99-3 .5-3.39-.97-10.11.46-13.5-1-3.39 1.46-10.11.03-13.5 1-1.354.49-2.323.47-3-.5 1.354-1.94 3-2 3-2z"/><path d="M15 32c2.5 2.5 12.5 2.5 15 0 .5-1.5 0-2 0-2 0-2.5-2.5-4-2.5-4 5.5-1.5 6-11.5-5-15.5-11 4-10.5 14-5 15.5 0 0-2.5 1.5-2.5 4 0 0-.5.5 0 2z"/><circle cx="22.5" cy="8" r="2.5"/><path d="M17.5 26h10M15 30h15M22.5 15.5v5M20 18h5" fill="none" stroke="${c.detail}" stroke-width="1.4"/></g>`,
  q: c => `<g fill="${c.fill}" stroke="${c.stroke}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="6" cy="12" r="2.5"/><circle cx="14" cy="9" r="2.5"/><circle cx="22.5" cy="8" r="2.5"/><circle cx="31" cy="9" r="2.5"/><circle cx="39" cy="12" r="2.5"/><path d="M9 26c8.5-1.5 21-1.5 27 0l2.5-12.5L31 25l-.3-14.1-5.2 13.6-3-14.5-3 14.5-5.2-13.6L14 25 6.5 13.5 9 26z"/><path d="M9 26c0 2 1.5 2 2.5 4 1 1.5 1 1 .5 3.5-1.5 1-1.5 2.5-1.5 2.5-1.5 1.5.5 2.5.5 2.5 6.5 1 16.5 1 23 0 0 0 1.5-1 0-2.5 0 0 .5-1.5-1-2.5-.5-2.5-.5-2 .5-3.5 1-2 2.5-2 2.5-4-8.5-1.5-18.5-1.5-27 0z"/><path d="M11.5 30c3.5-1 18.5-1 22 0M12 33.5c6-1 15-1 21 0" fill="none" stroke="${c.detail}" stroke-width="1.3"/></g>`,
  k: c => `<g fill="${c.fill}" stroke="${c.stroke}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M22.5 11.63V6M20 8h5" fill="none" stroke="${c.stroke}" stroke-width="1.8"/><path d="M22.5 25s4.5-7.5 3-10.5c0 0-1-2.5-3-2.5s-3 2.5-3 2.5c-1.5 3 3 10.5 3 10.5"/><path d="M11.5 37c5.5 3.5 15.5 3.5 21 0v-7s9-4.5 6-10.5c-4-6.5-13.5-3.5-16 4V27v-3.5c-3.5-7.5-13-10.5-16-4-3 6 5 10 5 10V37z"/><path d="M11.5 30c5.5-3 15.5-3 21 0M11.5 33.5c5.5-3 15.5-3 21 0M11.5 37c5.5-3 15.5-3 21 0" fill="none" stroke="${c.detail}" stroke-width="1.3"/></g>`
};

function sfPieceSvg(color, type) {
  const palette = color === 'w'
    ? { fill: '#FAF6EE', stroke: '#231E19', detail: '#4D443B' }
    : { fill: '#23201E', stroke: '#100E0C', detail: '#C9C1B4' };
  const renderer = sfPieceVectorBody[type];
  if (!renderer) return '';
  return `<svg viewBox="0 0 45 45" aria-hidden="true">${renderer(palette)}</svg>`;
}

let sfSoundEnabled = true;
try {
  sfSoundEnabled = window.localStorage.getItem('stonefish-sound') !== 'off';
} catch (_err) {
  sfSoundEnabled = true;
}
let sfAudioCtx = null;

function sfPlayTone(freq, duration, type = 'triangle', gainPeak = 0.08, delay = 0) {
  if (!sfSoundEnabled) return;
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    if (!sfAudioCtx) sfAudioCtx = new AudioCtx();
    if (sfAudioCtx.state === 'suspended') sfAudioCtx.resume().catch(() => {});
    const now = sfAudioCtx.currentTime + delay;
    const osc = sfAudioCtx.createOscillator();
    const gain = sfAudioCtx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(60, freq * 0.62), now + duration);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(gainPeak, now + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(gain);
    gain.connect(sfAudioCtx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.01);
  } catch (_err) {
    // Ignore audio context restriction errors
  }
}

function sfPlayMoveSound(playedMove) {
  if (!sfSoundEnabled || !playedMove) return;
  if (typeof game.in_checkmate === 'function' && game.in_checkmate()) {
    sfPlayTone(392, 0.14, 'triangle', 0.07, 0);
    sfPlayTone(523.25, 0.22, 'triangle', 0.08, 0.09);
    return;
  }
  if (typeof game.in_check === 'function' && game.in_check()) {
    sfPlayTone(540, 0.09, 'sine', 0.07, 0);
    sfPlayTone(410, 0.11, 'triangle', 0.06, 0.06);
    return;
  }
  const san = playedMove.san || '';
  if (playedMove.captured || san.includes('x')) {
    sfPlayTone(220, 0.06, 'triangle', 0.09, 0);
    sfPlayTone(150, 0.08, 'sine', 0.07, 0.025);
  } else {
    sfPlayTone(195, 0.055, 'sine', 0.075, 0);
  }
}

function sfRenderCapturedSet(missing, capturedColor) {
  const order = ['q', 'r', 'b', 'n', 'p'];
  const icons = [];
  for (const type of order) {
    const count = missing[type] || 0;
    for (let i = 0; i < count; i += 1) {
      icons.push(`<span class="captured-piece-icon">${sfPieceSvg(capturedColor, type)}</span>`);
    }
  }
  return icons.length ? icons.join('') : '—';
}

function sfMaterialSnapshot() {
  const counts = {
    w: { p: 0, n: 0, b: 0, r: 0, q: 0 },
    b: { p: 0, n: 0, b: 0, r: 0, q: 0 }
  };
  for (let sq = 0; sq < 64; sq += 1) {
    const value = game.boardState[sq];
    if (!value) continue;
    const type = game._typeChar(Math.abs(value));
    if (!Object.prototype.hasOwnProperty.call(sfStartingCounts, type)) continue;
    counts[value > 0 ? 'w' : 'b'][type] += 1;
  }

  const missingFor = color => {
    const missing = {};
    for (const type of Object.keys(sfStartingCounts)) {
      missing[type] = Math.max(0, sfStartingCounts[type] - counts[color][type]);
    }
    const promotionExtras = ['n','b','r','q'].reduce(
      (sum, type) => sum + Math.max(0, counts[color][type] - sfStartingCounts[type]),
      0
    );
    missing.p = Math.max(0, missing.p - promotionExtras);
    return missing;
  };

  const whiteCaptured = missingFor('b');
  const blackCaptured = missingFor('w');
  const materialTotal = color => Object.keys(sfPieceValue).reduce(
    (sum, type) => sum + counts[color][type] * sfPieceValue[type],
    0
  );
  return {
    whiteCaptured,
    blackCaptured,
    whitePoints: materialTotal('w'),
    blackPoints: materialTotal('b')
  };
}

function sfRenderMaterial() {
  const material = sfMaterialSnapshot();
  sfWhiteCaptured.innerHTML = sfRenderCapturedSet(material.whiteCaptured, 'b');
  sfBlackCaptured.innerHTML = sfRenderCapturedSet(material.blackCaptured, 'w');
  const difference = material.whitePoints - material.blackPoints;
  sfWhiteAdvantage.textContent = difference > 0 ? `+${difference}` : '';
  sfBlackAdvantage.textContent = difference < 0 ? `+${Math.abs(difference)}` : '';
}

function sfRenderMoveHistory() {
  sfMoveCount.textContent = `${sfMoveLog.length} move${sfMoveLog.length === 1 ? '' : 's'}`;
  if (!sfMoveLog.length) {
    sfMoveHistory.innerHTML = '<p class="history-empty">Moves will appear here.</p>';
    return;
  }

  const rows = new Map();
  for (const entry of sfMoveLog) {
    if (!rows.has(entry.number)) rows.set(entry.number, { white: '', black: '' });
    rows.get(entry.number)[entry.color === 'w' ? 'white' : 'black'] = entry.san;
  }

  sfMoveHistory.innerHTML = [...rows.entries()].map(([number, row]) =>
    `<div class="move-row"><span class="move-number">${number}.</span><span class="move-san">${row.white || '…'}</span><span class="move-san">${row.black || ''}</span></div>`
  ).join('');
  sfMoveHistory.scrollTop = sfMoveHistory.scrollHeight;
}

const evalBar = document.getElementById('eval-bar');
const evalBarFill = document.getElementById('eval-bar-fill');
const evalBarTopLabel = document.getElementById('eval-bar-top-label');
const evalBarBottomLabel = document.getElementById('eval-bar-bottom-label');
const evalBarLabel = document.getElementById('eval-bar-label');
const evalReadout = document.getElementById('eval-readout');

let sfEvalWorker = null;
let sfEvalWorkerFailed = false;
let sfEvalRequestId = 0;
let sfPendingEval = null;
let sfEvalResult = null;

function sfEvalPositionKey() {
  const history = (game.historyStack || []).map(state => {
    const move = state && state.move;
    return [
      state && state.side,
      move && move.from,
      move && move.to,
      move && move.promotion,
      move && move.flags
    ].join(':');
  }).join(',');
  const repetitions = [...(game.positionCounts || new Map()).entries()]
    .map(([key, count]) => `${count}:${key}`).join(',');
  return `${game.fen()}|${game.armxObservationStartPly || 0}|${history}|${repetitions}`;
}

function sfFinishEval(result) {
  if (!sfPendingEval) return;
  window.clearTimeout(sfPendingEval.timeout);
  sfPendingEval.resolve(result);
  sfPendingEval = null;
}

function sfDisableEvalWorker() {
  sfEvalWorkerFailed = true;
  if (sfEvalWorker) sfEvalWorker.terminate();
  sfEvalWorker = null;
  sfFinishEval(null);
}

function sfEnsureEvalWorker() {
  if (sfEvalWorker || sfEvalWorkerFailed || typeof Worker !== 'function') return sfEvalWorker;
  try {
    sfEvalWorker = new Worker(`eval-worker.js?v=${Date.now()}`);
    sfEvalWorker.addEventListener('message', event => {
      const result = event.data || {};
      if (!sfPendingEval || result.requestId !== sfPendingEval.requestId || result.key !== sfPendingEval.key) return;
      if (result.error || !Number.isFinite(result.whiteScore) || (result.rootSide !== 1 && result.rootSide !== -1)) {
        sfDisableEvalWorker();
      } else {
        sfEvalResult = result;
        sfFinishEval(result);
      }
      updateEvalBar();
    });
    sfEvalWorker.addEventListener('error', () => {
      sfDisableEvalWorker();
      updateEvalBar();
    });
  } catch (_error) {
    sfDisableEvalWorker();
  }
  return sfEvalWorker;
}

async function sfGetV64Move(targetGame, opts) {
  if (opts && Object.keys(opts).length) return getStonefishV64Move(targetGame, opts);
  if (targetGame !== game) return typeof getStonefishV64Move === 'function' ? getStonefishV64Move(targetGame, opts) : null;
  const key = sfEvalPositionKey();
  const result = await sfRequestFullEval(key, targetGame.fen());
  if (targetGame !== game || sfEvalPositionKey() !== key) return null;
  if (!result) return typeof getStonefishV64Move === 'function' ? getStonefishV64Move(targetGame, opts) : null;
  const uci = result.bestMove;
  return uci ? { from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] } : null;
}

function sfRequestFullEval(key, fen) {
  if (sfEvalResult?.key === key) return sfEvalResult;
  if (sfPendingEval?.key === key) return sfPendingEval.promise;
  const worker = sfEnsureEvalWorker();
  if (!worker) return null;

  sfFinishEval(null);
  const requestId = ++sfEvalRequestId;
  let resolve;
  const promise = new Promise(callback => { resolve = callback; });
  const timeout = window.setTimeout(() => {
    sfDisableEvalWorker();
    updateEvalBar();
  }, 12000);
  sfPendingEval = { requestId, key, resolve, promise, timeout };
  const historyStack = (game.historyStack || []).map(state => {
    const move = state && state.move;
    return {
      side: state && state.side,
      kingW: state && state.kingW,
      kingB: state && state.kingB,
      move: move ? {
        from: move.from,
        to: move.to,
        piece: move.piece,
        captured: move.captured,
        promotion: move.promotion,
        flags: move.flags
      } : null
    };
  });

  try {
    worker.postMessage({
      requestId,
      key,
      fen,
      initialFen: game.initialFen,
      positionCounts: [...(game.positionCounts || new Map()).entries()],
      historyStack,
      armxObservationStartPly: game.armxObservationStartPly || 0
    });
  } catch (_error) {
    sfDisableEvalWorker();
  }
  return promise;
}

// Remove the static evaluator's explicit side-to-move tempo bonus
// for display only. Search and move selection still use the raw score.
function sfWhiteStaticEval(position) {
  const rawEvaluator = typeof stonefishV62EvaluateRaw === 'function' ? stonefishV62EvaluateRaw
    : typeof stonefishV61EvaluateRaw === 'function' ? stonefishV61EvaluateRaw : null;
  if (!rawEvaluator) {
    const mat = sfMaterialSnapshot();
    return (mat.whitePoints - mat.blackPoints) * 100;
  }
  let wp = 0, bp = 0, wPhase = 0, bPhase = 0;
  for (const piece of position.boardState) {
    const type = Math.abs(piece);
    if (type === 1) { if (piece > 0) wp++; else bp++; }
    const phase = type === 2 || type === 3 ? 1 : type === 4 ? 2 : type === 5 ? 4 : 0;
    if (piece > 0) wPhase += phase; else bPhase += phase;
  }
  const mopup = (bPhase === 0 && bp === 0 && (wPhase >= 2 || wp > 0)) ||
    (wPhase === 0 && wp === 0 && (bPhase >= 2 || bp > 0));
  const phase = Math.min(24, wPhase + bPhase);
  const tempo = mopup ? 12 : Math.floor((16 * phase + 10 * (24 - phase)) / 24);
  const rootSide = position.side;
  const score = rawEvaluator(position);
  return (score - tempo) * rootSide;
}

// A completed search of the preceding position is a more consistent
// temporary display than alternating between static and deep scores.
// Never carry it over to a reset, unrelated FEN or a backwards move.
function sfIsEarlierEvalInGame(result, key) {
  if (!result || result.source !== 'search') return false;
  const before = result.key.split('|'), after = key.split('|');
  if (before.length !== 4 || after.length !== 4 || before[1] !== after[1]) return false;
  const previousHistory = before[2], currentHistory = after[2];
  return previousHistory !== '' && currentHistory.startsWith(previousHistory + ',');
}

function updateEvalBar() {
  if (!evalBarFill) return;
  try {
    const fen = game.fen();
    const checkmate = typeof game.in_checkmate === 'function' && game.in_checkmate();
    const drawn = !checkmate && (
      (typeof game.in_draw === 'function' && game.in_draw()) ||
      game.halfmove >= 100 ||
      (typeof game._insufficientMaterial === 'function' && game._insufficientMaterial()) ||
      (game.positionCounts && (game.positionCounts.get(game.fastPositionKey()) || 0) >= 3)
    );

    let cp = 0;
    let evalSource = 'terminal';
    let searchDetails = null;

    if (checkmate) {
      // The side to move has been checkmated; express the result from White's perspective.
      cp = game.side === 1 ? -32000 : 32000;
    } else if (drawn) {
      cp = 0;
    } else {
      const key = sfEvalPositionKey();
      if (sfEvalResult && sfEvalResult.key === key) {
        evalSource = sfEvalResult.source || 'search';
        cp = evalSource === 'static' ? sfWhiteStaticEval(game) : sfEvalResult.whiteScore;
        searchDetails = sfEvalResult;
      } else {
        const pending = sfRequestFullEval(key, fen);
        if (pending && sfIsEarlierEvalInGame(sfEvalResult, key)) {
          cp = sfEvalResult.whiteScore;
          evalSource = 'pending';
          searchDetails = sfEvalResult;
        } else {
          cp = sfWhiteStaticEval(game);
          evalSource = 'static';
        }
      }
    }

    let displayLabel = '';
    if (Math.abs(cp) >= 29000) {
      const mateIn = Math.max(1, Math.round((32000 - Math.abs(cp)) / 2));
      displayLabel = cp > 0 ? `M${mateIn}` : `-M${mateIn}`;
    } else {
      const pawns = cp / 100;
      displayLabel = Math.abs(pawns) < 0.05 ? '0.0' : (pawns > 0 ? '+' : '') + pawns.toFixed(1);
    }

    if (evalBarLabel) evalBarLabel.textContent = displayLabel;
    if (evalReadout) evalReadout.textContent = `Eval ${displayLabel}`;

    const winProb = 1 / (1 + Math.pow(10, -cp / 400));
    const whitePercent = Math.max(4, Math.min(96, winProb * 100));
    const isFlipped = sfBoardOrientation === 'b';
    const sourceLabel = evalSource === 'search'
      ? `Stonefish v6.4 search · depth ${searchDetails.depth} plies · ${Number(searchDetails.nodes || 0).toLocaleString()} nodes`
      : evalSource === 'pending' ? 'Previous search score · evaluating current position' : evalSource === 'static' ? 'Static evaluation · White perspective, tempo bonus removed' : 'Game result';

    if (evalBar) {
      evalBar.classList.toggle('flipped', isFlipped);
      evalBar.setAttribute('aria-valuenow', String(Math.round(cp / 10) / 10));
      evalBar.setAttribute('aria-label', `${sourceLabel}. ${displayLabel} from White's perspective.`);
      evalBar.title = sourceLabel;
    }

    evalBarFill.style.height = `${whitePercent}%`;

    if (evalBarTopLabel && evalBarBottomLabel) {
      if (!isFlipped) {
        if (cp >= 0) {
          evalBarBottomLabel.textContent = displayLabel;
          evalBarTopLabel.textContent = '';
        } else {
          evalBarTopLabel.textContent = displayLabel;
          evalBarBottomLabel.textContent = '';
        }
      } else if (cp >= 0) {
        evalBarTopLabel.textContent = displayLabel;
        evalBarBottomLabel.textContent = '';
      } else {
        evalBarBottomLabel.textContent = displayLabel;
        evalBarTopLabel.textContent = '';
      }
    }
  } catch (_error) {
    evalBarFill.style.height = '50%';
    if (evalBarLabel) evalBarLabel.textContent = '0.0';
    if (evalReadout) evalReadout.textContent = 'Eval 0.0';
    if (evalBarTopLabel) evalBarTopLabel.textContent = '';
    if (evalBarBottomLabel) evalBarBottomLabel.textContent = '0.0';
  }
}
function sfRefreshPositionUi() {
  sfFenInput.value = game.fen();
  sfRenderMaterial();
  sfRenderMoveHistory();
  updateEvalBar();
  sfResignButton.disabled = sfResigned || stonefishUiGameEnded || watchMode || testing;
}

function sfRecordMove(playedMove, color, moveNumber) {
  if (!playedMove) return;
  sfMoveLog.push({
    color,
    number: moveNumber,
    san: playedMove.san || `${playedMove.from}${playedMove.to}`,
    from: playedMove.from || null,
    to: playedMove.to || null,
    promotion: playedMove.promotion || null,
    uci: playedMove.from && playedMove.to ? `${playedMove.from}${playedMove.to}${playedMove.promotion || ''}` : null
  });
}

function sfBoardFiles() {
  return sfBoardOrientation === 'w'
    ? ['a','b','c','d','e','f','g','h']
    : ['h','g','f','e','d','c','b','a'];
}

function sfBoardRanks() {
  return sfBoardOrientation === 'w'
    ? [8,7,6,5,4,3,2,1]
    : [1,2,3,4,5,6,7,8];
}

renderBoard = function() {
  boardElement.innerHTML = '';
  const files = sfBoardFiles();
  const ranks = sfBoardRanks();
  const bottomRank = sfBoardOrientation === 'w' ? 1 : 8;
  const leftFile = sfBoardOrientation === 'w' ? 'a' : 'h';
  const inCheck = typeof game.in_check === 'function' && game.in_check();
  const checkedColor = inCheck ? game.turn() : null;

  for (const rank of ranks) {
    for (const file of files) {
      const fileIndex = file.charCodeAt(0) - 97;
      const square = `${file}${rank}`;
      const piece = game.get(square);
      const squareButton = document.createElement('button');
      squareButton.type = 'button';
      squareButton.className = `square ${(rank + fileIndex) % 2 === 0 ? 'light' : 'dark'}`;
      squareButton.dataset.square = square;
      squareButton.setAttribute('role', 'gridcell');
      squareButton.setAttribute('aria-label', describeSquare(square, piece));

      if (selectedSquare === square) squareButton.classList.add('selected');
      if (legalTargets.includes(square)) squareButton.classList.add('legal-target');
      if (lastMoveSquares.includes(square)) squareButton.classList.add('last-move-square');
      if (checkedColor && piece && piece.type === 'k' && piece.color === checkedColor) {
        squareButton.classList.add('king-in-check');
      }

      if (rank === bottomRank) {
        const fileLabel = document.createElement('span');
        fileLabel.className = 'coord-file';
        fileLabel.textContent = file;
        squareButton.appendChild(fileLabel);
      }
      if (file === leftFile) {
        const rankLabel = document.createElement('span');
        rankLabel.className = 'coord-rank';
        rankLabel.textContent = String(rank);
        squareButton.appendChild(rankLabel);
      }

      if (piece) {
        const pieceSpan = document.createElement('span');
        pieceSpan.className = `piece ${piece.color === 'w' ? 'white-piece' : 'black-piece'}`;
        pieceSpan.innerHTML = sfPieceSvg(piece.color, piece.type);
        pieceSpan.draggable = piece.color === sfPlayerColor;
        pieceSpan.addEventListener('dragstart', event => {
          if (!sfCanHumanMove() || piece.color !== sfPlayerColor) {
            event.preventDefault();
            return;
          }
          sfDragFrom = square;
          squareButton.classList.add('drag-source');
          event.dataTransfer.effectAllowed = 'move';
          event.dataTransfer.setData('text/plain', square);
        });
        pieceSpan.addEventListener('dragend', () => {
          sfDragFrom = null;
          boardElement.querySelectorAll('.drag-source, .drag-target').forEach(node => node.classList.remove('drag-source', 'drag-target'));
        });
        squareButton.appendChild(pieceSpan);
      }

      squareButton.addEventListener('dragover', event => {
        if (!sfDragFrom || !sfCanHumanMove()) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = 'move';
        squareButton.classList.add('drag-target');
      });
      squareButton.addEventListener('dragleave', () => squareButton.classList.remove('drag-target'));
      squareButton.addEventListener('drop', event => {
        if (!sfDragFrom || !sfCanHumanMove()) return;
        event.preventDefault();
        const from = sfDragFrom;
        sfDragFrom = null;
        boardElement.querySelectorAll('.drag-source, .drag-target').forEach(node => node.classList.remove('drag-source', 'drag-target'));
        sfAttemptHumanMove(from, square);
      });
      squareButton.addEventListener('click', () => handleSquareClick(square));
      boardElement.appendChild(squareButton);
    }
  }
};

selectSquare = function(square) {
  if (!sfCanHumanMove()) return;
  const piece = game.get(square);
  if (!piece || piece.color !== sfPlayerColor) return;
  selectedSquare = square;
  const from = game._sq(square);
  const raw = game.fastMoves();
  stonefishUiSelectedRawMoves = raw.filter(move => move.from === from);
  legalTargets = [...new Set(stonefishUiSelectedRawMoves.map(move => game._alg(move.to)))];
  renderBoard();
};

function sfOpenPromotion(from, to, candidates) {
  sfPendingPromotion = { from, to, candidates };
  sfPromotionButtons.forEach(btn => {
    const iconEl = btn.querySelector('.promo-icon');
    if (iconEl) iconEl.innerHTML = sfPieceSvg(sfPlayerColor, btn.dataset.promotion);
  });
  if (typeof sfPromotionDialog.showModal === 'function') sfPromotionDialog.showModal();
  else {
    const queen = candidates.find(move => move.promotion === 5) || candidates[0];
    sfCommitHumanRaw(queen);
  }
}

function sfAttemptHumanMove(from, to, promotion = null) {
  if (!sfCanHumanMove()) return false;
  const fromSq = game._sq(from);
  const toSq = game._sq(to);
  const candidates = game.fastMoves().filter(move => move.from === fromSq && move.to === toSq);
  if (!candidates.length) return false;

  if (candidates.some(move => move.promotion)) {
    if (!promotion) {
      sfOpenPromotion(from, to, candidates);
      return true;
    }
    const desired = sfPromotionType[promotion];
    const chosen = candidates.find(move => move.promotion === desired);
    if (!chosen) return false;
    sfCommitHumanRaw(chosen);
    return true;
  }

  sfCommitHumanRaw(candidates[0]);
  return true;
}

function sfCommitHumanRaw(raw) {
  if (!raw || !sfCanHumanMove()) return;
  const coachPre = typeof sfCoach !== 'undefined' && sfCoach.onBeforeHumanMove ? sfCoach.onBeforeHumanMove() : null;
  const moveNumber = game.fullmove;
  const playedMove = stonefishUiCommitKnownRaw(game, raw);
  lastMoveSquares = [playedMove.from, playedMove.to];
  sfRecordMove(playedMove, sfPlayerColor, moveNumber);
  sfPlayMoveSound(playedMove);
  clearSelection();
  lastMoveElement.textContent = `You played ${playedMove.san}.`;
  const ended = updateStatus();
  renderBoard();
  sfRefreshPositionUi();
  if (typeof sfCoach !== 'undefined' && sfCoach.onAfterHumanMove) sfCoach.onAfterHumanMove(playedMove, coachPre, sfPlayerColor);
  if (ended && typeof sfCoach !== 'undefined' && sfCoach.onGameEnded) {
    sfCoach.onGameEnded(sfDescribeGameOutcome());
  }
  if (!ended) sfScheduleBotMove();
}

handleSquareClick = function(square) {
  if (!sfCanHumanMove()) return;
  const piece = game.get(square);

  if (!selectedSquare) {
    if (piece && piece.color === sfPlayerColor) selectSquare(square);
    return;
  }
  if (square === selectedSquare) {
    clearSelection();
    renderBoard();
    return;
  }
  if (piece && piece.color === sfPlayerColor) {
    selectSquare(square);
    return;
  }

  if (!sfAttemptHumanMove(selectedSquare, square)) {
    clearSelection();
    renderBoard();
  }
};

function sfScheduleBotMove() {
  if (sfBotTimer) window.clearTimeout(sfBotTimer);
  if (sfResigned || stonefishUiGameEnded || watchMode || testing || game.turn() === sfPlayerColor) return;
  botThinking = true;
  statusElement.textContent = `${models[selectedModel].name} is thinking…`;
  statusElement.classList.add('is-thinking');
  statusElement.classList.remove('is-check');
  sfBotTimer = window.setTimeout(() => {
    sfBotTimer = null;
    makeSelectedBotMove();
  }, 60);
}

makeSelectedBotMove = async function() {
  if (sfResigned || stonefishUiGameEnded || watchMode || testing || game.turn() === sfPlayerColor) {
    botThinking = false;
    return;
  }
  const model = models[selectedModel];
  const color = game.turn();
  const moveNumber = game.fullmove;
  const history = game.historyStack;
  const position = game.fastPositionKey();
  const move = await model.getMove(game);
  if (game.historyStack !== history || game.fastPositionKey() !== position || models[selectedModel] !== model
    || sfResigned || stonefishUiGameEnded || watchMode || testing) return;
  if (move) {
    const playedMove = playMoveOnGame(game, move);
    lastMoveSquares = [playedMove.from, playedMove.to];
    sfRecordMove(playedMove, color, moveNumber);
    sfPlayMoveSound(playedMove);
    lastMoveElement.textContent = `${model.name} played ${playedMove.san}.`;
  }
  botThinking = false;
  const ended = updateStatus();
  renderBoard();
  sfRefreshPositionUi();
  if (typeof sfCoach !== 'undefined' && sfCoach.onPositionChanged) sfCoach.onPositionChanged({ force: true });
  if (ended && typeof sfCoach !== 'undefined' && sfCoach.onGameEnded) {
    sfCoach.onGameEnded(sfDescribeGameOutcome());
  }
};

updateStatus = function() {
  statusElement.classList.remove('is-thinking', 'is-check');
  if (watchMode) return updateWatchStatus();
  if (sfResigned) {
    stonefishUiGameEnded = true;
    statusElement.textContent = `You resigned. ${models[selectedModel].name} won.`;
    return true;
  }

  const inCheck = game.in_check();
  const hasLegalMove = game.fastHasLegalMove();
  if (!hasLegalMove) {
    stonefishUiGameEnded = true;
    if (inCheck) {
      statusElement.classList.add('is-check');
      const winner = game.turn() === sfPlayerColor ? models[selectedModel].name : 'You';
      statusElement.textContent = `Checkmate. ${winner} won.`;
    } else {
      statusElement.textContent = 'Draw by stalemate.';
    }
    return true;
  }

  if (game.halfmove >= 100) {
    stonefishUiGameEnded = true;
    statusElement.textContent = 'Draw by the 50-move rule.';
    return true;
  }
  if (game._insufficientMaterial()) {
    stonefishUiGameEnded = true;
    statusElement.textContent = 'Draw by insufficient material.';
    return true;
  }
  if ((game.positionCounts.get(game.fastPositionKey()) || 0) >= 3) {
    stonefishUiGameEnded = true;
    statusElement.textContent = 'Draw by threefold repetition.';
    return true;
  }

  stonefishUiGameEnded = false;
  if (inCheck) statusElement.classList.add('is-check');
  const checkText = inCheck ? ' Check!' : '';
  statusElement.textContent = game.turn() === sfPlayerColor
    ? `Your move. You are ${sfHumanName()}.${checkText}`
    : `${models[selectedModel].name} to move.${checkText}`;
  return false;
};

function sfDescribeGameOutcome() {
  if (sfResigned) {
    return { reason: 'resign', winner: 'opponent', resultLabel: `You resigned · ${models[selectedModel].name} won` };
  }
  const inCheck = game.in_check();
  if (!game.fastHasLegalMove()) {
    if (inCheck) {
      const playerWon = game.turn() !== sfPlayerColor;
      return {
        reason: 'checkmate',
        winner: playerWon ? 'player' : 'opponent',
        resultLabel: playerWon ? 'Checkmate · You won' : `Checkmate · ${models[selectedModel].name} won`
      };
    }
    return { reason: 'draw', winner: 'draw', resultLabel: 'Draw by stalemate' };
  }
  if (game.halfmove >= 100) return { reason: 'draw', winner: 'draw', resultLabel: 'Draw by 50-move rule' };
  if (game._insufficientMaterial()) return { reason: 'draw', winner: 'draw', resultLabel: 'Draw by insufficient material' };
  if ((game.positionCounts.get(game.fastPositionKey()) || 0) >= 3) {
    return { reason: 'draw', winner: 'draw', resultLabel: 'Draw by repetition' };
  }
  return { reason: 'finished', winner: 'draw', resultLabel: 'Game complete' };
}

resetGame = function() {
  if (sfBotTimer) window.clearTimeout(sfBotTimer);
  sfBotTimer = null;
  stopWatching();
  game.reset();
  clearV45BookState();
  clearSelection();
  sfMoveLog = [];
  sfResigned = false;
  sfPendingPromotion = null;
  lastMoveSquares = [];
  botThinking = false;
  stonefishUiGameEnded = false;
  lastMoveElement.textContent = `${models[selectedModel].name} is waiting.`;
  sfBoardOrientation = sfPlayerColor;
  renderBoard();
  updateStatus();
  sfRefreshPositionUi();
  if (typeof sfCoach !== 'undefined' && sfCoach.onPositionChanged) sfCoach.onPositionChanged({ resetReview: true, force: true });
  sfScheduleBotMove();
};

function sfSetPlayerColor(color) {
  if (color !== 'w' && color !== 'b') return;
  sfPlayerColor = color;
  sfBoardOrientation = color;
  sfSideButtons.forEach(button => {
    const active = button.dataset.side === color;
    button.classList.toggle('active', active);
    button.setAttribute('aria-pressed', String(active));
  });
  resetGame();
}

function sfLoadFen() {
  const fen = sfFenInput.value.trim();
  if (!fen) {
    sfFenMessage.textContent = 'Paste a FEN first.';
    return;
  }
  try {
    if (sfBotTimer) window.clearTimeout(sfBotTimer);
    sfBotTimer = null;
    stopWatching();
    game.load(fen);
    clearV45BookState();
    clearSelection();
    sfMoveLog = [];
    sfResigned = false;
    sfPendingPromotion = null;
    lastMoveSquares = [];
    botThinking = false;
    stonefishUiGameEnded = false;
    lastMoveElement.textContent = 'Position loaded from FEN.';
    sfFenMessage.textContent = 'Position loaded.';
    renderBoard();
    updateStatus();
    sfRefreshPositionUi();
    if (typeof sfCoach !== 'undefined' && sfCoach.onPositionChanged) sfCoach.onPositionChanged({ resetReview: true, force: true });
    sfScheduleBotMove();
  } catch (error) {
    sfFenMessage.textContent = `Could not load FEN: ${error.message}`;
  }
}

async function sfCopyFen() {
  const fen = game.fen();
  try {
    await navigator.clipboard.writeText(fen);
    sfFenMessage.textContent = 'FEN copied to clipboard.';
  } catch (_) {
    sfFenInput.value = fen;
    sfFenInput.focus();
    sfFenInput.select();
    document.execCommand('copy');
    sfFenMessage.textContent = 'FEN copied to clipboard.';
  }
}

sfSideButtons.forEach(button => button.addEventListener('click', () => sfSetPlayerColor(button.dataset.side)));
sfFlipBoardButton.addEventListener('click', () => {
  sfBoardOrientation = sfBoardOrientation === 'w' ? 'b' : 'w';
  renderBoard();
  sfRefreshPositionUi();
  if (typeof sfCoach !== 'undefined' && sfCoach.renderArrows) sfCoach.renderArrows();
});
sfCopyFenButton.addEventListener('click', sfCopyFen);
sfLoadFenButton.addEventListener('click', sfLoadFen);
sfFenInput.addEventListener('keydown', event => {
  if (event.key === 'Enter') {
    event.preventDefault();
    sfLoadFen();
  }
});
sfResignButton.addEventListener('click', () => {
  if (stonefishUiGameEnded || sfResigned || watchMode || testing) return;
  if (sfBotTimer) window.clearTimeout(sfBotTimer);
  sfBotTimer = null;
  sfResigned = true;
  botThinking = false;
  clearSelection();
  updateStatus();
  renderBoard();
  sfRefreshPositionUi();
  if (typeof sfCoach !== 'undefined' && sfCoach.onGameEnded) {
    sfCoach.onGameEnded(sfDescribeGameOutcome());
  }
});
sfPromotionButtons.forEach(button => button.addEventListener('click', () => {
  if (!sfPendingPromotion) return;
  const { from, to } = sfPendingPromotion;
  const promotion = button.dataset.promotion;
  sfPendingPromotion = null;
  if (sfPromotionDialog.open) sfPromotionDialog.close();
  sfAttemptHumanMove(from, to, promotion);
}));
sfCancelPromotion.addEventListener('click', () => {
  sfPendingPromotion = null;
  if (sfPromotionDialog.open) sfPromotionDialog.close();
});
sfPromotionDialog.addEventListener('cancel', () => { sfPendingPromotion = null; });

const sfBoardThemeSelect = document.getElementById('board-theme');
const sfSoundToggle = document.getElementById('sound-toggle');
const sfNavNewGame = document.getElementById('nav-new-game');
const sfSelectFlagships = document.getElementById('select-flagships');
const sfClearTestModels = document.getElementById('clear-test-models');

const SF_THEMES = ['pine', 'walnut', 'slate', 'cobalt', 'mahogany', 'obsidian', 'sandstone', 'amethyst', 'ocean', 'ivory'];

function sfApplyBoardTheme(theme) {
  const valid = SF_THEMES.includes(theme) ? theme : 'pine';
  document.documentElement.dataset.boardTheme = valid;
  if (sfBoardThemeSelect) sfBoardThemeSelect.value = valid;
  try { window.localStorage.setItem('stonefish-board-theme', valid); } catch (_err) {}
}

function sfSyncSoundToggle() {
  if (!sfSoundToggle) return;
  sfSoundToggle.setAttribute('aria-pressed', String(sfSoundEnabled));
  sfSoundToggle.textContent = sfSoundEnabled ? 'Sound On' : 'Sound Off';
}

try {
  const savedTheme = window.localStorage.getItem('stonefish-board-theme');
  sfApplyBoardTheme(savedTheme || 'pine');
} catch (_err) {
  sfApplyBoardTheme('pine');
}
sfSyncSoundToggle();

window.addEventListener('storage', event => {
  if (event.key === 'stonefish-board-theme' && event.newValue) {
    sfApplyBoardTheme(event.newValue);
  }
});

if (sfBoardThemeSelect) {
  sfBoardThemeSelect.addEventListener('change', () => sfApplyBoardTheme(sfBoardThemeSelect.value));
}
if (sfSoundToggle) {
  sfSoundToggle.addEventListener('click', () => {
    sfSoundEnabled = !sfSoundEnabled;
    try { window.localStorage.setItem('stonefish-sound', sfSoundEnabled ? 'on' : 'off'); } catch (_err) {}
    sfSyncSoundToggle();
    if (sfSoundEnabled) sfPlayTone(320, 0.05, 'sine', 0.05, 0);
  });
}
if (sfNavNewGame) {
  sfNavNewGame.addEventListener('click', () => {
    if (!testing) resetGame();
  });
}
if (sfSelectFlagships) {
  sfSelectFlagships.addEventListener('click', () => {
    if (testing) return;
    document.querySelectorAll('#test-models input[name="test-model"]').forEach(box => {
      box.checked = ['v63', 'v64', 'v65', 'v66'].includes(box.value);
    });
  });
}
if (sfClearTestModels) {
  sfClearTestModels.addEventListener('click', () => {
    if (testing) return;
    document.querySelectorAll('#test-models input[name="test-model"]').forEach(box => { box.checked = false; });
  });
}

// Keep the initial playable opponent aligned with the latest released model.
selectedModel = 'v67';
if (modelSelect) modelSelect.value = selectedModel;
updateModelUI();
updateWatchButtonLabel();

const sfConsoleTabs = [...document.querySelectorAll('.console-tab')];
const sfConsolePanels = [...document.querySelectorAll('.console-tab-panel')];

function sfSetConsoleTab(tabKey) {
  if (!sfConsoleTabs.length) return;
  sfConsoleTabs.forEach(tab => {
    const active = tab.dataset.consoleTab === tabKey;
    tab.setAttribute('aria-selected', String(active));
  });
  sfConsolePanels.forEach(panel => {
    const targetId = `panel-${tabKey}`;
    panel.hidden = panel.id !== targetId;
  });
}

sfConsoleTabs.forEach(tab => {
  tab.addEventListener('click', () => {
    sfSetConsoleTab(tab.dataset.consoleTab);
  });
});

// Re-render once after the feature layer replaces the original board functions.
renderBoard();
updateStatus();
sfRefreshPositionUi();
if (typeof sfCoach !== 'undefined' && sfCoach.init) sfCoach.init();
