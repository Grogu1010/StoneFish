// StoneFish Coach Mode — powered by the latest Stonefish (v6.6) engine.
// Acts as a quiet mentor beside your shoulder: tells you what to look for and
// what to watch out for WITHOUT spoiling the move. Progressive hints stay
// completely optional and reset every turn.
(function initStonefishCoach(globalScope) {
  'use strict';

  const STORAGE_KEY_ENABLED = 'stonefish-coach-enabled';

  const OPENINGS = [
    // 1.e4 e5
    { eco: 'C53', name: 'Italian Game (Giuoco Piano)', moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5'], whitePlan: 'Build a strong pawn center, keep your king tucked safely away, and pressure the vulnerable kingside diagonals.', blackPlan: 'Keep your central anchor firm, castle promptly, and look for a freeing central pawn break.' },
    { eco: 'C55', name: 'Two Knights Defense', moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Nf6'], whitePlan: 'Look to either reinforce your center smoothly or test Black’s weak kingside squares.', blackPlan: 'Stay alert for direct attacks on f7 and be ready to strike back in the center to seize activity.' },
    { eco: 'C50', name: 'Italian Game', moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4'], whitePlan: 'Coordinate your minor pieces around the center and put steady pressure on f7 while preparing to castle.', blackPlan: 'Safeguard your f7 square, keep developing actively, and stay ready to challenge the center.' },
    { eco: 'C65', name: 'Ruy Lopez (Berlin Defense)', moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'Nf6'], whitePlan: 'Keep your center defended and aim for long-term structural pressure with well-placed pieces.', blackPlan: 'Stay solid around e5 and look to neutralize White’s initiative through careful piece coordination.' },
    { eco: 'C70', name: 'Ruy Lopez (Morphy Defense)', moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'a6'], whitePlan: 'Preserve your active bishop, prioritize castling, and build up slowly for a central expansion.', blackPlan: 'Keep e5 well-protected, finish developing your kingside, and watch for queenside space gains.' },
    { eco: 'C60', name: 'Ruy Lopez', moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5'], whitePlan: 'Put indirect pressure on the center by targeting its defenders while preparing king safety.', blackPlan: 'Defend your central outpost reliably and challenge the pin/pressure on your queenside.' },
    { eco: 'C45', name: 'Scotch Game', moves: ['e4', 'e5', 'Nf3', 'Nc6', 'd4', 'exd4', 'Nxd4'], whitePlan: 'Use your open lines and central presence to develop faster than your opponent.', blackPlan: 'Challenge White’s centralized pieces immediately before they consolidate their space.' },
    { eco: 'C44', name: 'Scotch Game', moves: ['e4', 'e5', 'Nf3', 'Nc6', 'd4'], whitePlan: 'Open lines early to speed up piece activity and fight for initiative in the center.', blackPlan: 'Keep pace in development and don’t concede control of the open central squares.' },
    { eco: 'C42', name: 'Petrov Defense', moves: ['e4', 'e5', 'Nf3', 'Nf6'], whitePlan: 'Aim for a development lead while checking tactical traps along the open e-file.', blackPlan: 'Stay disciplined on the e-file — drive away intrusive knights before grabbing pawns greedily.' },
    { eco: 'C47', name: 'Four Knights Game', moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Nc3', 'Nf6'], whitePlan: 'Look for a clean way to break symmetry and gain a tempo while keeping king safety intact.', blackPlan: 'Match development cleanly and watch for central breaks or pins to stay active.' },
    { eco: 'C41', name: 'Philidor Defense', moves: ['e4', 'e5', 'Nf3', 'd6'], whitePlan: 'Expand across the center and use your space advantage to keep Black’s pieces cramped.', blackPlan: 'Protect your center, avoid getting suffocated, and look for a pawn break to free your bishops.' },
    { eco: 'C30', name: "King's Gambit", moves: ['e4', 'e5', 'f4'], whitePlan: 'Play energetically — keep opening lines toward the enemy king and don’t lose tempo.', blackPlan: 'Don’t cling blindly to an extra pawn; prioritize king safety and counterattacking the open center.' },
    { eco: 'C25', name: 'Vienna Game', moves: ['e4', 'e5', 'Nc3'], whitePlan: 'Keep flexible control over d5 while preparing a timely central or kingside push.', blackPlan: 'Contest the center right away and punish any premature overextension.' },
    { eco: 'C40', name: "King's Knight Opening", moves: ['e4', 'e5', 'Nf3'], whitePlan: 'Maintain pressure on e5 and bring out your kingside bishop so you can castle early.', blackPlan: 'Protect your e5 pawn or generate an immediate counterthreat in the center.' },
    { eco: 'C20', name: "King's Pawn Game", moves: ['e4', 'e5'], whitePlan: 'Bring minor pieces toward the center and clear the way to castle.', blackPlan: 'Fight for central squares and keep your development pace even.' },

    // Sicilian
    { eco: 'B90', name: 'Sicilian Najdorf', moves: ['e4', 'c5', 'Nf3', 'd6', 'd4', 'cxd4', 'Nxd4', 'Nf6', 'Nc3', 'a6'], whitePlan: 'Aim for strong central/kingside initiative while keeping an eye on Black’s queenside pawn expansion.', blackPlan: 'Look for active queenside counterplay and stay ready to strike the center once your pieces coordinate.' },
    { eco: 'B70', name: 'Sicilian Dragon', moves: ['e4', 'c5', 'Nf3', 'd6', 'd4', 'cxd4', 'Nxd4', 'Nf6', 'Nc3', 'g6'], whitePlan: 'Build pressure toward the enemy king and keep the dark-squared diagonal contested.', blackPlan: 'Activate your kingside bishop diagonal and prepare sharp counterplay against White’s center or queenside.' },
    { eco: 'B50', name: 'Open Sicilian', moves: ['e4', 'c5', 'Nf3', 'd6', 'd4', 'cxd4', 'Nxd4'], whitePlan: 'Make your extra central space count and prevent Black from freeing their position easily.', blackPlan: 'Develop harmoniously and look for activity down the half-open c-file.' },
    { eco: 'B23', name: 'Closed Sicilian', moves: ['e4', 'c5', 'Nc3'], whitePlan: 'Coordinate your pieces for a patient kingside buildup while keeping the center closed or stable.', blackPlan: 'Look to claim space on the queenside and challenge White’s central grip.' },
    { eco: 'B20', name: 'Sicilian Defense', moves: ['e4', 'c5'], whitePlan: 'Stake a claim in the center and develop pieces briskly to create early initiative.', blackPlan: 'Play for an unbalanced middlegame — look to trade a flank pawn for central influence.' },

    // French & Caro-Kann & Scandinavian & Pirc
    { eco: 'C02', name: 'French Defense (Advance)', moves: ['e4', 'e6', 'd4', 'd5', 'e5'], whitePlan: 'Keep your central pawn chain firmly supported while looking for space on the kingside.', blackPlan: 'Look to undermine the base of White’s pawn chain with timely pawn breaks and piece pressure.' },
    { eco: 'C00', name: 'French Defense', moves: ['e4', 'e6', 'd4', 'd5'], whitePlan: 'Turn your central space into smooth piece coordination before committing to sharp attacks.', blackPlan: 'Challenge White’s pawn center and think ahead about how your light-squared bishop gets into the game.' },
    { eco: 'B12', name: 'Caro-Kann Defense (Advance)', moves: ['e4', 'c6', 'd4', 'd5', 'e5'], whitePlan: 'Protect your space advantage and watch for chances to harass Black’s advanced pieces.', blackPlan: 'Look to activate your light-squared bishop outside the pawn chain before closing it in.' },
    { eco: 'B10', name: 'Caro-Kann Defense', moves: ['e4', 'c6'], whitePlan: 'Claim central space and coordinate active piece play before Black breaks out.', blackPlan: 'Contest the center solidly and keep your pieces from getting trapped behind your pawns.' },
    { eco: 'B01', name: 'Scandinavian Defense', moves: ['e4', 'd5'], whitePlan: 'Look to develop with tempo against Black’s queen while keeping your center strong.', blackPlan: 'Keep your queen safe from wasted tempos and finish minor-piece development quickly.' },
    { eco: 'B07', name: 'Pirc / Modern Defense', moves: ['e4', 'd6', 'd4', 'Nf6'], whitePlan: 'Hold a broad center solidly and punish passive setups with coordinated development.', blackPlan: 'Finish king safety first, then look for a counter-strike against White’s pawn center.' },
    { eco: 'B02', name: 'Alekhine Defense', moves: ['e4', 'Nf6'], whitePlan: 'Gain space confidently, but make sure every advanced pawn stays well-supported.', blackPlan: 'Provoke overextension, then look to chip away at White’s central pawn targets.' },

    // 1.d4 openings
    { eco: 'D37', name: "Queen's Gambit Declined", moves: ['d4', 'd5', 'c4', 'e6'], whitePlan: 'Maintain steady central tension and keep pieces aiming at the queenside structure.', blackPlan: 'Stay compact, secure your king, and look for the right moment to fight back with a pawn break.' },
    { eco: 'D20', name: "Queen's Gambit Accepted", moves: ['d4', 'd5', 'c4', 'dxc4'], whitePlan: 'Develop smoothly toward the center and reclaim the flank pawn without rushing.', blackPlan: 'Prioritize development and central counterplay instead of clinging greedily to the extra pawn.' },
    { eco: 'D10', name: 'Slav Defense', moves: ['d4', 'd5', 'c4', 'c6'], whitePlan: 'Coordinate evenly and look for central expansion if your opponent develops passively.', blackPlan: 'Keep your queenside bishop active and reinforce your solid central foothold.' },
    { eco: 'D06', name: "Queen's Gambit", moves: ['d4', 'd5', 'c4'], whitePlan: 'Keep pressure on the center and convert control into smoother piece placement.', blackPlan: 'Hold your central anchor steady so White doesn’t dominate both central files.' },
    { eco: 'D02', name: 'London System', moves: ['d4', 'd5', 'Bf4'], whitePlan: 'Build a sturdy pawn triangle, tuck your bishop safely, and prepare central piece outposts.', blackPlan: 'Challenge White’s light squares actively and pressure the queenside early.' },
    { eco: 'E60', name: "King's Indian Defense", moves: ['d4', 'Nf6', 'c4', 'g6'], whitePlan: 'Claim central space and look for queenside expansion while keeping an eye on Black’s kingside storm.', blackPlan: 'Get your king safe quickly, then prepare a central pawn break to ignite counterplay.' },
    { eco: 'E20', name: 'Nimzo-Indian Defense', moves: ['d4', 'Nf6', 'c4', 'e6', 'Nc3', 'Bb4'], whitePlan: 'Keep your pawn structure healthy and make the bishop pair count if trades happen.', blackPlan: 'Fight for control of e4 and pressure the coordination of White’s queenside.' },
    { eco: 'D80', name: 'Grünfeld Defense', moves: ['d4', 'Nf6', 'c4', 'g6', 'Nc3', 'd5'], whitePlan: 'Consolidate your broad central pawns and defend them harmoniously.', blackPlan: 'Keep relentless pressure on White’s center with active diagonals and timely pawn breaks.' },
    { eco: 'A45', name: 'Indian Defense', moves: ['d4', 'Nf6'], whitePlan: 'Keep developing toward central influence while staying flexible about pawn breaks.', blackPlan: 'Preserve flexibility and stop White from taking both central squares comfortably.' },
    { eco: 'A80', name: 'Dutch Defense', moves: ['d4', 'f5'], whitePlan: 'Watch for weakened diagonals around Black’s king while developing smoothly.', blackPlan: 'Keep control of the e4 square and build active kingside coordination.' },
    { eco: 'D00', name: "Queen's Pawn Game", moves: ['d4', 'd5'], whitePlan: 'Challenge your opponent’s central anchor and coordinate minor pieces harmoniously.', blackPlan: 'Keep your central presence firm and prepare active development.' },

    // Flank openings
    { eco: 'A10', name: 'English Opening', moves: ['c4'], whitePlan: 'Fight for central control from the flank and keep your pieces flexible.', blackPlan: 'Claim central space promptly and develop briskly.' },
    { eco: 'A04', name: 'Réti Opening', moves: ['Nf3'], whitePlan: 'Develop flexibly before locking down your pawn structure.', blackPlan: 'Take an active foothold in the center early.' },
    { eco: 'A02', name: "Bird's Opening", moves: ['f4'], whitePlan: 'Keep an eye on your weakened king diagonal while pressing for central control.', blackPlan: 'Look to challenge the slightly exposed diagonal around White’s king.' },
    { eco: 'C00', name: "King's Pawn Opening", moves: ['e4'], whitePlan: 'Open diagonals for your pieces and prepare rapid kingside development.', blackPlan: 'Contest the center immediately rather than letting White take full space.' },
    { eco: 'A40', name: "Queen's Pawn Opening", moves: ['d4'], whitePlan: 'Anchor the center and bring out your minor pieces cleanly.', blackPlan: 'Fight to keep White from controlling both central squares freely.' }
  ];

  const PIECE_NAME = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };
  const PIECE_VAL = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
  const CENTER_SQUARES = new Set(['d4', 'e4', 'd5', 'e5']);
  const EXT_CENTER = new Set(['c3', 'd3', 'e3', 'f3', 'c4', 'f4', 'c5', 'f5', 'c6', 'd6', 'e6', 'f6']);

  let enabled = false;
  try {
    enabled = globalScope.localStorage?.getItem(STORAGE_KEY_ENABLED) === 'on';
  } catch (_err) {
    enabled = false;
  }

  let worker = null;
  let workerFailed = false;
  let requestCounter = 0;
  let activePositionKey = '';
  let lastAnalysis = null;
  let lastReview = null;
  let preMoveEvalCache = new Map();
  let hintLevel = 0; // 0 = goals only, 1 = piece type, 2 = origin square ring, 3 = full move reveal
  let showMissedMove = false;
  let hoveredRing = null; // { square, kind }
  let loading = false;
  let gameReview = null;
  let gameReviewLoading = false;
  let gameReviewProgress = { done: 0, total: 0 };
  let gameReviewKey = '';
  let lastOutcome = null;
  let expandedMoments = new Set();
  let showAllReviewMoves = false;
  let activeDemo = null; // { id, kind: 'goal' | 'threat', steps: [...], activeStep: number }
  let ui = {};

  function getRefs() {
    if (!ui.toggleBtn) {
      ui = {
        toggleBtn: document.getElementById('coach-toggle'),
        panel: document.getElementById('panel-coach'),
        tabBtn: document.querySelector('[data-console-tab="coach"]'),
        content: document.getElementById('coach-content'),
        overlay: document.getElementById('coach-overlay')
      };
    }
    return ui;
  }

  function escapeHtml(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function detectOpening(moveLog) {
    if (!Array.isArray(moveLog) || !moveLog.length) return null;
    const sans = moveLog.map(m => m.san.replace(/[+#!?]+$/g, ''));
    let best = null;
    for (const op of OPENINGS) {
      if (op.moves.length > sans.length) continue;
      let match = true;
      for (let i = 0; i < op.moves.length; i += 1) {
        if (sans[i] !== op.moves[i]) { match = false; break; }
      }
      if (match && (!best || op.moves.length > best.moves.length)) {
        best = op;
      }
    }
    return best;
  }

  function computeBoardPhase(targetGame) {
    let nonPawnMaterial = 0;
    let queens = 0;
    for (let sq = 0; sq < 64; sq += 1) {
      const v = Math.abs(targetGame.boardState[sq]);
      if (v === 2 || v === 3) nonPawnMaterial += 3;
      else if (v === 4) nonPawnMaterial += 5;
      else if (v === 5) { nonPawnMaterial += 9; queens += 1; }
    }
    if (nonPawnMaterial <= 16 || (queens === 0 && nonPawnMaterial <= 22)) return 'endgame';
    const fullmove = targetGame.fullmove || 1;
    if (fullmove <= 10 && nonPawnMaterial >= 46) return 'opening';
    return 'middlegame';
  }

  function hasPassedPawn(targetGame, side) {
    const dir = side === 1 ? 1 : -1;
    for (let sq = 0; sq < 64; sq += 1) {
      const v = targetGame.boardState[sq];
      if (v !== side) continue;
      const file = sq & 7;
      const rank = sq >> 3;
      let blocked = false;
      for (let r = rank + dir; r >= 0 && r <= 7; r += dir) {
        for (let df = -1; df <= 1; df += 1) {
          const f = file + df;
          if (f < 0 || f > 7) continue;
          if (targetGame.boardState[(r << 3) + f] === -side) {
            blocked = true;
            break;
          }
        }
        if (blocked) break;
      }
      if (!blocked && ((side === 1 && rank >= 3) || (side === -1 && rank <= 4))) {
        return targetGame._alg(sq);
      }
    }
    return null;
  }

  function analyzeBoardFeatures(targetGame, playerColor) {
    const pSide = playerColor === 'w' ? 1 : -1;
    const backRank = playerColor === 'w' ? 0 : 7;

    let undeveloped = 0;
    let playerKingSq = -1;
    let oppKingSq = -1;
    let playerCenter = 0;
    let oppCenter = 0;
    let playerPieces = 0;
    let oppPieces = 0;
    const hangingOwn = [];
    const hangingOpp = [];

    for (let sq = 0; sq < 64; sq += 1) {
      const v = targetGame.boardState[sq];
      if (!v) continue;
      const side = v > 0 ? 1 : -1;
      const abs = Math.abs(v);
      const rank = sq >> 3;
      const alg = targetGame._alg(sq);
      const type = targetGame._typeChar(abs);

      if (abs === 6) {
        if (side === pSide) playerKingSq = sq;
        else oppKingSq = sq;
      }
      if (abs >= 2 && abs <= 5) {
        if (side === pSide) playerPieces += PIECE_VAL[type] || 0;
        else oppPieces += PIECE_VAL[type] || 0;
      }
      if (side === pSide && (abs === 2 || abs === 3) && rank === backRank) {
        undeveloped += 1;
      }
      if (CENTER_SQUARES.has(alg)) {
        if (side === pSide) playerCenter += abs === 1 ? 1.5 : 1;
        else oppCenter += abs === 1 ? 1.5 : 1;
      } else if (EXT_CENTER.has(alg) && abs === 1) {
        if (side === pSide) playerCenter += 0.4;
        else oppCenter += 0.4;
      }

      if (abs >= 2 && abs <= 5 && typeof targetGame._isAttacked === 'function') {
        const attackedByOpp = targetGame._isAttacked(sq, -side);
        if (attackedByOpp && !targetGame._isAttacked(sq, side)) {
          const info = { square: alg, type, value: PIECE_VAL[type] || 0 };
          if (side === pSide) hangingOwn.push(info);
          else hangingOpp.push(info);
        }
      }
    }

    hangingOwn.sort((a, b) => b.value - a.value);
    hangingOpp.sort((a, b) => b.value - a.value);

    const playerKingFile = playerKingSq >= 0 ? (playerKingSq & 7) : 4;
    const playerKingRank = playerKingSq >= 0 ? (playerKingSq >> 3) : backRank;
    const oppKingFile = oppKingSq >= 0 ? (oppKingSq & 7) : 4;
    const isPlayerCastled = playerKingRank === backRank && (playerKingFile <= 2 || playerKingFile >= 6);
    const isOppCastled = oppKingSq >= 0 && (oppKingSq >> 3) === (playerColor === 'w' ? 7 : 0) && (oppKingFile <= 2 || oppKingFile >= 6);
    const kingInCenter = playerKingRank === backRank && playerKingFile >= 3 && playerKingFile <= 5;
    const passedPawnSq = hasPassedPawn(targetGame, pSide);

    return {
      undeveloped,
      playerCenter,
      oppCenter,
      playerPieces,
      oppPieces,
      materialDiff: playerPieces - oppPieces,
      hangingOwn,
      hangingOpp,
      isPlayerCastled,
      isOppCastled,
      kingInCenter,
      playerKingAlg: playerKingSq >= 0 ? targetGame._alg(playerKingSq) : null,
      passedPawnSq,
      inCheck: targetGame.in_check()
    };
  }

  function classifyAssessment(playerCp) {
    if (playerCp >= 29000) return { tone: 'winning', badge: 'Winning Tactic', headline: 'There’s a finishing sequence on the board — calculate checks first.' };
    if (playerCp <= -29000) return { tone: 'critical', badge: 'Critical Defense', headline: 'Your king is in serious danger — look closely at every forcing reply.' };
    if (playerCp >= 350) return { tone: 'winning', badge: 'Strong Edge', headline: 'You’re in command — look for ways to lock down counterplay and convert.' };
    if (playerCp >= 130) return { tone: 'good', badge: 'Ahead', headline: 'You have a real edge — keep building coordination and pressure.' };
    if (playerCp >= 45) return { tone: 'slight', badge: 'Slight Edge', headline: 'A small initiative — focus on piece activity and structure.' };
    if (playerCp > -45) return { tone: 'equal', badge: 'Balanced', headline: 'Even game — look for a move that improves your position purposefully.' };
    if (playerCp > -130) return { tone: 'pressure', badge: 'Slight Pressure', headline: 'Slightly cramped — look to simplify pressure and fight for breathing room.' };
    if (playerCp > -350) return { tone: 'recover', badge: 'Recovery Mode', headline: 'Under pressure — stabilize threats first before aiming to strike back.' };
    return { tone: 'critical', badge: 'Tough Spot', headline: 'Down sharply — stay resilient, keep pieces active, and look for counterplay.' };
  }

  function describeTacticGoal(motif) {
    if (!motif) return null;
    const pname = t => PIECE_NAME[t] || 'piece';
    switch (motif.type) {
      case 'mate':
        return {
          title: motif.mateIn === 1
            ? 'You can deliver checkmate in 1!'
            : `You can force checkmate in ${motif.mateIn}!`,
          detail: motif.mateIn === 1
            ? `Look closely at checks with your ${pname(motif.attacker)} — one move ends the game right now.`
            : `Calculate forcing checks starting with your ${pname(motif.attacker)}. There’s a forced mating sequence here.`
        };
      case 'double_check':
        return {
          title: 'There’s a devastating double check here',
          detail: `Moving your ${pname(motif.attacker)} unleashes a second attacker at the same time — double checks are almost impossible to block.`
        };
      case 'pin':
        return {
          title: motif.absolute
            ? `There is a powerful absolute pin you can enforce`
            : `There is a strong pin you can enforce`,
          detail: `See how your ${pname(motif.attacker)} can line up their ${pname(motif.pinned)} against their ${pname(motif.behind)}${motif.pinnedSq ? ` (${motif.pinnedSq})` : ''}${motif.absolute ? ' — it won’t be able to move!' : '.'}`,
          ring: motif.pinnedSq ? { square: motif.pinnedSq, kind: 'target' } : null
        };
      case 'skewer':
        return {
          title: `There’s a skewer waiting on their ${pname(motif.front)}`,
          detail: `Use your ${pname(motif.attacker)} to force their ${pname(motif.front)} out of the way and expose the ${pname(motif.behind)} behind it.`,
          ring: motif.behindSq ? { square: motif.behindSq, kind: 'target' } : null
        };
      case 'discovered':
        return {
          title: motif.isCheck
            ? 'Look for a discovered check!'
            : `Look for a discovered attack on their ${pname(motif.target)}`,
          detail: `Moving your ${pname(motif.mover)} out of the way unleashes your ${pname(motif.unleashed)} directly at their ${pname(motif.target)}.`,
          ring: motif.targetSq ? { square: motif.targetSq, kind: 'target' } : null
        };
      case 'fork':
        return {
          title: motif.withCheck
            ? `You can land a royal/checking fork!`
            : `You can land a nasty fork with your ${pname(motif.attacker)}`,
          detail: `Look for a square where your ${pname(motif.attacker)} hits both their ${pname(motif.targets[0])} and ${pname(motif.targets[1])} at once.`,
          ring: motif.targetSqs && motif.targetSqs[1] ? { square: motif.targetSqs[1], kind: 'target' } : null
        };
      case 'trapped':
        return {
          title: `You can trap their ${pname(motif.piece)}!`,
          detail: `Attacking with your ${pname(motif.attacker)} leaves their ${pname(motif.piece)} on ${motif.square} with no safe square to escape.`,
          ring: motif.square ? { square: motif.square, kind: 'target' } : null
        };
      case 'win_material':
        if (motif.exchangeOnly) {
          return {
            title: 'You can force winning at least the exchange',
            detail: `Start with your ${pname(motif.viaPiece)} — even against their best defense, you gain at least a rook for a minor piece (or more).`
          };
        }
        return {
          title: motif.immediate
            ? `You can capture their ${pname(motif.piece)} right now`
            : motif.piece === 'q'
              ? 'You can force winning their queen'
              : `You can force winning at least a ${pname(motif.piece)}`,
          detail: motif.immediate
            ? `Their ${pname(motif.piece)} can be taken cleanly with your ${pname(motif.viaPiece)}.`
            : motif.piece === 'q'
              ? `Start with your ${pname(motif.viaPiece)} — even against their best defense, you win the queen or mate.`
              : `Start with your ${pname(motif.viaPiece)} — even against their best defense, you win at least a ${pname(motif.piece)} (or more if they defend worse).`
        };
      case 'promotion':
        return {
          title: 'You can promote your pawn now',
          detail: 'Cash in your passed pawn and watch for any checkmate threats once the new piece arrives.'
        };
      case 'promotion_threat':
        return {
          title: 'You can push a pawn one step from promotion',
          detail: 'Forcing your opponent to blockade a seventh/second-rank pawn often wins material elsewhere.'
        };
      default:
        return null;
    }
  }

  function describeTacticWarning(motif) {
    if (!motif) return null;
    const pname = t => PIECE_NAME[t] || 'piece';
    switch (motif.type) {
      case 'mate':
        return {
          title: motif.mateIn === 1
            ? 'Careful — they can checkmate in 1!'
            : `Danger — they can force mate in ${motif.mateIn}!`,
          detail: 'Drop everything else and check every forcing attack against your king right now.'
        };
      case 'pin':
        return {
          title: motif.absolute
            ? `Watch out for an absolute pin on your ${pname(motif.pinned)}`
            : `Watch out for a pin lining up your ${pname(motif.pinned)} and ${pname(motif.behind)}`,
          detail: `Their ${pname(motif.attacker)} wants to freeze your ${pname(motif.pinned)}${motif.pinnedSq ? ` on ${motif.pinnedSq}` : ''} — defuse it before attacking.`,
          ring: motif.pinnedSq ? { square: motif.pinnedSq, kind: 'danger' } : null
        };
      case 'skewer':
        return {
          title: `Watch out for a skewer through your ${pname(motif.front)}`,
          detail: `If you leave your ${pname(motif.front)} lined up with your ${pname(motif.behind)}, their ${pname(motif.attacker)} can force a loss.`
        };
      case 'discovered':
        return {
          title: motif.isCheck
            ? 'Danger — a discovered check is brewing'
            : `Watch for a discovered attack on your ${pname(motif.target)}`,
          detail: `If their ${pname(motif.mover)} steps away, their ${pname(motif.unleashed)} opens straight onto your ${pname(motif.target)}.`,
          ring: motif.targetSq ? { square: motif.targetSq, kind: 'danger' } : null
        };
      case 'fork':
        return {
          title: `Watch out — they have a fork threat!`,
          detail: `Their ${pname(motif.attacker)} can threaten your ${pname(motif.targets[0])} and ${pname(motif.targets[1])} at the same time if you ignore it.`,
          ring: motif.targetSqs && motif.targetSqs[1] ? { square: motif.targetSqs[1], kind: 'danger' } : null
        };
      case 'win_material':
        return {
          title: `Watch out — they can win your ${pname(motif.piece)}`,
          detail: `If you play passively, their ${pname(motif.viaPiece)} starts a sequence that grabs your ${pname(motif.piece)}.`
        };
      default:
        return null;
    }
  }

  function buildDemoStepsFromPv(pv, fallbackMove = null) {
    if (Array.isArray(pv) && pv.length) {
      return pv
        .filter(step => step && step.uci && step.uci.length >= 4)
        .map(step => ({
          san: step.san || `${step.uci.slice(0, 2)}-${step.uci.slice(2, 4)}`,
          from: step.from || step.uci.slice(0, 2),
          to: step.to || step.uci.slice(2, 4),
          piece: step.piece || null,
          captured: step.captured || null,
          givesCheck: Boolean(step.givesCheck),
          givesMate: Boolean(step.givesMate),
          color: step.color || 'w'
        }));
    }
    if (fallbackMove && fallbackMove.from && fallbackMove.to) {
      return [{
        san: fallbackMove.san || `${fallbackMove.from}-${fallbackMove.to}`,
        from: fallbackMove.from,
        to: fallbackMove.to,
        piece: fallbackMove.piece || null,
        captured: fallbackMove.captured || null,
        givesCheck: Boolean(fallbackMove.givesCheck),
        givesMate: Boolean(fallbackMove.givesMate),
        color: fallbackMove.color || getPlayerColor()
      }];
    }
    return [];
  }

  function describeDemoStep(step, idx, perspectiveColor, isThreatDemo) {
    if (!step) return '';
    const isPlayerMove = step.color === perspectiveColor;
    const pieceLabel = step.piece ? (PIECE_NAME[step.piece] || 'piece') : 'piece';
    const verb = step.captured ? `capture ${PIECE_NAME[step.captured] || 'piece'} on ${step.to}` : `move ${pieceLabel} ${step.from} → ${step.to}`;
    const suffix = step.givesMate ? ' — checkmate!' : step.givesCheck ? ' (check)' : '';
    if (idx === 0 && isThreatDemo) {
      return `If ignored: they ${verb}${suffix}.`;
    }
    if (!isPlayerMove) {
      return `Step ${idx + 1} (best reply): they ${verb}${suffix}.`;
    }
    return `Step ${idx + 1}: you ${verb}${suffix}.`;
  }

  function buildGoals({ data, playerCp, phase, opening, features, perspectiveColor }) {
    const goals = [];
    const mainSteps = buildDemoStepsFromPv(data?.pv, data?.bestMove ? { ...data.bestMove, color: perspectiveColor } : null);
    const mainDemo = mainSteps.length ? { kind: 'goal', steps: mainSteps } : null;

    const pushGoal = (title, detail, ring = null, demo = null) => {
      if (goals.length >= 3) return;
      if (goals.some(g => g.title === title)) return;
      goals.push({ title, detail, ring, demo });
    };

    const bm = data?.bestMove || null;
    const isPlayersTurn = data && data.rootSide === (perspectiveColor === 'b' ? -1 : 1);
    const tactics = Array.isArray(data?.tactics) ? data.tactics : [];

    // 1. Surface specific tactical motifs found by Stonefish v6.6 first!
    if (isPlayersTurn && tactics.length) {
      for (const motif of tactics) {
        const desc = describeTacticGoal(motif);
        if (desc) pushGoal(desc.title, desc.detail, desc.ring || null, mainDemo);
      }
    }

    // 2. Check escape urgency
    if (features.inCheck) {
      pushGoal(
        'Get your king out of danger cleanly',
        'Compare all ways to escape check — capturing the attacker, blocking safely, or stepping to a sheltered square.',
        features.playerKingAlg ? { square: features.playerKingAlg, kind: 'danger' } : null,
        mainDemo
      );
    }

    // 3. Rescue a loose piece if hanging
    if (features.hangingOwn.length) {
      const h = features.hangingOwn[0];
      pushGoal(
        `Protect or reposition your loose ${PIECE_NAME[h.type]}`,
        `Your ${PIECE_NAME[h.type]} on ${h.square} is undefended and attacked. Check whether defending it, moving it, or making a bigger counterthreat works best.`,
        { square: h.square, kind: 'danger' },
        mainDemo
      );
    }

    // 4. Spot opponent's hanging piece if not already surfaced by a tactic
    if (features.hangingOpp.length && !tactics.some(t => t.type === 'win_material')) {
      const h = features.hangingOpp[0];
      pushGoal(
        `Check if their ${PIECE_NAME[h.type]} on ${h.square} is free`,
        `Your opponent has an undefended ${PIECE_NAME[h.type]} on ${h.square} — verify there isn’t a trap or counter-check before grabbing it.`,
        { square: h.square, kind: 'target' },
        mainDemo
      );
    }

    // 5. Broad concept of the best move (only if we still need concrete guidance)
    if (goals.length < 2 && isPlayersTurn && bm && !features.inCheck && !bm.givesMate) {
      if (bm.isCastle) {
        pushGoal(
          'Secure your king and connect your rooks',
          'Getting your king out of the center brings a rook into the game at the same time.',
          null,
          mainDemo
        );
      } else if ((bm.piece === 'n' || bm.piece === 'b') && Number(bm.from[1]) === (perspectiveColor === 'w' ? 1 : 8)) {
        pushGoal(
          `Activate your back-rank ${PIECE_NAME[bm.piece]}`,
          'Look for a natural square where an undeveloped minor piece pressures the center.',
          null,
          mainDemo
        );
      } else if (CENTER_SQUARES.has(bm.to) && !bm.captured) {
        pushGoal(
          'Fight for the center',
          'Look for a move that claims or puts pressure on the central squares (d4, e4, d5, e5).',
          null,
          mainDemo
        );
      } else if (bm.piece === 'r') {
        pushGoal(
          'Put a rook on an active file',
          'Look for an open or half-open file where your rook can pressure targets or back up your pawns.',
          null,
          mainDemo
        );
      } else if (bm.piece === 'p' && phase === 'endgame') {
        pushGoal(
          'Advance pawn structure or push a passer',
          'In the endgame, look for a pawn move that restricts the enemy king or moves closer to promotion.',
          null,
          mainDemo
        );
      } else if (!bm.captured) {
        pushGoal(
          'Find a purposeful improving move',
          'Ask which piece is doing the least right now and where it belongs next.',
          null,
          mainDemo
        );
      }
    }

    // 6. Phase / Recovery / Opening strategic goal
    if (playerCp <= -130) {
      if (phase === 'endgame') {
        pushGoal(
          'Create endgame counterplay',
          'Activate your king and push any passed pawn. Prefer trading pawns over trading your remaining pieces.'
        );
      } else {
        pushGoal(
          'Avoid equal piece trades while behind',
          'Keep complexity on the board, shore up weak squares, and look for one active piece to stir up counterplay.'
        );
      }
    } else if (playerCp >= 150) {
      if (phase === 'endgame' && features.passedPawnSq) {
        pushGoal(
          'Support your passed pawn',
          `Back up your advanced pawn on ${features.passedPawnSq} and cut off counterplay.`,
          { square: features.passedPawnSq, kind: 'target' }
        );
      } else {
        pushGoal(
          'Lock down counterplay and convert',
          'Look to trade off your opponent’s most active attackers while keeping your king safe.'
        );
      }
    } else if (phase === 'opening' && opening) {
      pushGoal(
        `${opening.name} plan`,
        perspectiveColor === 'w' ? opening.whitePlan : opening.blackPlan
      );
    } else if (phase === 'opening' && features.undeveloped >= 2) {
      pushGoal(
        'Keep developing toward the center',
        `You still have ${features.undeveloped} minor pieces on the back rank — get them active before starting side attacks.`
      );
    } else if (phase === 'endgame') {
      pushGoal(
        'Activate your king',
        'In quieter endgames, the king is a fighting piece — centralize it toward key pawns.'
      );
    }

    return goals.slice(0, 3);
  }

  function buildWatchOuts({ data, playerCp, phase, features, perspectiveColor }) {
    const warnings = [];
    const pushWarn = (title, detail, ring = null, demo = null) => {
      if (warnings.length >= 3) return;
      if (warnings.some(w => w.title === title)) return;
      warnings.push({ title, detail, ring, demo });
    };

    const isPlayersTurn = data && data.rootSide === (perspectiveColor === 'b' ? -1 : 1);
    const threat = isPlayersTurn ? data?.threat : null;
    const oppColor = perspectiveColor === 'w' ? 'b' : 'w';
    const threatSteps = threat ? buildDemoStepsFromPv(threat.pv, { ...threat, color: oppColor }) : [];
    const threatDemo = threatSteps.length ? { kind: 'threat', steps: threatSteps } : null;

    if (threat) {
      const threatTactics = Array.isArray(threat.tactics) ? threat.tactics : [];
      if (threatTactics.length) {
        for (const motif of threatTactics.slice(0, 2)) {
          const desc = describeTacticWarning(motif);
          if (desc) {
            pushWarn(
              desc.title,
              desc.detail,
              desc.ring || (threat.to ? { square: threat.to, kind: 'danger' } : null),
              threatDemo
            );
          }
        }
      }

      if (!warnings.length) {
        const targetPiece = threat.to ? game.get(threat.to) : null;
        const pieceDesc = targetPiece && targetPiece.color === perspectiveColor
          ? PIECE_NAME[targetPiece.type]
          : (threat.captured ? PIECE_NAME[threat.captured] : null);

        if (threat.givesMate) {
          pushWarn(
            'Checkmate threat around your king',
            'If you ignore your opponent’s next move, they have a forced checkmate. Scan checks and back-rank escapes right now.',
            features.playerKingAlg ? { square: features.playerKingAlg, kind: 'danger' } : null,
            threatDemo
          );
        } else if (pieceDesc && threat.to) {
          pushWarn(
            `Your ${pieceDesc} on ${threat.to} is targeted`,
            `Your opponent is threatening to win or pressure your ${pieceDesc} on ${threat.to} if you make an unrelated move.`,
            { square: threat.to, kind: 'danger' },
            threatDemo
          );
        } else if (threat.givesCheck) {
          pushWarn(
            'Watch for a forcing check',
            'If you leave your king lines open, your opponent has a sharp checking idea lined up.',
            features.playerKingAlg ? { square: features.playerKingAlg, kind: 'danger' } : null,
            threatDemo
          );
        } else {
          pushWarn(
            'Opponent has an active threat',
            'Before locking in your own plan, ask: “What happens if my opponent got to move twice in a row right now?”',
            null,
            threatDemo
          );
        }
      }
    }

    if (features.hangingOwn.length && !warnings.some(w => w.detail.includes(features.hangingOwn[0].square))) {
      const h = features.hangingOwn[0];
      pushWarn(
        `Loose ${PIECE_NAME[h.type]} on ${h.square}`,
        `It isn’t currently backed up by another piece — check whether it can be snatched or forked.`,
        { square: h.square, kind: 'danger' }
      );
    }

    if (features.kingInCenter && phase !== 'endgame' && (game.fullmove || 1) >= 6) {
      pushWarn(
        'Your king is still in the center',
        'Avoid opening central files too aggressively until you have castled or tucked your king somewhere safe.',
        features.playerKingAlg ? { square: features.playerKingAlg, kind: 'danger' } : null
      );
    }

    if (playerCp >= 200 && !warnings.length) {
      pushWarn(
        'Don’t rush winning positions',
        'Watch for desperate sacrifices, forks, back-rank checks, or accidental stalemate tricks before trading down.'
      );
    } else if (playerCp <= -150 && warnings.length < 2) {
      pushWarn(
        'Avoid falling into passive defense',
        'Every time you only react, your opponent tightens the grip — keep checking for one active square or counterthreat.'
      );
    }

    if (!warnings.length) {
      pushWarn(
        'No urgent alarm right now',
        'Still scan checks, captures, and threats from your opponent’s side before clicking your move.'
      );
    }

    return warnings.slice(0, 3);
  }

  function gradeMoveLoss(lossCp) {
    if (lossCp <= 18) return { grade: 'best', label: 'Sharp' };
    if (lossCp <= 55) return { grade: 'good', label: 'Solid' };
    if (lossCp <= 125) return { grade: 'inaccuracy', label: 'Slip' };
    if (lossCp <= 250) return { grade: 'mistake', label: 'Missed Plan' };
    return { grade: 'blunder', label: 'Watch Out' };
  }

  function ensureWorker() {
    if (worker || workerFailed || typeof Worker !== 'function') return worker;
    try {
      worker = new Worker(`coach-worker.js?v=${Date.now()}`);
      worker.addEventListener('message', event => handleWorkerMessage(event.data || {}));
      worker.addEventListener('error', () => {
        workerFailed = true;
        loading = false;
        if (worker) { worker.terminate(); worker = null; }
        render();
      });
    } catch (_err) {
      workerFailed = true;
      worker = null;
    }
    return worker;
  }

  function getPlayerColor() {
    return typeof sfPlayerColor !== 'undefined' && sfPlayerColor === 'b' ? 'b' : 'w';
  }

  function getBoardOrientation() {
    return typeof sfBoardOrientation !== 'undefined' ? sfBoardOrientation : getPlayerColor();
  }

  function buildPayload(targetGame, key, mode) {
    const historyStack = (targetGame.historyStack || []).map(state => {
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
    return {
      requestId: ++requestCounter,
      key,
      mode,
      fen: targetGame.fen(),
      initialFen: targetGame.initialFen,
      positionCounts: [...(targetGame.positionCounts || new Map()).entries()],
      historyStack,
      armxObservationStartPly: targetGame.armxObservationStartPly || 0,
      playerColor: getPlayerColor()
    };
  }

  function handleWorkerMessage(result) {
    if (!result || result.error) {
      if (result && result.key === activePositionKey) {
        loading = false;
        render();
      }
      return;
    }

    if (result.mode === 'game_review_progress') {
      if (result.key === gameReviewKey) {
        gameReviewProgress = { done: result.done || 0, total: result.total || 0 };
        render();
      }
      return;
    }

    if (result.mode === 'game_review') {
      if (result.key === gameReviewKey) {
        gameReviewLoading = false;
        gameReview = result;
        render();
        renderOverlay();
      }
      return;
    }

    if (result.key && Number.isFinite(result.whiteScore)) {
      preMoveEvalCache.set(result.key, {
        whiteScore: result.whiteScore,
        bestMove: result.bestMove || null,
        candidates: result.candidates || [],
        fen: result.fen
      });
      if (preMoveEvalCache.size > 40) {
        const firstKey = preMoveEvalCache.keys().next().value;
        preMoveEvalCache.delete(firstKey);
      }
    }

    if (result.mode === 'position' && result.key === activePositionKey) {
      loading = false;
      lastAnalysis = result;
      if (lastReview && lastReview.pendingAfterKey === result.key) {
        finalizeReview(result);
      }
      render();
      renderOverlay();
    } else if (result.mode === 'review' && lastReview && lastReview.pendingAfterKey === result.key) {
      finalizeReview(result);
      render();
    }
  }

  function finalizeReview(afterResult) {
    if (!lastReview || !Number.isFinite(afterResult.whiteScore)) return;
    const playerSide = lastReview.color === 'b' ? -1 : 1;
    const playedSameAsBest = lastReview.bestUci && lastReview.uci === lastReview.bestUci;
    const beforePlayer = lastReview.beforeWhite * playerSide;
    const afterPlayer = afterResult.whiteScore * playerSide;
    const lossCp = playedSameAsBest ? 0 : Math.max(0, Math.round(beforePlayer - afterPlayer));
    const { grade, label } = gradeMoveLoss(lossCp);

    lastReview.afterPlayer = afterPlayer;
    lastReview.lossCp = lossCp;
    lastReview.grade = grade;
    lastReview.label = label;
    lastReview.pendingAfterKey = null;

    if (playedSameAsBest || grade === 'best') {
      lastReview.summary = 'Right on target — that move matches what the position called for.';
    } else if (grade === 'good') {
      lastReview.summary = 'Reasonable choice — keeps your pieces working together.';
    } else if (grade === 'inaccuracy') {
      lastReview.summary = 'Slight slip — check whether a more active or safer move kept stronger pressure.';
    } else if (grade === 'mistake') {
      lastReview.summary = 'That missed an opportunity or loosened a key square — pause to scan opponent replies next round.';
    } else {
      lastReview.summary = 'Big tactical swing — check what your opponent can threaten right away before moving.';
    }
  }

  function currentKey() {
    if (typeof sfEvalPositionKey === 'function') return sfEvalPositionKey();
    return `${game.fen()}|${(game.historyStack || []).length}`;
  }

  function requestAnalysis(force = false) {
    if (!enabled || typeof game === 'undefined') return;
    const w = ensureWorker();
    if (!w) return;
    const key = currentKey();
    if (!force && key === activePositionKey && (loading || lastAnalysis?.key === key)) {
      render();
      renderOverlay();
      return;
    }
    activePositionKey = key;
    hintLevel = 0;
    activeDemo = null;
    hoveredRing = null;

    const cached = preMoveEvalCache.get(key);
    if (cached && !force && lastAnalysis?.key === key) {
      loading = false;
      render();
      renderOverlay();
      return;
    }

    loading = true;
    render();
    try {
      w.postMessage(buildPayload(game, key, 'position'));
    } catch (_err) {
      loading = false;
      render();
    }
  }

  function onBeforeHumanMove() {
    if (!enabled) return null;
    const key = currentKey();
    const cached = lastAnalysis?.key === key ? lastAnalysis : preMoveEvalCache.get(key);
    if (!cached || !Number.isFinite(cached.whiteScore)) return null;
    return {
      key,
      whiteScore: cached.whiteScore,
      bestMove: cached.bestMove || null
    };
  }

  function onAfterHumanMove(playedMove, preSnapshot, color) {
    if (!enabled || !playedMove) return;
    const afterKey = currentKey();
    showMissedMove = false;
    hintLevel = 0;
    if (preSnapshot && Number.isFinite(preSnapshot.whiteScore)) {
      lastReview = {
        san: playedMove.san,
        uci: `${playedMove.from}${playedMove.to}${playedMove.promotion || ''}`,
        color,
        beforeWhite: preSnapshot.whiteScore,
        betterSan: preSnapshot.bestMove ? preSnapshot.bestMove.san : null,
        betterPiece: preSnapshot.bestMove ? preSnapshot.bestMove.piece : null,
        bestUci: preSnapshot.bestMove ? preSnapshot.bestMove.uci : null,
        grade: 'pending',
        label: 'Checking…',
        lossCp: 0,
        summary: 'Checking how that shaped the position…',
        pendingAfterKey: afterKey
      };
    } else {
      lastReview = null;
    }
    requestAnalysis(true);
  }

  function isGameFinished() {
    if (typeof stonefishUiGameEnded !== 'undefined' && stonefishUiGameEnded) return true;
    if (typeof sfResigned !== 'undefined' && sfResigned) return true;
    if (typeof game !== 'undefined' && typeof game.game_over === 'function') {
      try { return Boolean(game.game_over()); } catch (_err) { return false; }
    }
    return false;
  }

  function requestGameReview(outcomeOverride = null) {
    if (typeof watchMode !== 'undefined' && watchMode) return;
    if (typeof sfMoveLog === 'undefined' || !sfMoveLog.length) return;
    const w = ensureWorker();
    if (!w) return;

    const outcome = outcomeOverride || lastOutcome || (typeof sfDescribeGameOutcome === 'function'
      ? sfDescribeGameOutcome()
      : { reason: 'finished', winner: 'draw', resultLabel: 'Game complete' });
    lastOutcome = outcome;

    const key = `review:${sfMoveLog.length}:${game.fen()}:${outcome.reason}`;
    if (gameReview && gameReview.key === key) {
      render();
      return;
    }
    gameReviewKey = key;
    gameReviewLoading = true;
    gameReviewProgress = { done: 0, total: sfMoveLog.length };
    expandedMoments = new Set();
    showAllReviewMoves = false;
    loading = false;
    render();
    clearOverlay();

    try {
      w.postMessage({
        requestId: ++requestCounter,
        key,
        mode: 'game_review',
        initialFen: (typeof game !== 'undefined' && game.initialFen) || 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
        moves: sfMoveLog.map(m => ({
          san: m.san,
          from: m.from || null,
          to: m.to || null,
          promotion: m.promotion || null,
          color: m.color,
          number: m.number
        })),
        playerColor: getPlayerColor(),
        resultLabel: outcome.resultLabel,
        reason: outcome.reason,
        winner: outcome.winner
      });
    } catch (_err) {
      gameReviewLoading = false;
      render();
    }
  }

  function onGameEnded(outcome) {
    if (typeof watchMode !== 'undefined' && watchMode) return;
    lastOutcome = outcome || null;
    if (!enabled) {
      render();
      return;
    }
    if (typeof sfSetConsoleTab === 'function') {
      sfSetConsoleTab('coach');
    }
    requestGameReview(outcome);
  }

  function onPositionChanged(options = {}) {
    hintLevel = 0;
    activeDemo = null;
    hoveredRing = null;
    if (options.resetReview) {
      lastReview = null;
      lastAnalysis = null;
      showMissedMove = false;
      gameReview = null;
      gameReviewLoading = false;
      gameReviewProgress = { done: 0, total: 0 };
      gameReviewKey = '';
      lastOutcome = null;
      expandedMoments = new Set();
      showAllReviewMoves = false;
      preMoveEvalCache.clear();
    }
    if (!enabled) {
      clearOverlay();
      return;
    }
    if (isGameFinished() && !(typeof watchMode !== 'undefined' && watchMode) && typeof sfMoveLog !== 'undefined' && sfMoveLog.length) {
      if (!gameReview && !gameReviewLoading) {
        requestGameReview(lastOutcome);
      } else {
        render();
      }
      return;
    }
    requestAnalysis(Boolean(options.force));
  }

  function setEnabled(next, userInitiated = false) {
    enabled = Boolean(next);
    try { globalScope.localStorage?.setItem(STORAGE_KEY_ENABLED, enabled ? 'on' : 'off'); } catch (_err) {}
    syncToggleUI();
    if (enabled) {
      hintLevel = 0;
      if (userInitiated && typeof sfSetConsoleTab === 'function') {
        sfSetConsoleTab('coach');
      }
      if (isGameFinished() && !(typeof watchMode !== 'undefined' && watchMode) && typeof sfMoveLog !== 'undefined' && sfMoveLog.length) {
        requestGameReview(lastOutcome);
      } else {
        requestAnalysis(true);
      }
    } else {
      hintLevel = 0;
      hoveredRing = null;
      clearOverlay();
      render();
    }
  }

  function syncToggleUI() {
    const { toggleBtn } = getRefs();
    if (!toggleBtn) return;
    toggleBtn.setAttribute('aria-pressed', String(enabled));
    toggleBtn.textContent = enabled ? 'Coach On' : 'Coach Mode';
    toggleBtn.classList.toggle('is-active', enabled);
  }

  function squareCenter(alg) {
    if (!alg || alg.length < 2) return null;
    const file = alg.charCodeAt(0) - 97;
    const rank = Number(alg[1]) - 1;
    if (file < 0 || file > 7 || rank < 0 || rank > 7) return null;
    const orientation = getBoardOrientation();
    const col = orientation === 'w' ? file : 7 - file;
    const row = orientation === 'w' ? 7 - rank : rank;
    return { x: (col + 0.5) * 12.5, y: (row + 0.5) * 12.5, left: col * 12.5, top: row * 12.5 };
  }

  function clearOverlay() {
    const { overlay } = getRefs();
    if (overlay) overlay.innerHTML = '';
  }

  function ringSvg(square, kind) {
    const c = squareCenter(square);
    if (!c) return '';
    return `<rect class="coach-ring coach-ring-${kind}" x="${(c.left + 0.9).toFixed(2)}" y="${(c.top + 0.9).toFixed(2)}" width="10.7" height="10.7" rx="1.6" />`;
  }

  function arrowSvgElement(fromAlg, toAlg, kind, stepNum = null, isDim = false) {
    const a = squareCenter(fromAlg);
    const b = squareCenter(toAlg);
    if (!a || !b) return '';
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy);
    if (len < 1) return '';
    const ux = dx / len;
    const uy = dy / len;
    const sx = a.x + ux * 2.2;
    const sy = a.y + uy * 2.2;
    const ex = b.x - ux * 3.1;
    const ey = b.y - uy * 3.1;
    const lineClass = `coach-arrow coach-arrow-${kind}${isDim ? ' is-dim' : ''}`;
    let out = `<line class="${lineClass}" x1="${sx.toFixed(2)}" y1="${sy.toFixed(2)}" x2="${ex.toFixed(2)}" y2="${ey.toFixed(2)}" marker-end="url(#coach-head-${kind})" />`;
    if (stepNum !== null) {
      const bx = a.x + ux * Math.min(len * 0.48, len - 4.2);
      const by = a.y + uy * Math.min(len * 0.48, len - 4.2);
      out += `<g class="coach-step-badge coach-step-${kind}${isDim ? ' is-dim' : ''}">
        <circle cx="${bx.toFixed(2)}" cy="${by.toFixed(2)}" r="2.7" />
        <text x="${bx.toFixed(2)}" y="${(by + 0.95).toFixed(2)}" text-anchor="middle">${stepNum}</text>
      </g>`;
    }
    return out;
  }

  function renderOverlay() {
    const { overlay } = getRefs();
    if (!overlay) return;
    if (!enabled) {
      overlay.innerHTML = '';
      return;
    }

    const shapes = [];
    const neededHeads = new Set();
    const data = lastAnalysis;
    const isFresh = data && data.key === currentKey();
    const isWatch = typeof watchMode !== 'undefined' && watchMode;
    const canShowHint = isFresh && data.bestMove && (data.isPlayersTurn || isWatch);

    // Subtle square ring on hover of a Watch Out / Goal item (never gives away a move!)
    if (hoveredRing && hoveredRing.square) {
      shapes.push(ringSvg(hoveredRing.square, hoveredRing.kind || 'danger'));
    }

    // Active "Show me" step-by-step tactical demonstration
    if (isFresh && activeDemo && Array.isArray(activeDemo.steps) && activeDemo.steps.length) {
      const isThreatDemo = activeDemo.kind === 'threat';
      const focused = Number.isInteger(activeDemo.activeStep) ? activeDemo.activeStep : -1;
      const stepsToDraw = activeDemo.steps.slice(0, 6);

      // Draw non-focused arrows first so the highlighted step sits crisply on top
      const order = stepsToDraw.map((_, i) => i).sort((a, b) => (a === focused ? 1 : b === focused ? -1 : a - b));
      for (const idx of order) {
        const s = stepsToDraw[idx];
        if (!s || !s.from || !s.to) continue;
        const playerColor = getPlayerColor();
        const isOwnMove = s.color === playerColor;
        const kind = isThreatDemo
          ? (idx === 0 || !isOwnMove ? 'threat' : 'seq')
          : (idx === 0 ? 'best' : (isOwnMove ? 'best' : 'threat'));
        const isDim = focused >= 0 && idx !== focused;
        neededHeads.add(kind);
        if (idx === focused) {
          shapes.push(ringSvg(s.from, kind === 'threat' ? 'danger' : 'hint'));
        }
        shapes.push(arrowSvgElement(s.from, s.to, kind, idx + 1, isDim));
      }
    } else if (canShowHint && hintLevel === 2 && data.bestMove.from) {
      // Progressive opt-in hint overlays ONLY when the player explicitly asks
      shapes.push(ringSvg(data.bestMove.from, 'hint'));
    } else if (canShowHint && hintLevel >= 3 && data.bestMove.from && data.bestMove.to) {
      neededHeads.add('best');
      shapes.push(arrowSvgElement(data.bestMove.from, data.bestMove.to, 'best'));
    }

    if (!shapes.length) {
      overlay.innerHTML = '';
      return;
    }

    const headDefs = [...neededHeads].map(kind => `
      <marker id="coach-head-${kind}" markerWidth="4.2" markerHeight="4.2" refX="2.1" refY="2.1" orient="auto">
        <polygon points="0 0, 4.2 2.1, 0 4.2" class="coach-head-${kind}" />
      </marker>`).join('');
    const defs = headDefs ? `<defs>${headDefs}</defs>` : '';

    overlay.innerHTML = defs + shapes.join('');
  }

  function describePieceNudge(move) {
    if (!move) return 'Focus on your most flexible piece.';
    const name = PIECE_NAME[move.piece] || 'piece';
    if (move.isCastle) return 'Think about moving your king to safety (castling).';
    if (move.givesCheck) return `Look at a check from one of your ${name}s.`;
    if (move.captured) return `One of your ${name}s has a strong capture to calculate.`;
    return `Take a closer look at what your ${name} can do this turn.`;
  }

  function describeFoundTactic(motif) {
    if (!motif) return 'Strongest move in a sharp spot.';
    const pname = t => PIECE_NAME[t] || 'piece';
    switch (motif.type) {
      case 'mate': return motif.mateIn === 1 ? 'Checkmate!' : `Forced mate in ${motif.mateIn}.`;
      case 'double_check': return `Found a devastating double check.`;
      case 'fork': return `Landed a ${pname(motif.attacker)} fork on their ${pname(motif.targets[0])} and ${pname(motif.targets[1])}.`;
      case 'pin': return motif.absolute ? `Clamped an absolute pin onto their ${pname(motif.pinned)}.` : `Set up a strong pin against their ${pname(motif.pinned)}.`;
      case 'skewer': return `Skewered their ${pname(motif.front)} to expose the ${pname(motif.behind)}.`;
      case 'discovered': return motif.isCheck ? 'Unleashed a discovered check.' : `Unleashed a discovered attack on their ${pname(motif.target)}.`;
      case 'trapped': return `Trapped their ${pname(motif.piece)}.`;
      case 'win_material': return motif.exchangeOnly ? 'Won the exchange.' : `Won their ${pname(motif.piece)}.`;
      case 'promotion': return 'Promoted your pawn.';
      default: return 'Sharpest move on the board.';
    }
  }

  function describeMissedTactic(motif) {
    if (!motif) return null;
    const pname = t => PIECE_NAME[t] || 'piece';
    switch (motif.type) {
      case 'mate': return motif.mateIn === 1 ? 'Missed a checkmate in 1.' : `Missed a forced mate in ${motif.mateIn}.`;
      case 'double_check': return 'Missed a double check.';
      case 'fork': return `Missed a fork on their ${pname(motif.targets[0])} and ${pname(motif.targets[1])}.`;
      case 'pin': return motif.absolute ? `Missed an absolute pin on their ${pname(motif.pinned)}.` : `Missed a strong pin against their ${pname(motif.pinned)}.`;
      case 'skewer': return `Missed a skewer through their ${pname(motif.front)}.`;
      case 'discovered': return motif.isCheck ? 'Missed a discovered check.' : `Missed a discovered attack on their ${pname(motif.target)}.`;
      case 'trapped': return `Missed a chance to trap their ${pname(motif.piece)}.`;
      case 'win_material': return motif.exchangeOnly ? 'Missed winning the exchange.' : `Missed winning their ${pname(motif.piece)}.`;
      case 'promotion': return 'Missed promoting your pawn.';
      default: return null;
    }
  }

  function describeAllowedTactic(motif) {
    if (!motif) return null;
    const pname = t => PIECE_NAME[t] || 'piece';
    switch (motif.type) {
      case 'mate': return motif.mateIn === 1 ? 'Allowed checkmate in 1.' : `Allowed a forced mate in ${motif.mateIn}.`;
      case 'double_check': return 'Allowed a double check.';
      case 'fork': return `Allowed a fork on your ${pname(motif.targets[0])} and ${pname(motif.targets[1])}.`;
      case 'pin': return motif.absolute ? `Walked into an absolute pin on your ${pname(motif.pinned)}.` : `Allowed a pin on your ${pname(motif.pinned)}.`;
      case 'skewer': return `Allowed a skewer through your ${pname(motif.front)}.`;
      case 'discovered': return motif.isCheck ? 'Allowed a discovered check.' : `Allowed a discovered attack on your ${pname(motif.target)}.`;
      case 'trapped': return `Got your ${pname(motif.piece)} trapped.`;
      case 'win_material': return motif.exchangeOnly ? 'Lost the exchange.' : `Allowed them to win your ${pname(motif.piece)}.`;
      default: return null;
    }
  }

  function describeMomentHeadline(moment) {
    if (moment.kind === 'best') return describeFoundTactic(moment.foundMotif);
    const allowed = describeAllowedTactic(moment.allowedMotif);
    const missed = describeMissedTactic(moment.missedMotif);
    if (allowed && missed) return `${missed} ${allowed}`;
    if (allowed) return allowed;
    if (missed) return missed;
    if (moment.grade === 'blunder') return 'Major swing — lost decisive control here.';
    if (moment.grade === 'mistake') return 'Gave up meaningful ground on this turn.';
    return 'A sharper reply kept more pressure.';
  }

  function buildEvalChartSvg(evalSeries, keyMoments, playerColor) {
    if (!Array.isArray(evalSeries) || evalSeries.length < 2) return '';
    const W = 280;
    const H = 68;
    const padX = 4;
    const padY = 6;
    const innerW = W - padX * 2;
    const innerH = H - padY * 2;
    const maxCp = 700;
    const pSign = playerColor === 'b' ? -1 : 1;
    const n = evalSeries.length - 1;

    const xOf = ply => padX + (ply / Math.max(1, n)) * innerW;
    const yOf = cp => {
      const clamped = Math.max(-maxCp, Math.min(maxCp, cp * pSign));
      const norm = (clamped + maxCp) / (2 * maxCp);
      return padY + (1 - norm) * innerH;
    };

    const points = evalSeries.map(pt => `${xOf(pt.ply).toFixed(1)},${yOf(pt.displayCp).toFixed(1)}`);
    const midY = yOf(0).toFixed(1);
    const areaPath = `M ${xOf(0).toFixed(1)},${midY} L ${points.join(' L ')} L ${xOf(n).toFixed(1)},${midY} Z`;
    const linePath = `M ${points.join(' L ')}`;

    const dots = (keyMoments || []).map(m => {
      const pt = evalSeries[m.ply];
      if (!pt) return '';
      const cls = m.kind === 'best' ? 'is-best' : (m.kind === 'inaccuracy' ? 'is-inaccuracy' : 'is-bad');
      const tip = `${m.moveNumber}.${m.color === 'b' ? '..' : ''} ${m.san} (${m.label})`;
      return `<circle class="coach-chart-dot ${cls}" cx="${xOf(m.ply).toFixed(1)}" cy="${yOf(pt.displayCp).toFixed(1)}" r="3.2"><title>${escapeHtml(tip)}</title></circle>`;
    }).join('');

    return `
      <div class="coach-eval-chart-wrap">
        <div class="coach-chart-head">
          <span class="coach-block-label">Momentum (your POV)</span>
          <span class="coach-chart-scale">↑ Ahead · ↓ Behind</span>
        </div>
        <svg class="coach-eval-chart" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="Evaluation over the game">
          <line class="coach-chart-zero" x1="${padX}" y1="${midY}" x2="${W - padX}" y2="${midY}" />
          <path class="coach-chart-area" d="${areaPath}" />
          <path class="coach-chart-line" d="${linePath}" />
          ${dots}
        </svg>
      </div>`;
  }

  function renderGameReviewView(content, opening, playerColor) {
    if (gameReviewLoading) {
      const pct = gameReviewProgress.total
        ? Math.min(100, Math.round((gameReviewProgress.done / gameReviewProgress.total) * 100))
        : 0;
      content.innerHTML = `
        <div class="coach-head">
          <div class="coach-meta">
            <span class="coach-engine-tag">Stonefish_v6.6 Review</span>
            <span class="coach-phase">${escapeHtml(lastOutcome?.resultLabel || 'Game complete')}</span>
          </div>
          <span class="coach-eval-badge">Reviewing…</span>
        </div>
        <p class="coach-headline">Checking every move for turning points…</p>
        <div class="coach-progress" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100">
          <div class="coach-progress-bar" style="width:${pct}%"></div>
        </div>
        <p class="helper-text">Analyzed ${gameReviewProgress.done} of ${gameReviewProgress.total} plies with Stonefish_v6.6.</p>`;
      return;
    }

    const r = gameReview;
    if (!r || r.error) {
      content.innerHTML = `
        <div class="coach-empty">
          <p class="coach-empty-title">${escapeHtml(lastOutcome?.resultLabel || 'Game complete')}</p>
          <p class="helper-text">${escapeHtml(r?.error || 'Could not generate a review for this game.')}</p>
          <button id="coach-retry-review" class="secondary-button compact coach-inline-cta" type="button">Try again</button>
        </div>`;
      const retry = document.getElementById('coach-retry-review');
      if (retry) retry.addEventListener('click', () => requestGameReview(lastOutcome));
      return;
    }

    const tone = r.winner === 'player' ? 'winning' : (r.winner === 'opponent' ? 'critical' : 'equal');
    const badgeText = r.winner === 'player' ? 'Victory' : (r.winner === 'opponent' ? 'Loss' : 'Draw');
    const counts = r.counts || {};
    const playerMoves = (r.moves || []).filter(m => m.isPlayer);
    const phaseLabel = opening ? `${opening.eco} · ${opening.name}` : `${r.totalMoves} moves played`;

    let html = `
      <div class="coach-head">
        <div class="coach-meta">
          <span class="coach-engine-tag">Stonefish_v6.6 · Game Review</span>
          <span class="coach-phase">${escapeHtml(phaseLabel)}</span>
        </div>
        <span class="coach-eval-badge tone-${tone}">${escapeHtml(badgeText)}</span>
      </div>

      <div class="coach-block coach-review-summary">
        <p class="coach-headline">${escapeHtml(r.resultLabel)}</p>
        <div class="coach-accuracy-row">
          <div class="coach-acc-main">
            <span class="coach-acc-value">${r.playerAccuracy}%</span>
            <span class="coach-acc-label">Your accuracy</span>
          </div>
          <div class="coach-grade-counts" aria-label="Move quality summary">
            <span class="coach-count is-best"><strong>${counts.best || 0}</strong> best</span>
            <span class="coach-count is-good"><strong>${counts.good || 0}</strong> good</span>
            <span class="coach-count is-inacc"><strong>${counts.inaccuracy || 0}</strong> slip</span>
            <span class="coach-count is-mistake"><strong>${counts.mistake || 0}</strong> miss</span>
            <span class="coach-count is-blunder"><strong>${counts.blunder || 0}</strong> blunder</span>
          </div>
        </div>
      </div>

      ${buildEvalChartSvg(r.evalSeries, r.keyMoments, playerColor)}

      <div class="coach-list-section">
        <span class="coach-block-label">Key takeaways</span>
        <ul class="coach-list">
          ${(r.takeaways || []).map(t => `<li class="coach-list-item is-goal"><span>${escapeHtml(t)}</span></li>`).join('')}
        </ul>
      </div>`;

    if (r.keyMoments && r.keyMoments.length) {
      html += `
        <div class="coach-list-section">
          <span class="coach-block-label">Turning points</span>
          <ul class="coach-list">
            ${r.keyMoments.map(m => {
              const keyId = `m-${m.ply}`;
              const expanded = expandedMoments.has(keyId);
              const isBest = m.kind === 'best';
              const moveLabel = `${m.moveNumber}.${m.color === 'b' ? '..' : ''} ${m.san}`;
              const canReveal = !isBest && m.bestSan && m.bestSan !== m.san;
              return `
                <li class="coach-list-item ${isBest ? 'is-goal' : 'is-warning'}">
                  <div class="coach-moment-top">
                    <strong>${escapeHtml(moveLabel)}</strong>
                    <span class="coach-grade grade-${escapeHtml(m.grade)}">${escapeHtml(isBest ? 'Best Find' : m.label)}</span>
                  </div>
                  <span>${escapeHtml(describeMomentHeadline(m))}</span>
                  ${canReveal ? (expanded
                    ? `<span class="coach-peek-text">Stronger idea: <strong>${escapeHtml(m.bestSan)}</strong></span>`
                    : `<button type="button" class="coach-link-btn" data-toggle-moment="${escapeHtml(keyId)}">See better move</button>`) : ''}
                </li>`;
            }).join('')}
          </ul>
        </div>`;
    }

    if (playerMoves.length) {
      html += `
        <div class="coach-review-footer">
          <button type="button" id="coach-toggle-all-moves" class="coach-link-btn">
            ${showAllReviewMoves ? 'Hide move-by-move list' : `Show all ${playerMoves.length} of your moves`}
          </button>
          <button type="button" id="coach-review-new-game" class="secondary-button compact">New Match</button>
        </div>`;
      if (showAllReviewMoves) {
        html += `
          <div class="coach-move-table" role="list">
            ${playerMoves.map(m => `
              <div class="coach-move-row" role="listitem">
                <span class="coach-move-num">${m.moveNumber}.${m.color === 'b' ? '..' : ''}</span>
                <span class="coach-move-san">${escapeHtml(m.san)}</span>
                <span class="coach-grade grade-${escapeHtml(m.grade)}">${escapeHtml(m.label)}</span>
                <span class="coach-move-best">${m.grade !== 'best' && m.bestSan && m.bestSan !== m.san ? `best: ${escapeHtml(m.bestSan)}` : `${m.accuracy}%`}</span>
              </div>`).join('')}
          </div>`;
      }
    }

    content.innerHTML = html;

    content.querySelectorAll('[data-toggle-moment]').forEach(btn => {
      btn.addEventListener('click', () => {
        expandedMoments.add(btn.dataset.toggleMoment);
        render();
      });
    });

    const allToggle = document.getElementById('coach-toggle-all-moves');
    if (allToggle) {
      allToggle.addEventListener('click', () => {
        showAllReviewMoves = !showAllReviewMoves;
        render();
      });
    }

    const newGameBtn = document.getElementById('coach-review-new-game');
    if (newGameBtn) {
      newGameBtn.addEventListener('click', () => {
        if (typeof resetGame === 'function') resetGame();
      });
    }
  }

  function render() {
    const { content } = getRefs();
    if (!content) return;

    const isWatch = typeof watchMode !== 'undefined' && watchMode;
    const finished = !isWatch && isGameFinished() && typeof sfMoveLog !== 'undefined' && sfMoveLog.length > 0;

    if (!enabled) {
      content.innerHTML = `
        <div class="coach-empty">
          <p class="coach-empty-title">${finished ? 'Game finished — want a full review?' : 'A quiet mentor beside your shoulder.'}</p>
          <p class="helper-text">${finished
            ? 'Turn on <strong>Stonefish_v6.6 Coach</strong> to grade every move, graph the momentum, and pinpoint turning points.'
            : 'Turn on <strong>Coach Mode</strong> in the toolbar above. Instead of giving away moves, <strong>Stonefish_v6.6</strong> helps you know what to look for, what to watch out for, and reviews your game when you finish.'}</p>
          <button id="coach-enable-inline" class="new-game-button coach-inline-cta" type="button">${finished ? 'Review This Game' : 'Turn On Coach Mode'}</button>
        </div>`;
      const btn = document.getElementById('coach-enable-inline');
      if (btn) btn.addEventListener('click', () => setEnabled(true, true));
      return;
    }

    const playerColor = getPlayerColor();
    const perspectiveColor = isWatch ? 'w' : playerColor;
    const opening = detectOpening(typeof sfMoveLog !== 'undefined' ? sfMoveLog : []);
    const phase = computeBoardPhase(game);
    const features = analyzeBoardFeatures(game, perspectiveColor);

    if (finished && (gameReviewLoading || gameReview)) {
      renderGameReviewView(content, opening, playerColor);
      return;
    }

    const key = currentKey();
    const fresh = lastAnalysis && lastAnalysis.key === key ? lastAnalysis : null;

    if (loading && !fresh) {
      content.innerHTML = `
        <div class="coach-head">
          <div class="coach-meta">
            <span class="coach-engine-tag">Stonefish_v6.6 Coach</span>
            <span class="coach-phase">${escapeHtml(opening ? opening.name : phase.charAt(0).toUpperCase() + phase.slice(1))}</span>
          </div>
          <span class="coach-eval-badge">Reading…</span>
        </div>
        <p class="coach-headline">Checking threats and key ideas…</p>
        <p class="helper-text">${escapeHtml(opening ? (perspectiveColor === 'w' ? opening.whitePlan : opening.blackPlan) : 'Ask yourself: what changed on the last move, and which pieces are still asleep?')}</p>`;
      return;
    }

    if (workerFailed) {
      content.innerHTML = `
        <div class="coach-empty">
          <p class="coach-empty-title">Coach worker unavailable</p>
          <p class="helper-text">Reload the page to restart the Stonefish_v6.6 coach.</p>
        </div>`;
      return;
    }

    const data = fresh || lastAnalysis;
    if (!data) {
      content.innerHTML = `<p class="helper-text">Waiting for a position to analyze…</p>`;
      return;
    }

    const playerCp = Number.isFinite(data.whiteScore)
      ? data.whiteScore * (perspectiveColor === 'b' ? -1 : 1)
      : 0;
    const assessment = classifyAssessment(playerCp);
    const isPlayersTurn = isWatch || data.rootSide === (perspectiveColor === 'b' ? -1 : 1);
    const phaseLabel = opening
      ? `${opening.eco} · ${opening.name}`
      : `${phase.charAt(0).toUpperCase() + phase.slice(1)}`;

    let html = `
      <div class="coach-head">
        <div class="coach-meta">
          <span class="coach-engine-tag">Stonefish_v6.6${isWatch ? ' · White POV' : ''}</span>
          <span class="coach-phase">${escapeHtml(phaseLabel)}</span>
        </div>
        <span class="coach-eval-badge tone-${assessment.tone}">${escapeHtml(assessment.badge)}</span>
      </div>`;

    if (data.terminal === 'checkmate') {
      const playerLost = data.rootSide === (perspectiveColor === 'b' ? -1 : 1);
      html += `
        <div class="coach-block coach-strategy">
          <p class="coach-headline">${playerLost ? 'Checkmate.' : 'Checkmate — nice finish.'}</p>
          <p class="coach-copy">${playerLost ? 'Every loss leaves one big lesson. Review this game to spot the turning points.' : 'Great eye finding the closing sequence!'}</p>
          ${finished ? '<button type="button" id="coach-start-review" class="secondary-button compact coach-inline-cta">Review Game</button>' : ''}
        </div>`;
    } else if (data.terminal === 'draw') {
      html += `
        <div class="coach-block coach-strategy">
          <p class="coach-headline">Game drawn.</p>
          <p class="coach-copy">Hard-fought game against ${escapeHtml(typeof models !== 'undefined' && models[selectedModel] ? models[selectedModel].name : 'Stonefish')}.</p>
          ${finished ? '<button type="button" id="coach-start-review" class="secondary-button compact coach-inline-cta">Review Game</button>' : ''}
        </div>`;
    } else {
      html += `
        <div class="coach-block coach-strategy">
          <p class="coach-headline">${escapeHtml(assessment.headline)}</p>
        </div>`;

      if (isPlayersTurn) {
        const goals = buildGoals({ data, playerCp, phase, opening, features, perspectiveColor });
        const warnings = buildWatchOuts({ data, playerCp, phase, features, perspectiveColor });
        const demoRegistry = new Map();

        const renderCoachCard = (item, id, itemClass) => {
          const hasDemo = item.demo && Array.isArray(item.demo.steps) && item.demo.steps.length > 0;
          if (hasDemo) demoRegistry.set(id, item.demo);
          const isOpen = hasDemo && activeDemo && activeDemo.id === id;
          const isThreatDemo = hasDemo && item.demo.kind === 'threat';
          let demoHtml = '';
          if (isOpen) {
            const steps = activeDemo.steps;
            const activeIdx = Number.isInteger(activeDemo.activeStep) ? activeDemo.activeStep : 0;
            const caption = activeIdx === -1
              ? 'Showing the full sequence — click any numbered move to focus it.'
              : describeDemoStep(steps[activeIdx], activeIdx, perspectiveColor, isThreatDemo);
            demoHtml = `
              <div class="coach-demo-box">
                <div class="coach-demo-steps">
                  ${steps.map((s, idx) => `
                    <button type="button" class="coach-demo-step${idx === activeIdx ? ' is-active' : ''}${s.color === perspectiveColor ? ' is-own' : ' is-opp'}" data-demo-step="${idx}">
                      <span class="coach-demo-num">${idx + 1}</span>${escapeHtml(s.san)}
                    </button>`).join('')}
                </div>
                <p class="coach-demo-caption">${escapeHtml(caption)}</p>
                <div class="coach-demo-nav">
                  ${steps.length > 1 ? `<button type="button" class="coach-link-btn" data-demo-next="1">Next step →</button>` : '<span></span>'}
                  <button type="button" class="coach-link-btn" data-demo-all="1">${activeDemo.activeStep === -1 ? 'Focus step 1' : 'Show all arrows'}</button>
                </div>
              </div>`;
          }
          return `
            <li class="coach-list-item ${itemClass}"${item.ring ? ` data-ring-square="${escapeHtml(item.ring.square)}" data-ring-kind="${escapeHtml(item.ring.kind)}"` : ''}>
              <div class="coach-item-head">
                <strong>${escapeHtml(item.title)}</strong>
                ${hasDemo ? `<button type="button" class="coach-show-btn${isOpen ? ' is-open' : ''}" data-show-demo="${escapeHtml(id)}">${isOpen ? 'Hide' : 'Show me'}</button>` : ''}
              </div>
              <span>${escapeHtml(item.detail)}</span>
              ${demoHtml}
            </li>`;
        };

        html += `
          <div class="coach-list-section">
            <span class="coach-block-label">What to look for</span>
            <ul class="coach-list">
              ${goals.map((g, i) => renderCoachCard(g, `goal-${i}`, 'is-goal')).join('')}
            </ul>
          </div>`;

        html += `
          <div class="coach-list-section">
            <span class="coach-block-label">What to watch out for</span>
            <ul class="coach-list">
              ${warnings.map((w, i) => renderCoachCard(w, `warn-${i}`, 'is-warning')).join('')}
            </ul>
          </div>`;

        // Stash for event binding right after content.innerHTML
        render._demoRegistry = demoRegistry;
      } else {
        render._demoRegistry = null;
        html += `<p class="helper-text coach-waiting">${escapeHtml(loading ? 'Reading your opponent’s turn…' : 'Waiting for your opponent’s move — I’ll scan for new threats once they play.')}</p>`;
      }
    }

    if (lastReview && !isWatch) {
      const canPeekMissed = lastReview.betterSan && ['inaccuracy', 'mistake', 'blunder'].includes(lastReview.grade);
      html += `
        <div class="coach-block coach-review grade-${escapeHtml(lastReview.grade)}">
          <div class="coach-review-head">
            <span class="coach-block-label">Your last move · <strong>${escapeHtml(lastReview.san)}</strong></span>
            <span class="coach-grade grade-${escapeHtml(lastReview.grade)}">${escapeHtml(lastReview.label)}</span>
          </div>
          <p class="coach-copy">${escapeHtml(lastReview.summary)}</p>
          ${canPeekMissed ? (showMissedMove
            ? `<p class="coach-peek-text">A sharper idea was <strong>${escapeHtml(lastReview.betterSan)}</strong>.</p>`
            : `<button type="button" id="coach-peek-missed" class="coach-link-btn">Peek at what I missed</button>`) : ''}
        </div>`;
    }

    // Optional progressive hint ladder — never spoils anything unless clicked
    if (!data.terminal && isPlayersTurn && data.bestMove) {
      html += `<div class="coach-hints">`;
      if (hintLevel === 0) {
        html += `<button type="button" id="coach-hint-next" class="secondary-button compact coach-hint-btn">Need a nudge?</button>`;
      } else if (hintLevel === 1) {
        html += `
          <p class="coach-hint-text"><strong>Nudge:</strong> ${escapeHtml(describePieceNudge(data.bestMove))}</p>
          <div class="coach-hint-actions">
            <button type="button" id="coach-hint-next" class="secondary-button compact coach-hint-btn">Highlight piece</button>
            <button type="button" id="coach-hint-reset" class="coach-link-btn">Hide</button>
          </div>`;
      } else if (hintLevel === 2) {
        html += `
          <p class="coach-hint-text"><strong>Piece highlighted:</strong> Check legal moves from <code>${escapeHtml(data.bestMove.from)}</code>.</p>
          <div class="coach-hint-actions">
            <button type="button" id="coach-hint-next" class="secondary-button compact coach-hint-btn">Reveal move</button>
            <button type="button" id="coach-hint-reset" class="coach-link-btn">Hide</button>
          </div>`;
      } else {
        html += `
          <p class="coach-hint-text"><strong>Move revealed:</strong> <code>${escapeHtml(data.bestMove.san)}</code></p>
          <div class="coach-hint-actions">
            <button type="button" id="coach-hint-reset" class="coach-link-btn">Hide hint</button>
          </div>`;
      }
      html += `</div>`;
    }

    if (loading && fresh) {
      html += `<p class="coach-updating">Updating read…</p>`;
    }

    content.innerHTML = html;

    // Hover a Watch Out or Goal item to gently highlight that square on the board
    content.querySelectorAll('[data-ring-square]').forEach(node => {
      node.addEventListener('mouseenter', () => {
        hoveredRing = {
          square: node.dataset.ringSquare,
          kind: node.dataset.ringKind || 'danger'
        };
        renderOverlay();
      });
      node.addEventListener('mouseleave', () => {
        hoveredRing = null;
        renderOverlay();
      });
    });

    const hintNext = document.getElementById('coach-hint-next');
    if (hintNext) {
      hintNext.addEventListener('click', () => {
        hintLevel = Math.min(3, hintLevel + 1);
        render();
        renderOverlay();
      });
    }
    const hintReset = document.getElementById('coach-hint-reset');
    if (hintReset) {
      hintReset.addEventListener('click', () => {
        hintLevel = 0;
        render();
        renderOverlay();
      });
    }
    const peekBtn = document.getElementById('coach-peek-missed');
    if (peekBtn) {
      peekBtn.addEventListener('click', () => {
        showMissedMove = true;
        render();
      });
    }
    // Bind "Show me" toggle and step-by-step arrow controls
    const demoRegistry = render._demoRegistry;
    content.querySelectorAll('[data-show-demo]').forEach(btn => {
      btn.addEventListener('click', event => {
        event.stopPropagation();
        const id = btn.dataset.showDemo;
        if (activeDemo && activeDemo.id === id) {
          activeDemo = null;
        } else {
          const demo = demoRegistry && demoRegistry.get(id);
          if (!demo) return;
          activeDemo = { id, kind: demo.kind, steps: demo.steps, activeStep: 0 };
          hintLevel = 0;
        }
        render();
        renderOverlay();
      });
    });

    content.querySelectorAll('[data-demo-step]').forEach(btn => {
      btn.addEventListener('click', event => {
        event.stopPropagation();
        if (!activeDemo) return;
        activeDemo.activeStep = Number(btn.dataset.demoStep);
        render();
        renderOverlay();
      });
    });

    content.querySelectorAll('[data-demo-next]').forEach(btn => {
      btn.addEventListener('click', event => {
        event.stopPropagation();
        if (!activeDemo || !activeDemo.steps.length) return;
        const next = activeDemo.activeStep < 0 ? 0 : (activeDemo.activeStep + 1) % activeDemo.steps.length;
        activeDemo.activeStep = next;
        render();
        renderOverlay();
      });
    });

    content.querySelectorAll('[data-demo-all]').forEach(btn => {
      btn.addEventListener('click', event => {
        event.stopPropagation();
        if (!activeDemo) return;
        activeDemo.activeStep = activeDemo.activeStep === -1 ? 0 : -1;
        render();
        renderOverlay();
      });
    });

    const startRevBtn = document.getElementById('coach-start-review');
    if (startRevBtn) {
      startRevBtn.addEventListener('click', () => requestGameReview(lastOutcome));
    }
  }

  function init() {
    const { toggleBtn } = getRefs();
    if (toggleBtn) {
      toggleBtn.addEventListener('click', () => setEnabled(!enabled, true));
    }
    syncToggleUI();
    render();
    if (enabled) {
      requestAnalysis(true);
    }
  }

  globalScope.sfCoach = {
    init,
    isEnabled: () => enabled,
    setEnabled,
    onBeforeHumanMove,
    onAfterHumanMove,
    onPositionChanged,
    onGameEnded,
    requestGameReview,
    renderArrows: renderOverlay,
    detectOpening
  };
})(globalThis);
