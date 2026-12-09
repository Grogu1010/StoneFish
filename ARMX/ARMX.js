// ARMX — full per-game opponent adaptation for the Stonefish v5.5 range.
//
// Full ARMX has one job: observe this opponent, keep better notes than Preview,
// and use those notes to make better decisions. It is not a second chess
// evaluator and it does not contain generic conversion or matchup heuristics.
//
// All three v5.5 range models use this exact Full ARMX. Artemis has no style
// adjustment at all. Athena and Ares differ only through numeric style profiles
// applied to objectively close finalists after the shared Full-ARMX decision.

const ARMX_FULL_NOTE_FEATURES = Object.freeze([
  'capture','trade','rookTrade','queenTrade','minorTrade','simplify',
  'check','kingAttack','pawnPush','castle','quiet','advance','retreat',
  'forcing','promotion','center','kingside','queenside','centralize',
  'development','pawnMove','knightMove','bishopMove','rookMove','queenMove','kingMove'
]);
const ARMX_FULL_STATE_CONTEXTS = Object.freeze([
  'queensOn','queenless','materialHigh','materialMid','materialLow',
  'opponentAhead','opponentBehind','roughlyEqual'
]);
const ARMX_FULL_RICH_CONTEXTS = Object.freeze([
  'forcing','center','centralize','development','kingside','queenside'
]);
const ARMX_FULL_CONTEXT_FEATURES = Object.freeze([
  'capture','trade','simplify','check','kingAttack','pawnPush','castle','quiet','advance','retreat',
  ...ARMX_FULL_RICH_CONTEXTS,
  ...ARMX_FULL_STATE_CONTEXTS
]);
// Preview already reasons about capture/trade reply opportunities. Full ARMX
// extends candidate-time prediction only to broader behaviors its notebook has
// actually observed with opportunity evidence.
const ARMX_FULL_OWN_OUTCOME_FEATURES = Object.freeze([
  'forcing','promotion','center','kingside','queenside','centralize','development',
  'pawnMove','knightMove','bishopMove','rookMove','queenMove','kingMove'
]);
const ARMX_FULL_EXTENDED_REPLY_FEATURES = Object.freeze([
  'minorTrade','kingAttack','pawnPush','castle','quiet','advance','retreat',
  ...ARMX_FULL_OWN_OUTCOME_FEATURES
]);

const ARMX_FULL_NOTE_FEATURES_SET = new Set(ARMX_FULL_NOTE_FEATURES);
const ARMX_FULL_STATE_CONTEXTS_SET = new Set(ARMX_FULL_STATE_CONTEXTS);
const ARMX_FULL_RICH_CONTEXTS_SET = new Set(ARMX_FULL_RICH_CONTEXTS);
const ARMX_FULL_CONTEXT_FEATURES_SET = new Set(ARMX_FULL_CONTEXT_FEATURES);
const ARMX_FULL_OWN_OUTCOME_FEATURES_SET = new Set(ARMX_FULL_OWN_OUTCOME_FEATURES);
const ARMX_FULL_EXTENDED_REPLY_FEATURES_SET = new Set(ARMX_FULL_EXTENDED_REPLY_FEATURES);

const ARMX_FULL = Object.freeze({
  name: 'ARMX',
  version: 'full-preview-causal-rebuild-2',
  kind: 'opponent-adaptation',
  reset: 'per-game',

  // No evidence means no free strength bump: Full ARMX begins from the current
  // v5.5 host budget/width and earns extra analysis only from opponent evidence.
  candidateLimit: 4,
  baseSearchNodes: 1200,
  maxEvidenceSearchNodes: 8500,
  maxSurpriseSearchNodes: 4500,
  maxExtraNodes: 13500,
  baseDepth: 4,
  maxEvidenceDepth: 7,
  maxExtraDepth: 3,
  baseRootWidth: 3,
  maxRootWidth: 3,
  matureOpponentMoves: 10,
  opportunityScanStride: 2,
  rootBreadthEvidenceThreshold: 0.80,
  stateContextMinEvidence: 5,
  stateContextScale: 0.55,
  richContextMinEvidence: 3,
  richContextScale: 0.75,
  responseEffectMinEvidence: 4.5,
  responseEffectMinConsistency: 0.35,
  responseEffectScale: 0.16,
  pieceBaselinePrior: 0.22,
  pieceBaselinePriorWeight: 8,
  extendedReplyOutcomeScale: 0.82,
  fullOnlyOutcomeScale: 0.28,
  fullOnlyOutcomeMinEvidence: 3.5,
  fullOnlyOutcomeMinConsistency: 0.45,
  ownOutcomeScale: 0.80,
  ownOutcomeMinEvidence: 3.0,
  ownOutcomeMinConsistency: 0.40,
  ownContextOutcomeScale: 0.70,
  ownContextOutcomeMinEvidence: 2.5,
  ownContextOutcomeMinConsistency: 0.45,
  extendedReplyScanCandidates: 2,
  extendedReplyScanStride: 2,
  policyWeightDeltaScale: 0,
  policyPriorityScale: 0,
  minChoiceEvidence: 2,
  minEffectEvidence: 1.25,
  fullConfidenceEvidence: 8,
  predictedReplyLimit: 10,
  fullNoteMinEvidence: 3.0,
  fullNoteMinConfidence: 0.35,
  fullNoteMinDecisionLead: -40,
  fullNoteMinPositiveSignal: 0.012,
  fullNoteStrongAvoidSignal: -0.06,
  fullNoteEarlyPlies: 10,
  fullNoteEarlyEvidence: 4.0,
  fullNoteEarlyConfidence: 0.50,

  // Preview's proven opponent model is the strict subset of Full ARMX. Full
  // ARMX reuses that evidence and adds broader/contextual notes; it does not
  // pay to relearn the same history a second time.
  previewDecisionGain: 1.25,
  fullDecisionGain: 1.00,
  fullNoteScale: 320,
  maxNoteAdjustment: 190,
  maxHostGap: 40,
  maxDeepSacrifice: 32,

  // Compatibility fields used by benchmark assertions. Artemis is exactly zero.
  styleScale: Object.freeze({athena: 18, ares: 20, artemis: 0}),
  maxStyleAdjustment: Object.freeze({athena: 72, ares: 85, artemis: 0}),

  // Athena/Ares are the same model with different numbers. The shared style
  // function below interprets these vectors; Artemis's vector is all zero.
  styleProfiles: Object.freeze({
    artemis: Object.freeze({
      weights: Object.freeze({}),
      aheadWeights: Object.freeze({}), behindWeights: Object.freeze({}),
      baseScale:0, earlyBoost:0, lateBoost:0, paceTargetPlies:1,
      aheadThreshold:120, behindThreshold:120, advantageRange:580, minStyleLead:Infinity,
      aheadScale:0, behindScale:0, replyCompressionWeight:0,
      aheadReplyCompressionWeight:0, behindReplyCompressionWeight:0, capturedValueWeight:0,
      repetitionWeight:0, aheadRepetitionWeight:0, behindRepetitionWeight:0,
      advantageDelayWeight:0, pawnClockResetWeight:0, aheadCandidateFloor:-1000000000,
      patientOpponentScale:0, aggressiveOpponentScale:0,
      patientPressureThreshold:1, patientPressureRange:1,
      patientPressureWeight:0, aggressiveDefenseWeight:0,
      opponentForcingReplyWeight:0, behindForcingReplyWeight:0,
      opponentKingAttackReplyWeight:0, behindKingAttackReplyWeight:0,
      opponentCaptureReplyWeight:0, behindCaptureReplyWeight:0,
      aheadHostGapBonus:0, aheadDeepGapBonus:0, behindHostGapBonus:0, behindDeepGapBonus:0,
      maxHostGap:40, maxDeepSacrifice:32,
    }),
    athena: Object.freeze({
      weights: Object.freeze({
        capture:3.40,trade:2.60,rookTrade:2.10,queenTrade:2.00,minorTrade:1.85,
        simplify:3.10,check:2.95,kingAttack:3.75,forcing:3.05,advance:1.95,
      }),
      aheadWeights:Object.freeze({
        capture:3.90,trade:2.90,rookTrade:2.35,queenTrade:2.25,minorTrade:2.00,
        simplify:3.45,check:3.35,kingAttack:4.15,quiet:-1.65,retreat:-1.45,
      }),
      behindWeights:Object.freeze({
        capture:3.65,trade:2.70,simplify:3.00,check:3.80,kingAttack:4.55,
        forcing:3.55,advance:2.35,quiet:-1.85,retreat:-2.05,
      }),
      baseScale:1.2, earlyBoost:0.00, lateBoost:2.00, paceTargetPlies:32,
      aheadThreshold:25, behindThreshold:170, advantageRange:260, minStyleLead:7,
      aheadScale:3.50, behindScale:1.90, replyCompressionWeight:0,
      aheadReplyCompressionWeight:6.20, behindReplyCompressionWeight:0, capturedValueWeight:2.75,
      repetitionWeight:0, aheadRepetitionWeight:-13.00, behindRepetitionWeight:-0.50,
      advantageDelayWeight:0, pawnClockResetWeight:0, aheadCandidateFloor:70,
      patientOpponentScale:0.65, aggressiveOpponentScale:0.00,
      patientPressureThreshold:0.06, patientPressureRange:0.08,
      patientPressureWeight:48.00, aggressiveDefenseWeight:0,
      opponentForcingReplyWeight:0, behindForcingReplyWeight:0,
      opponentKingAttackReplyWeight:0, behindKingAttackReplyWeight:0,
      opponentCaptureReplyWeight:0, behindCaptureReplyWeight:0,
      aheadHostGapBonus:26, aheadDeepGapBonus:20, behindHostGapBonus:0, behindDeepGapBonus:0,
      maxHostGap:1, maxDeepSacrifice:1,
    }),
    ares: Object.freeze({
      weights: Object.freeze({
        capture:-3.15,trade:-4.35,rookTrade:-3.85,queenTrade:-4.15,minorTrade:-3.45,
        simplify:-4.50,check:-1.25,kingAttack:-1.55,quiet:3.45,retreat:3.00,
        castle:3.25,pawnPush:1.95,
      }),
      aheadWeights:Object.freeze({
        capture:-3.75,trade:-5.15,simplify:-5.55,queenTrade:-4.95,
        quiet:3.90,retreat:3.20,pawnPush:1.75,
      }),
      behindWeights:Object.freeze({
        capture:1.65,trade:2.65,rookTrade:2.05,queenTrade:3.55,minorTrade:1.70,
        simplify:2.35,check:-0.30,kingAttack:-0.55,quiet:2.05,retreat:2.85,castle:3.20,
      }),
      baseScale:1.1, earlyBoost:0.00, lateBoost:-0.05, paceTargetPlies:420,
      aheadThreshold:150, behindThreshold:60, advantageRange:260, minStyleLead:20,
      aheadScale:6.20, behindScale:6.80, replyCompressionWeight:0,
      aheadReplyCompressionWeight:-18.00, behindReplyCompressionWeight:-10.50, capturedValueWeight:-0.40,
      repetitionWeight:0, aheadRepetitionWeight:-4.80, behindRepetitionWeight:19.50,
      advantageDelayWeight:10.50, pawnClockResetWeight:9.50, aheadCandidateFloor:220,
      patientOpponentScale:0.00, aggressiveOpponentScale:2.15,
      patientPressureThreshold:1, patientPressureRange:1,
      patientPressureWeight:0, aggressiveDefenseWeight:5.80,
      opponentForcingReplyWeight:-0.75, behindForcingReplyWeight:-8.00,
      opponentKingAttackReplyWeight:-0.65, behindKingAttackReplyWeight:-6.00,
      opponentCaptureReplyWeight:-0.30, behindCaptureReplyWeight:-2.80,
      aheadHostGapBonus:30, aheadDeepGapBonus:22, behindHostGapBonus:46, behindDeepGapBonus:36,
      maxHostGap:1, maxDeepSacrifice:1,
    }),
  }),
});

const ARMX_FULL_GAME_NOTES = new WeakMap();
const ARMX_FULL_LAST = Object.create(null);

function armxFullClamp(value, low, high) {
  return Math.max(low, Math.min(high, value));
}
function armxFullAverage(values) {
  return values.length ? values.reduce((a,b)=>a+b,0)/values.length : 0;
}
function armxFullFreshCounts() {
  return Object.fromEntries(ARMX_FULL_NOTE_FEATURES.map(feature=>[feature,0]));
}
function armxFullFreshEffects() {
  return Object.fromEntries(ARMX_FULL_NOTE_FEATURES.map(feature=>[
    feature,{weight:0,impact:0,impactSq:0,positiveWeight:0,negativeWeight:0,observations:new Set()}
  ]));
}
function armxFullPieceFeature(piece) {
  return piece===1?'pawnMove':piece===2?'knightMove':piece===3?'bishopMove'
    :piece===4?'rookMove':piece===5?'queenMove':piece===6?'kingMove':null;
}
function armxFullSquareCenterDistance(square) {
  const file=square&7, rank=square>>3;
  return Math.abs(file-3.5)+Math.abs(rank-3.5);
}
function armxFullMoveFeatures(game, move) {
  const features = new Set(armxPreviewFeatureSet(game, move));
  if (!move) return features;
  const piece = move.piece || Math.abs(game.boardState[move.from] || 0);
  const pieceFeature = armxFullPieceFeature(piece);
  if (pieceFeature) features.add(pieceFeature);
  if (piece===1) features.add('pawnMove');
  if (move.promotion) features.add('promotion');
  if (features.has('capture') || features.has('check') || move.promotion) features.add('forcing');

  const file=move.to&7, rank=move.to>>3;
  if (file>=2&&file<=5&&rank>=2&&rank<=5) features.add('center');
  if (file>=4) features.add('kingside');
  else features.add('queenside');
  if (armxFullSquareCenterDistance(move.to)+0.25<armxFullSquareCenterDistance(move.from)) {
    features.add('centralize');
  }
  const side=game.side;
  const fromRank=side===1?(move.from>>3):7-(move.from>>3);
  if ((piece===2||piece===3) && fromRank===0) features.add('development');
  return features;
}
// Full ARMX causal notebook.
//
// Preview remains the proven prediction substrate. Full ARMX adds a richer,
// per-game notebook whose central unit is not "feature -> outcome", but
// "feature chosen when available" versus "feature declined when available".
// Each observation is scored against the median one-ply trajectory of the legal
// alternatives from the same position. This makes the learned value a bounded
// counterfactual residual rather than raw evaluation drift.
const ARMX_CAUSAL_FEATURE_VERSION='causal-preview-foundation-4-pairwise-refinement';
const ARMX_CAUSAL_BASELINE_SAMPLE_LIMIT=6;
const ARMX_CAUSAL_GAME_NOTES=new WeakMap();
const ARMX_CAUSAL_PIECE_NAMES=Object.freeze(['','pawn','knight','bishop','rook','queen','king']);
const ARMX_CAUSAL_CORE_FEATURES=Object.freeze([
  'capture','trade','rookTrade','queenTrade','minorTrade','simplify','check','kingAttack',
  'pawnPush','castle','quiet','advance','retreat','forcing','promotion','center','kingside',
  'queenside','centralize','development','pawnMove','knightMove','bishopMove','rookMove',
  'queenMove','kingMove','capturePawn','captureKnight','captureBishop','captureRook',
  'captureQueen','captureWithPawn','captureWithKnight','captureWithBishop','captureWithRook',
  'captureWithQueen','winningCapture','equalCapture','sacrificeCapture','checkCapture',
  'kingAttackCapture','centralPawnPush','wingPawnPush','rookToOpenSide','queenlessTransition'
]);
function armxCausalMedian(values){
  if(!values.length)return 0;
  const sorted=values.slice().sort((a,b)=>a-b),mid=sorted.length>>1;
  return sorted.length&1?sorted[mid]:(sorted[mid-1]+sorted[mid])/2;
}
function armxCausalContexts(game,perspective,knownScore=NaN){
  let material=0,queens=0;
  for(const piece of game.boardState){
    if(!piece)continue;
    const type=Math.abs(piece);
    if(type===6)continue;
    material+=ARMX_PREVIEW_PIECE_VALUES[type]||0;
    if(type===5)queens++;
  }
  const score=Number.isFinite(knownScore)
    ?knownScore:armxPreviewStateSnapshot(game,perspective).score;
  const contexts=[
    material>=5600?'phaseOpening':material>=3200?'phaseMiddle':'phaseEnd',
    queens?'queensOn':'queenless',
    score>=180?'weAhead':score<=-180?'weBehind':'roughlyEqual',
  ];
  const ply=Math.max(0,(game.historyStack||[]).length-Math.max(0,Math.trunc(Number(game.armxObservationStartPly)||0)));
  contexts.push(ply<16?'earlyObserved':ply<40?'midObserved':'lateObserved');
  return contexts;
}
const ARMX_CAUSAL_CONTEXT_NAMES=Object.freeze([
  'phaseOpening','phaseMiddle','phaseEnd','queensOn','queenless',
  'weAhead','weBehind','roughlyEqual','earlyObserved','midObserved','lateObserved'
]);
const ARMX_CAUSAL_CONTEXT_INDEX=Object.create(null);
for(let i=0;i<ARMX_CAUSAL_CONTEXT_NAMES.length;i++)ARMX_CAUSAL_CONTEXT_INDEX[ARMX_CAUSAL_CONTEXT_NAMES[i]]=i;
const ARMX_CAUSAL_CORE_INDEX=Object.create(null);
for(let i=0;i<ARMX_CAUSAL_CORE_FEATURES.length;i++)ARMX_CAUSAL_CORE_INDEX[ARMX_CAUSAL_CORE_FEATURES[i]]=i;
const ARMX_CAUSAL_CONTEXT_KEYS=ARMX_CAUSAL_CONTEXT_NAMES.map(ctx=>
  ARMX_CAUSAL_CORE_FEATURES.map(feature=>feature+'@'+ctx)
);
const ARMX_CAUSAL_INTERACTIONS=Object.freeze([
  ['capture','check'],['capture','kingAttack'],['trade','queenlessTransition'],
  ['quiet','weAhead'],['forcing','weBehind'],['pawnPush','phaseEnd'],
  ['rookTrade','weAhead'],['rookTrade','weBehind'],['queenTrade','weAhead'],
  ['queenTrade','weBehind']
]);
const ARMX_CAUSAL_INTERACTION_SPECS=ARMX_CAUSAL_INTERACTIONS.map(([a,b])=>({
  key:a+'&'+b,
  aIdx:ARMX_CAUSAL_CORE_INDEX[a],
  bFeatIdx:Object.prototype.hasOwnProperty.call(ARMX_CAUSAL_CORE_INDEX,b)?ARMX_CAUSAL_CORE_INDEX[b]:-1,
  bCtxIdx:Object.prototype.hasOwnProperty.call(ARMX_CAUSAL_CONTEXT_INDEX,b)?ARMX_CAUSAL_CONTEXT_INDEX[b]:-1,
}));
const ARMX_CAUSAL_CAPTURE_FEAT_IDX=[
  -1,
  ARMX_CAUSAL_CORE_INDEX.capturePawn,
  ARMX_CAUSAL_CORE_INDEX.captureKnight,
  ARMX_CAUSAL_CORE_INDEX.captureBishop,
  ARMX_CAUSAL_CORE_INDEX.captureRook,
  ARMX_CAUSAL_CORE_INDEX.captureQueen,
  -1,
];
const ARMX_CAUSAL_CAPTURE_WITH_FEAT_IDX=[
  -1,
  ARMX_CAUSAL_CORE_INDEX.captureWithPawn,
  ARMX_CAUSAL_CORE_INDEX.captureWithKnight,
  ARMX_CAUSAL_CORE_INDEX.captureWithBishop,
  ARMX_CAUSAL_CORE_INDEX.captureWithRook,
  ARMX_CAUSAL_CORE_INDEX.captureWithQueen,
  -1,
];
const ARMX_CAUSAL_PIECE_MOVE_FEAT_IDX=[
  -1,
  ARMX_CAUSAL_CORE_INDEX.pawnMove,
  ARMX_CAUSAL_CORE_INDEX.knightMove,
  ARMX_CAUSAL_CORE_INDEX.bishopMove,
  ARMX_CAUSAL_CORE_INDEX.rookMove,
  ARMX_CAUSAL_CORE_INDEX.queenMove,
  ARMX_CAUSAL_CORE_INDEX.kingMove,
];
const CF_capture=ARMX_CAUSAL_CORE_INDEX.capture;
const CF_trade=ARMX_CAUSAL_CORE_INDEX.trade;
const CF_rookTrade=ARMX_CAUSAL_CORE_INDEX.rookTrade;
const CF_queenTrade=ARMX_CAUSAL_CORE_INDEX.queenTrade;
const CF_minorTrade=ARMX_CAUSAL_CORE_INDEX.minorTrade;
const CF_simplify=ARMX_CAUSAL_CORE_INDEX.simplify;
const CF_check=ARMX_CAUSAL_CORE_INDEX.check;
const CF_kingAttack=ARMX_CAUSAL_CORE_INDEX.kingAttack;
const CF_pawnPush=ARMX_CAUSAL_CORE_INDEX.pawnPush;
const CF_castle=ARMX_CAUSAL_CORE_INDEX.castle;
const CF_quiet=ARMX_CAUSAL_CORE_INDEX.quiet;
const CF_advance=ARMX_CAUSAL_CORE_INDEX.advance;
const CF_retreat=ARMX_CAUSAL_CORE_INDEX.retreat;
const CF_forcing=ARMX_CAUSAL_CORE_INDEX.forcing;
const CF_promotion=ARMX_CAUSAL_CORE_INDEX.promotion;
const CF_center=ARMX_CAUSAL_CORE_INDEX.center;
const CF_kingside=ARMX_CAUSAL_CORE_INDEX.kingside;
const CF_queenside=ARMX_CAUSAL_CORE_INDEX.queenside;
const CF_centralize=ARMX_CAUSAL_CORE_INDEX.centralize;
const CF_development=ARMX_CAUSAL_CORE_INDEX.development;
const CF_winningCapture=ARMX_CAUSAL_CORE_INDEX.winningCapture;
const CF_equalCapture=ARMX_CAUSAL_CORE_INDEX.equalCapture;
const CF_sacrificeCapture=ARMX_CAUSAL_CORE_INDEX.sacrificeCapture;
const CF_checkCapture=ARMX_CAUSAL_CORE_INDEX.checkCapture;
const CF_kingAttackCapture=ARMX_CAUSAL_CORE_INDEX.kingAttackCapture;
const CF_centralPawnPush=ARMX_CAUSAL_CORE_INDEX.centralPawnPush;
const CF_wingPawnPush=ARMX_CAUSAL_CORE_INDEX.wingPawnPush;
const CF_rookToOpenSide=ARMX_CAUSAL_CORE_INDEX.rookToOpenSide;
const CF_queenlessTransition=ARMX_CAUSAL_CORE_INDEX.queenlessTransition;

function armxCausalBaseFeatureMask(game,move,out){
  let lo=0,hi=0;
  if(!move){out[0]=0;out[1]=0;return out;}
  const side=game.side;
  const piece=move.piece||Math.abs(game.boardState[move.from]||0);
  const captured=move.captured||0;
  const moveValue=ARMX_PREVIEW_PIECE_VALUES[piece]||0;
  const capturedValue=ARMX_PREVIEW_PIECE_VALUES[captured]||0;
  const givesCheck=typeof game.fastGivesCheck==='function'&&game.fastGivesCheck(move);
  const enemyKing=game.kingSq[-side];
  const kingAttack=givesCheck||(piece!==6&&armxPreviewSquareDistance(move.to,enemyKing)<=2);

  if(captured){
    lo|=(1<<CF_capture)|(1<<CF_forcing);
    if(piece>1&&captured>1&&Math.abs(moveValue-capturedValue)<=180)lo|=(1<<CF_trade);
    if(piece===4&&captured===4)lo|=(1<<CF_rookTrade);
    if(piece===5&&captured===5)lo|=(1<<CF_queenTrade);
    if((piece===2||piece===3)&&(captured===2||captured===3))lo|=(1<<CF_minorTrade);
    if(captured>=2)lo|=(1<<CF_simplify);
    const capIdx=ARMX_CAUSAL_CAPTURE_FEAT_IDX[captured];
    if(capIdx>=0){if(capIdx<30)lo|=(1<<capIdx);else hi|=(1<<(capIdx-30));}
    const cwIdx=ARMX_CAUSAL_CAPTURE_WITH_FEAT_IDX[piece];
    if(cwIdx>=0){if(cwIdx<30)lo|=(1<<cwIdx);else hi|=(1<<(cwIdx-30));}
    if(capturedValue>=moveValue+90)hi|=(1<<(CF_winningCapture-30));
    else if(moveValue>=capturedValue+180)hi|=(1<<(CF_sacrificeCapture-30));
    else hi|=(1<<(CF_equalCapture-30));
    if(givesCheck)hi|=(1<<(CF_checkCapture-30));
    if(kingAttack)hi|=(1<<(CF_kingAttackCapture-30));
    if(captured===5)hi|=(1<<(CF_queenlessTransition-30));
  }
  const pieceIdx=ARMX_CAUSAL_PIECE_MOVE_FEAT_IDX[piece];
  if(pieceIdx>=0)lo|=(1<<pieceIdx);
  if(piece===1){
    lo|=(1<<CF_pawnPush);
    const file=move.to&7;
    hi|=(1<<((file>=2&&file<=5?CF_centralPawnPush:CF_wingPawnPush)-30));
  }else if(piece===4){
    const file=move.to&7;
    if(file===0||file===7)hi|=(1<<(CF_rookToOpenSide-30));
  }
  if(move.flags&(4|8))lo|=(1<<CF_castle);
  if(move.promotion)lo|=(1<<CF_promotion)|(1<<CF_forcing);
  if(givesCheck)lo|=(1<<CF_check);
  if(kingAttack)lo|=(1<<CF_kingAttack);

  const fromRank=move.from>>3, toRank=move.to>>3;
  const forward=side===1?toRank-fromRank:fromRank-toRank;
  if(forward>0)lo|=(1<<CF_advance);
  else if(forward<0)lo|=(1<<CF_retreat);
  if(!captured&&!givesCheck&&!move.promotion&&!(move.flags&(4|8)))lo|=(1<<CF_quiet);

  const file=move.to&7;
  if(file>=2&&file<=5&&toRank>=2&&toRank<=5)lo|=(1<<CF_center);
  lo|=(1<<(file>=4?CF_kingside:CF_queenside));
  if(armxFullSquareCenterDistance(move.to)+0.25<armxFullSquareCenterDistance(move.from))lo|=(1<<CF_centralize);
  const sideFromRank=side===1?fromRank:7-fromRank;
  if((piece===2||piece===3)&&sideFromRank===0)lo|=(1<<CF_development);
  out[0]=lo;out[1]=hi;
  return out;
}
function armxCausalMaskHas(lo,hi,idx){
  return idx<30?((lo&(1<<idx))!==0):((hi&(1<<(idx-30)))!==0);
}
function armxCausalContextIndicesFromContexts(contexts){
  const idx0=ARMX_CAUSAL_CONTEXT_INDEX[contexts[0]];
  const idx1=ARMX_CAUSAL_CONTEXT_INDEX[contexts[1]];
  const idx2=ARMX_CAUSAL_CONTEXT_INDEX[contexts[2]];
  const idx3=ARMX_CAUSAL_CONTEXT_INDEX[contexts[3]];
  const cMask=(idx0>=0?(1<<idx0):0)|(idx1>=0?(1<<idx1):0)|(idx2>=0?(1<<idx2):0)|(idx3>=0?(1<<idx3):0);
  return {idx0,idx1,idx2,idx3,cMask};
}
function armxCausalBaseFeatures(game,move){
  const features=new Set();
  if(!move)return features;
  const side=game.side;
  const piece=move.piece||Math.abs(game.boardState[move.from]||0);
  const captured=move.captured||0;
  const moveValue=ARMX_PREVIEW_PIECE_VALUES[piece]||0;
  const capturedValue=ARMX_PREVIEW_PIECE_VALUES[captured]||0;
  const givesCheck=typeof game.fastGivesCheck==='function'&&game.fastGivesCheck(move);
  const enemyKing=game.kingSq[-side];
  const kingAttack=givesCheck||(piece!==6&&armxPreviewSquareDistance(move.to,enemyKing)<=2);

  if(captured){
    features.add('capture');
    features.add('forcing');
    if(piece>1&&captured>1&&Math.abs(moveValue-capturedValue)<=180)features.add('trade');
    if(piece===4&&captured===4)features.add('rookTrade');
    if(piece===5&&captured===5)features.add('queenTrade');
    if((piece===2||piece===3)&&(captured===2||captured===3))features.add('minorTrade');
    if(captured>=2)features.add('simplify');
    if(captured>=1&&captured<=6)features.add('capture'+ARMX_CAUSAL_PIECE_SUFFIX[captured]);
    if(piece>=1&&piece<=6)features.add('captureWith'+ARMX_CAUSAL_PIECE_SUFFIX[piece]);
    if(capturedValue>=moveValue+90)features.add('winningCapture');
    else if(moveValue>=capturedValue+180)features.add('sacrificeCapture');
    else features.add('equalCapture');
    if(givesCheck)features.add('checkCapture');
    if(kingAttack)features.add('kingAttackCapture');
    if(captured===5)features.add('queenlessTransition');
  }
  const pieceFeature=armxFullPieceFeature(piece);
  if(pieceFeature)features.add(pieceFeature);
  if(piece===1){
    features.add('pawnPush');
    const file=move.to&7;
    features.add(file>=2&&file<=5?'centralPawnPush':'wingPawnPush');
  }else if(piece===4){
    const file=move.to&7;
    if(file===0||file===7)features.add('rookToOpenSide');
  }
  if(move.flags&(4|8))features.add('castle');
  if(move.promotion){
    features.add('promotion');
    features.add('forcing');
  }
  if(givesCheck)features.add('check');
  if(kingAttack)features.add('kingAttack');

  const fromRank=move.from>>3, toRank=move.to>>3;
  const forward=side===1?toRank-fromRank:fromRank-toRank;
  if(forward>0)features.add('advance');
  else if(forward<0)features.add('retreat');
  if(!captured&&!givesCheck&&!move.promotion&&!(move.flags&(4|8)))features.add('quiet');

  const file=move.to&7;
  if(file>=2&&file<=5&&toRank>=2&&toRank<=5)features.add('center');
  features.add(file>=4?'kingside':'queenside');
  if(armxFullSquareCenterDistance(move.to)+0.25<armxFullSquareCenterDistance(move.from))features.add('centralize');
  const sideFromRank=side===1?fromRank:7-fromRank;
  if((piece===2||piece===3)&&sideFromRank===0)features.add('development');
  return features;
}
function armxCausalKeys(game,move,perspective,knownContexts=null){
  const mask=armxCausalBaseFeatureMask(game,move,[0,0]);
  const lo=mask[0],hi=mask[1];
  const contexts=knownContexts||armxCausalContexts(game,perspective);
  const {idx0,idx1,idx2,idx3,cMask}=armxCausalContextIndicesFromContexts(contexts);
  const row0=idx0>=0?ARMX_CAUSAL_CONTEXT_KEYS[idx0]:null;
  const row1=idx1>=0?ARMX_CAUSAL_CONTEXT_KEYS[idx1]:null;
  const row2=idx2>=0?ARMX_CAUSAL_CONTEXT_KEYS[idx2]:null;
  const row3=idx3>=0?ARMX_CAUSAL_CONTEXT_KEYS[idx3]:null;
  const keys=new Set();
  for(let i=0;i<ARMX_CAUSAL_CORE_FEATURES.length;i++){
    if(!armxCausalMaskHas(lo,hi,i))continue;
    keys.add(ARMX_CAUSAL_CORE_FEATURES[i]);
    if(row0)keys.add(row0[i]);
    if(row1)keys.add(row1[i]);
    if(row2)keys.add(row2[i]);
    if(row3)keys.add(row3[i]);
  }
  for(let i=0;i<ARMX_CAUSAL_INTERACTION_SPECS.length;i++){
    const spec=ARMX_CAUSAL_INTERACTION_SPECS[i];
    if(!armxCausalMaskHas(lo,hi,spec.aIdx))continue;
    if((spec.bFeatIdx>=0&&armxCausalMaskHas(lo,hi,spec.bFeatIdx))
      ||(spec.bCtxIdx>=0&&((cMask&(1<<spec.bCtxIdx))!==0))){
      keys.add(spec.key);
    }
  }
  return keys;
}
function armxCausalFreshRow(){
  return {
    opportunities:0,choices:0,
    treatedWeight:0,treatedImpact:0,treatedImpactSq:0,
    controlWeight:0,controlImpact:0,controlImpactSq:0,
    shortTreatedWeight:0,shortTreatedImpact:0,shortTreatedImpactSq:0,
    shortControlWeight:0,shortControlImpact:0,shortControlImpactSq:0,
    longTreatedWeight:0,longTreatedImpact:0,longTreatedImpactSq:0,
    longControlWeight:0,longControlImpact:0,longControlImpactSq:0,
    treatedCount:0,lastTreatedObs:-1,
    controlCount:0,lastControlObs:-1,
  };
}
function armxCausalNewBook(perspective,game){
  const replay=armxFullReplayFromGameStart(game);
  return {
    perspective,
    observationStartPly:Math.max(0,Math.trunc(Number(game.armxObservationStartPly)||0)),
    processedPlies:0,lastHistoryState:null,initialPositionKey:replay.fastPositionKey(),replay,
    our:new Map(),opponent:new Map(),
    predictionQualitySum:0,predictionQualityWeight:0,predictionCount:0,
    lastPredictionProbability:0,lastPredictionRank:0,
    pendingTrajectories:[],
  };
}
function armxCausalRow(map,key){
  let row=map.get(key);
  if(!row){row=armxCausalFreshRow();map.set(key,row);}
  return row;
}
function armxCausalChoiceRate(row){
  if(!row||!row.opportunities)return {rate:0.5,evidence:0};
  return {rate:(row.choices+1)/(row.opportunities+2),evidence:row.opportunities};
}
function armxCausalRawEffect(row,prefix=''){
  const treatedWeightKey=prefix?prefix+'TreatedWeight':'treatedWeight';
  const treatedImpactKey=prefix?prefix+'TreatedImpact':'treatedImpact';
  const treatedImpactSqKey=prefix?prefix+'TreatedImpactSq':'treatedImpactSq';
  const controlWeightKey=prefix?prefix+'ControlWeight':'controlWeight';
  const controlImpactKey=prefix?prefix+'ControlImpact':'controlImpact';
  const controlImpactSqKey=prefix?prefix+'ControlImpactSq':'controlImpactSq';
  const tw=row?row[treatedWeightKey]:0;
  const ti=row?row[treatedImpactKey]:0;
  const ts=row?row[treatedImpactSqKey]:0;
  const cw=row?row[controlWeightKey]:0;
  const ci=row?row[controlImpactKey]:0;
  const cs=row?row[controlImpactSqKey]:0;
  if(!row||tw<=0||cw<=0){
    return {value:0,evidence:0,confidence:0,treated:tw||0,control:cw||0};
  }
  const mt=ti/tw,mc=ci/cw;
  const vt=Math.max(0,ts/tw-mt*mt);
  const vc=Math.max(0,cs/cw-mc*mc);
  const se=Math.sqrt(vt/Math.max(1,tw)+vc/Math.max(1,cw));
  const evidence=2*tw*cw/(tw+cw);
  const independent=Math.min(row.treatedCount,row.controlCount);
  const evidenceConfidence=armxFullClamp(evidence/(evidence+4),0,1)
    *armxFullClamp(independent/4,0,1);
  const separation=Math.abs(mt-mc);
  const signalConfidence=separation/(separation+se+0.08);
  return {
    value:armxFullClamp(mt-mc,-1,1),evidence,
    confidence:armxFullClamp(evidenceConfidence*signalConfidence,0,1),
    treated:tw,control:cw,treatedMean:mt,controlMean:mc,se
  };
}
function armxCausalEffect(row){
  const immediate=armxCausalRawEffect(row,'');
  if(!immediate.evidence)return {...immediate,delayedEvidence:0,immediate,short:null,long:null};
  const short=armxCausalRawEffect(row,'short');
  const long=armxCausalRawEffect(row,'long');
  const parts=[{row:immediate,weight:0.25}];
  if(short.evidence>0)parts.push({row:short,weight:0.45});
  if(long.evidence>0)parts.push({row:long,weight:0.30});
  const totalWeight=parts.reduce((s,p)=>s+p.weight,0)||1;
  const value=parts.reduce((s,p)=>s+p.row.value*p.weight,0)/totalWeight;
  const baseConfidence=parts.reduce((s,p)=>s+p.row.confidence*p.weight,0)/totalWeight;
  const delayedRows=[short,long].filter(r=>r.evidence>0);
  const delayedValue=delayedRows.length
    ?delayedRows.reduce((s,r)=>s+r.value*r.evidence,0)
      /delayedRows.reduce((s,r)=>s+r.evidence,0):0;
  const agreement=!delayedRows.length||Math.abs(immediate.value)<0.02||Math.abs(delayedValue)<0.02
    ?0.65:(Math.sign(immediate.value)===Math.sign(delayedValue)?1:0.30);
  const delayedEvidence=short.evidence+long.evidence;
  // Until a pattern survives at least one future horizon it is descriptive,
  // not causal enough to receive normal trust.
  const horizonMaturity=delayedEvidence>0?1:0.15;
  return {
    value:armxFullClamp(value,-1,1),
    evidence:immediate.evidence,
    delayedEvidence,
    confidence:armxFullClamp(baseConfidence*agreement*horizonMaturity,0,1),
    treated:immediate.treated,control:immediate.control,
    treatedMean:immediate.treatedMean,controlMean:immediate.controlMean,se:immediate.se,
    immediate,short,long,delayedValue,agreement
  };
}
function armxCausalPredictionReliability(book,previewProfile=null){
  // Preview is the live opponent-prediction substrate. Reuse its strictly
  // pre-move quality ledger instead of rebuilding a second opponent predictor
  // inside Full's causal notebook.
  const previewModel=previewProfile&&previewProfile.quietPolicy;
  const n=previewModel&&Number(previewModel.qualityWeight)>0
    ?Number(previewModel.qualityWeight)
    :Number(book&&book.predictionQualityWeight)||0;
  if(!n)return 0;
  const total=previewModel&&Number(previewModel.qualityWeight)>0
    ?Number(previewModel.qualitySum)||0:Number(book&&book.predictionQualitySum)||0;
  const mean=total/n;
  const maturity=armxFullClamp(n/8,0,1);
  // Zero means uniform prediction. Positive log gain earns trust; negative
  // prediction quality actively suppresses Full-only influence.
  return maturity*armxFullClamp((mean+0.05)/0.65,0,1);
}
function armxCausalMovePreference(book,map,game,move,knownKeys=null){
  const keys=knownKeys||armxCausalKeys(game,move,book.perspective);
  let sum=0,weight=0;
  for(const key of keys){
    const row=map.get(key);
    const choice=armxCausalChoiceRate(row);
    if(choice.evidence<2)continue;
    const w=Math.min(1,choice.evidence/6);
    const p=armxFullClamp(choice.rate,0.08,0.92);
    sum+=Math.log(p/(1-p))*w;
    weight+=w;
  }
  return weight?sum/Math.sqrt(weight):0;
}
function armxCausalRecordPrediction(book,legal,chosen,map,legalKeys=null){
  if(legal.length<2)return;
  const logits=legal.map((move,index)=>armxCausalMovePreference(
    book,map,book.replay,move,legalKeys&&legalKeys[index]
  ));
  const max=Math.max(...logits),weights=logits.map(x=>Math.exp(x-max));
  const total=weights.reduce((a,b)=>a+b,0)||1;
  const chosenIndex=legal.findIndex(move=>move.from===chosen.from&&move.to===chosen.to
    &&(move.promotion||0)===(chosen.promotion||0));
  if(chosenIndex<0)return;
  const probability=weights[chosenIndex]/total;
  const rank=1+logits.reduce((n,x,i)=>n+(i!==chosenIndex&&x>logits[chosenIndex]?1:0),0);
  book.predictionQualitySum+=Math.log(Math.max(1e-9,probability*legal.length));
  book.predictionQualityWeight++;
  book.predictionCount++;
  book.lastPredictionProbability=probability;
  book.lastPredictionRank=rank;
}
function armxCausalSameMove(a,b){
  return !!a&&!!b&&a.from===b.from&&a.to===b.to
    &&(a.promotion||0)===(b.promotion||0);
}
function armxCausalMoveOrderKey(move){
  if(!move)return 0;
  return (move.from&63)|((move.to&63)<<6)|(((move.promotion||0)&7)<<12);
}
function armxCausalBaselineSample(legal,chosen,limit=ARMX_CAUSAL_BASELINE_SAMPLE_LIMIT){
  if(legal.length<=limit)return legal.slice();
  const sorted=legal.slice().sort((a,b)=>armxCausalMoveOrderKey(a)-armxCausalMoveOrderKey(b));
  const selected=[];
  const add=move=>{
    if(move&&!selected.some(existing=>armxCausalSameMove(existing,move)))selected.push(move);
  };
  // Quantiles make the sample independent of generator order and spread it
  // across the complete legal-move set. The actually chosen move is included
  // explicitly because the exhaustive median included it too.
  for(let i=0;i<Math.max(1,limit-1);i++){
    const index=Math.round(i*(sorted.length-1)/Math.max(1,limit-2));
    add(sorted[index]);
  }
  add(sorted.find(move=>armxCausalSameMove(move,chosen)));
  for(const move of sorted){
    if(selected.length>=limit)break;
    add(move);
  }
  return selected.slice(0,limit);
}
function armxCausalAlternativeBaseline(game,legal,perspective,chosen=null){
  const after=[];
  let actualAfter=NaN;
  const depth=game.historyStack.length;
  const sample=armxCausalBaselineSample(legal,chosen);
  try{
    for(const move of sample){
      game.fastApply(move);
      const score=armxPreviewStateSnapshot(game,perspective).score;
      after.push(score);
      if(chosen&&armxCausalSameMove(move,chosen))actualAfter=score;
      game.fastUndo();
    }
  }finally{
    while(game.historyStack.length>depth)game.fastUndo();
  }
  return {baselineAfter:armxCausalMedian(after),actualAfter,sampleCount:sample.length};
}
function armxCausalUpdateRowsDirect(treatedRows,controlRows,residual,observationId){
  const resSq=residual*residual;
  for(let i=0;i<treatedRows.length;i++){
    const row=treatedRows[i];
    row.opportunities++;
    row.choices++;
    row.treatedWeight++;
    row.treatedImpact+=residual;
    row.treatedImpactSq+=resSq;
    if(row.lastTreatedObs!==observationId){
      row.lastTreatedObs=observationId;
      row.treatedCount++;
    }
  }
  for(let i=0;i<controlRows.length;i++){
    const row=controlRows[i];
    row.opportunities++;
    row.controlWeight++;
    row.controlImpact+=residual;
    row.controlImpactSq+=resSq;
    if(row.lastControlObs!==observationId){
      row.lastControlObs=observationId;
      row.controlCount++;
    }
  }
}
const ARMX_CAUSAL_SHORT_PLIES=2;
const ARMX_CAUSAL_LONG_PLIES=4;
function armxCausalRecordHorizonDirect(treatedRows,controlRows,impact,weight,prefix){
  const normalized=armxFullClamp(impact/(Number(ARMX_PREVIEW.effectScale)||360),-1,1);
  const nw=normalized*weight;
  const n2w=normalized*nw;
  if(prefix==='short'){
    for(let i=0;i<treatedRows.length;i++){
      const row=treatedRows[i];
      row.shortTreatedWeight+=weight;
      row.shortTreatedImpact+=nw;
      row.shortTreatedImpactSq+=n2w;
    }
    for(let i=0;i<controlRows.length;i++){
      const row=controlRows[i];
      row.shortControlWeight+=weight;
      row.shortControlImpact+=nw;
      row.shortControlImpactSq+=n2w;
    }
  }else{
    for(let i=0;i<treatedRows.length;i++){
      const row=treatedRows[i];
      row.longTreatedWeight+=weight;
      row.longTreatedImpact+=nw;
      row.longTreatedImpactSq+=n2w;
    }
    for(let i=0;i<controlRows.length;i++){
      const row=controlRows[i];
      row.longControlWeight+=weight;
      row.longControlImpact+=nw;
      row.longControlImpactSq+=n2w;
    }
  }
}
function armxCausalTrajectoryWeight(maxStep){
  // A very large intervening jump is more likely to contain an independent
  // tactic/blunder, so it gets less causal credit without being discarded.
  if(maxStep<=120)return 1;
  return armxFullClamp(1/(1+(maxStep-120)/400),0.25,1);
}
function armxCausalResolveTrajectories(book,currentPly,currentScore){
  if(!book.pendingTrajectories.length)return;
  const keep=[];
  for(let i=0;i<book.pendingTrajectories.length;i++){
    const event=book.pendingTrajectories[i];
    const step=Math.abs(currentScore-event.lastScore);
    if(step>event.maxStep)event.maxStep=step;
    event.lastScore=currentScore;
    if(!event.shortDone&&currentPly>=event.shortAt){
      armxCausalRecordHorizonDirect(
        event.treatedRows,event.controlRows,currentScore-event.afterScore,
        armxCausalTrajectoryWeight(event.maxStep),'short'
      );
      event.shortDone=true;
    }
    if(currentPly>=event.longAt){
      armxCausalRecordHorizonDirect(
        event.treatedRows,event.controlRows,currentScore-event.afterScore,
        armxCausalTrajectoryWeight(event.maxStep),'long'
      );
      continue;
    }
    keep.push(event);
  }
  book.pendingTrajectories=keep;
}

function armxCausalSync(game,perspective=game.side){
  let books=ARMX_CAUSAL_GAME_NOTES.get(game);
  if(!books){books=new Map();ARMX_CAUSAL_GAME_NOTES.set(game,books);}
  const history=game.historyStack||[];
  const observationStartPly=Math.max(0,Math.trunc(Number(game.armxObservationStartPly)||0));
  let book=books.get(perspective);
  const changedHistory=book&&book.processedPlies>0&&history[book.processedPlies-1]!==book.lastHistoryState;
  const changedEmpty=book&&!history.length&&game.fastPositionKey()!==book.initialPositionKey;
  if(!book||history.length<book.processedPlies||changedHistory||changedEmpty
      ||book.observationStartPly!==observationStartPly){
    book=armxCausalNewBook(perspective,game);books.set(perspective,book);
  }
  const tmpMask=[0,0];
  while(book.processedPlies<history.length){
    const index=book.processedPlies,state=history[index],move=state&&state.move;
    if(!move)break;
    const actor=book.replay.side;
    const needsTrajectoryScore=book.pendingTrajectories.length>0
      ||(index>=observationStartPly&&actor===perspective);
    const trajectoryScore=needsTrajectoryScore
      ?armxPreviewStateSnapshot(book.replay,perspective).score:0;
    if(book.pendingTrajectories.length)armxCausalResolveTrajectories(book,index,trajectoryScore);
    // Preview already owns opponent prediction/opportunity learning. Full's
    // causal ledger only needs treatment/control outcomes for our candidate
    // plan types, avoiding a second full legal-move scan on opponent plies.
    if(index>=observationStartPly&&actor===perspective){
      const legal=book.replay.fastMoves();
      if(legal.length>1){
        const map=book.our;
        const contexts=armxCausalContexts(book.replay,perspective,trajectoryScore);
        const {idx0,idx1,idx2,idx3,cMask}=armxCausalContextIndicesFromContexts(contexts);
        let availLo=0,availHi=0,chosenLo=0,chosenHi=0,foundChosen=false;
        for(let i=0;i<legal.length;i++){
          const option=legal[i];
          armxCausalBaseFeatureMask(book.replay,option,tmpMask);
          availLo|=tmpMask[0];availHi|=tmpMask[1];
          if(!foundChosen&&armxCausalSameMove(option,move)){
            chosenLo=tmpMask[0];chosenHi=tmpMask[1];foundChosen=true;
          }
        }
        if(!foundChosen){
          armxCausalBaseFeatureMask(book.replay,move,tmpMask);
          chosenLo=tmpMask[0];chosenHi=tmpMask[1];
          availLo|=chosenLo;availHi|=chosenHi;
        }
        const row0=idx0>=0?ARMX_CAUSAL_CONTEXT_KEYS[idx0]:null;
        const row1=idx1>=0?ARMX_CAUSAL_CONTEXT_KEYS[idx1]:null;
        const row2=idx2>=0?ARMX_CAUSAL_CONTEXT_KEYS[idx2]:null;
        const row3=idx3>=0?ARMX_CAUSAL_CONTEXT_KEYS[idx3]:null;
        const treatedRows=[],controlRows=[];
        for(let i=0;i<ARMX_CAUSAL_CORE_FEATURES.length;i++){
          if(!armxCausalMaskHas(availLo,availHi,i))continue;
          const target=armxCausalMaskHas(chosenLo,chosenHi,i)?treatedRows:controlRows;
          target.push(armxCausalRow(map,ARMX_CAUSAL_CORE_FEATURES[i]));
          if(row0)target.push(armxCausalRow(map,row0[i]));
          if(row1)target.push(armxCausalRow(map,row1[i]));
          if(row2)target.push(armxCausalRow(map,row2[i]));
          if(row3)target.push(armxCausalRow(map,row3[i]));
        }
        for(let i=0;i<ARMX_CAUSAL_INTERACTION_SPECS.length;i++){
          const spec=ARMX_CAUSAL_INTERACTION_SPECS[i];
          if(!armxCausalMaskHas(availLo,availHi,spec.aIdx))continue;
          const availB=(spec.bFeatIdx>=0&&armxCausalMaskHas(availLo,availHi,spec.bFeatIdx))
            ||(spec.bCtxIdx>=0&&((cMask&(1<<spec.bCtxIdx))!==0));
          if(!availB)continue;
          const chosenB=armxCausalMaskHas(chosenLo,chosenHi,spec.aIdx)
            &&((spec.bFeatIdx>=0&&armxCausalMaskHas(chosenLo,chosenHi,spec.bFeatIdx))
              ||(spec.bCtxIdx>=0&&((cMask&(1<<spec.bCtxIdx))!==0)));
          (chosenB?treatedRows:controlRows).push(armxCausalRow(map,spec.key));
        }

        const baseline=armxCausalAlternativeBaseline(book.replay,legal,perspective,move);
        const baselineAfter=baseline.baselineAfter;
        let actualAfter=baseline.actualAfter;
        if(!Number.isFinite(actualAfter)){
          const beforeDepth=book.replay.historyStack.length;
          book.replay.fastApply(move);
          actualAfter=armxPreviewStateSnapshot(book.replay,perspective).score;
          book.replay.fastUndo();
          if(book.replay.historyStack.length!==beforeDepth)throw new Error('ARMX causal replay leak');
        }
        const residual=armxFullClamp((actualAfter-baselineAfter)/(Number(ARMX_PREVIEW.effectScale)||360),-1,1);
        armxCausalUpdateRowsDirect(treatedRows,controlRows,residual,index);
        book.pendingTrajectories.push({
          treatedRows,controlRows,
          afterScore:actualAfter,lastScore:actualAfter,maxStep:0,
          shortAt:index+ARMX_CAUSAL_SHORT_PLIES,
          longAt:index+ARMX_CAUSAL_LONG_PLIES,shortDone:false,
        });
      }
    }
    book.replay.fastApply(move);
    book.processedPlies++;
    book.lastHistoryState=state;
  }
  return book;
}
function armxCausalTopEffectsForCandidate(game,move,perspective,contexts,map,limit=4,effectCache=null){
  const mask=armxCausalBaseFeatureMask(game,move,[0,0]);
  const lo=mask[0],hi=mask[1];
  const {idx0,idx1,idx2,idx3,cMask}=armxCausalContextIndicesFromContexts(contexts);
  const row0=idx0>=0?ARMX_CAUSAL_CONTEXT_KEYS[idx0]:null;
  const row1=idx1>=0?ARMX_CAUSAL_CONTEXT_KEYS[idx1]:null;
  const row2=idx2>=0?ARMX_CAUSAL_CONTEXT_KEYS[idx2]:null;
  const row3=idx3>=0?ARMX_CAUSAL_CONTEXT_KEYS[idx3]:null;
  const rows=[];
  const consider=key=>{
    const source=map.get(key);
    if(!source)return;
    let effect=effectCache?effectCache.get(source):null;
    if(!effect){
      effect=armxCausalEffect(source);
      if(effectCache)effectCache.set(source,effect);
    }
    if(effect.confidence<=0)return;
    rows.push({key,...effect});
  };
  for(let i=0;i<ARMX_CAUSAL_CORE_FEATURES.length;i++){
    if(!armxCausalMaskHas(lo,hi,i))continue;
    consider(ARMX_CAUSAL_CORE_FEATURES[i]);
    if(row0)consider(row0[i]);
    if(row1)consider(row1[i]);
    if(row2)consider(row2[i]);
    if(row3)consider(row3[i]);
  }
  for(let i=0;i<ARMX_CAUSAL_INTERACTION_SPECS.length;i++){
    const spec=ARMX_CAUSAL_INTERACTION_SPECS[i];
    if(!armxCausalMaskHas(lo,hi,spec.aIdx))continue;
    if((spec.bFeatIdx>=0&&armxCausalMaskHas(lo,hi,spec.bFeatIdx))
      ||(spec.bCtxIdx>=0&&((cMask&(1<<spec.bCtxIdx))!==0))){
      consider(spec.key);
    }
  }
  rows.sort((a,b)=>b.confidence*Math.abs(b.value)-a.confidence*Math.abs(a.value));
  return rows.slice(0,limit);
}
function armxCausalCandidateReport(
  game,entry,book,knownContexts=null,previewProfile=null,effectCache=null
){
  const contexts=knownContexts||armxCausalContexts(game,book.perspective);
  const ownRows=armxCausalTopEffectsForCandidate(
    game,entry.raw,book.perspective,contexts,book.our,4,effectCache
  );
  let ownValue=0,ownWeight=0;
  for(const row of ownRows){
    ownValue+=row.value*row.confidence;ownWeight+=row.confidence;
  }
  if(ownWeight)ownValue/=ownWeight;
  const ownConfidence=ownRows.length
    ?Math.min(1,ownRows.reduce((s,r)=>s+r.confidence,0)/ownRows.length):0;
  const delayedEvidence=ownRows.reduce((s,r)=>s+(Number(r.delayedEvidence)||0),0);
  return {
    signal:ownValue,confidence:ownConfidence,
    reliability:armxCausalPredictionReliability(book,previewProfile),
    ownValue,replyValue:0,ownConfidence,replyConfidence:0,replyTrustedConfidence:0,
    evidence:ownRows.reduce((s,r)=>s+r.evidence,0),delayedEvidence,
    ownKeys:Array.from(ownKeys),ownEffects:ownRows,predictedReplies:[],
    predictionCount:book.predictionCount,
    predictionMeanGain:book.predictionQualityWeight?book.predictionQualitySum/book.predictionQualityWeight:0,
  };
}
function armxCausalSummary(book,previewProfile=null,includeEffects=false,effectCache=null){
  let effects=[];
  if(includeEffects){
    const collect=(map,actor)=>{
      const rows=[];
      for(const [key,row] of map){
        let effect=effectCache&&row?effectCache.get(row):null;
        if(!effect){
          effect=armxCausalEffect(row);
          if(effectCache&&row)effectCache.set(row,effect);
        }
        const choice=armxCausalChoiceRate(row);
        if(choice.evidence<2&&effect.confidence<=0)continue;
        rows.push({actor,key,choiceRate:choice.rate,choiceEvidence:choice.evidence,...effect});
      }
      rows.sort((a,b)=>b.confidence*Math.abs(b.value)-a.confidence*Math.abs(a.value));
      return rows.slice(0,12);
    };
    effects=[...collect(book.our,'our'),...collect(book.opponent,'opponent')].slice(0,16);
  }
  return {
    version:ARMX_CAUSAL_FEATURE_VERSION,
    reliability:armxCausalPredictionReliability(book,previewProfile),
    predictionCount:book.predictionCount,
    predictionMeanGain:book.predictionQualityWeight?book.predictionQualitySum/book.predictionQualityWeight:0,
    lastPredictionProbability:book.lastPredictionProbability,
    lastPredictionRank:book.lastPredictionRank,
    effects,
  };
}


function armxFullCheapMoveFeatures(move, side) {
  const features = new Set(armxPreviewCheapFeatureSet(move));
  if (!move) return features;
  const piece=move.piece||0;
  const pieceFeature=armxFullPieceFeature(piece);
  if(pieceFeature)features.add(pieceFeature);
  if(piece===1){features.add('pawnPush');features.add('pawnMove');}
  if(move.promotion){features.add('promotion');features.add('forcing');}
  if(move.captured)features.add('forcing');
  if(move.captured&&(piece===2||piece===3)&&(move.captured===2||move.captured===3)){
    features.add('minorTrade');
  }
  if(move.flags&(4|8))features.add('castle');

  const fromRank=side===1?(move.from>>3):7-(move.from>>3);
  const toRank=side===1?(move.to>>3):7-(move.to>>3);
  if(toRank>fromRank)features.add('advance');
  if(toRank<fromRank)features.add('retreat');
  const file=move.to&7, rank=move.to>>3;
  if(file>=2&&file<=5&&rank>=2&&rank<=5)features.add('center');
  if(file>=4)features.add('kingside');else features.add('queenside');
  if(armxFullSquareCenterDistance(move.to)+0.25<armxFullSquareCenterDistance(move.from))features.add('centralize');
  if((piece===2||piece===3)&&fromRank===0)features.add('development');
  return features;
}
function armxFullPredictiveMoveFeatures(game,move){
  const features=armxFullCheapMoveFeatures(move,game.side);
  if(!move)return features;
  const piece=move.piece||Math.abs(game.boardState[move.from]||0);
  const enemyKing=game.kingSq[-game.side];
  if(piece!==6&&armxPreviewSquareDistance(move.to,enemyKing)<=2){
    features.add('kingAttack');
    features.add('forcing');
  }
  if(!move.captured&&!move.promotion&&!(move.flags&(4|8))
      &&!features.has('kingAttack'))features.add('quiet');
  return features;
}
function armxFullStateContextFromTotals(totalMaterial,perspectiveScore,queenCount){
  const contexts=new Set();
  contexts.add(queenCount>0?'queensOn':'queenless');
  contexts.add(totalMaterial>=5200?'materialHigh':totalMaterial<=2800?'materialLow':'materialMid');
  if(perspectiveScore>=150)contexts.add('opponentBehind');
  else if(perspectiveScore<=-150)contexts.add('opponentAhead');
  else contexts.add('roughlyEqual');
  return contexts;
}
function armxFullStateContexts(game,perspective){
  let totalMaterial=0,perspectiveScore=0,queenCount=0;
  for(const piece of game.boardState){
    if(!piece)continue;
    const type=Math.abs(piece);
    if(type===6)continue;
    const value=ARMX_PREVIEW_PIECE_VALUES[type]||0;
    totalMaterial+=value;
    perspectiveScore+=(piece>0?1:-1)===perspective?value:-value;
    if(type===5)queenCount++;
  }
  return armxFullStateContextFromTotals(totalMaterial,perspectiveScore,queenCount);
}
function armxFullStateContextsAfterMove(game,move,perspective){
  let totalMaterial=0,perspectiveScore=0,queenCount=0;
  for(const piece of game.boardState){
    if(!piece)continue;
    const type=Math.abs(piece);
    if(type===6)continue;
    const value=ARMX_PREVIEW_PIECE_VALUES[type]||0;
    totalMaterial+=value;
    perspectiveScore+=(piece>0?1:-1)===perspective?value:-value;
    if(type===5)queenCount++;
  }
  const mover=game.side;
  const captured=move&&move.captured||0;
  if(captured){
    const value=ARMX_PREVIEW_PIECE_VALUES[captured]||0;
    totalMaterial-=value;
    // Captured material belonged to the other side.
    perspectiveScore+=(mover===perspective?1:-1)*value;
    if(captured===5)queenCount=Math.max(0,queenCount-1);
  }
  if(move&&move.promotion){
    const delta=(ARMX_PREVIEW_PIECE_VALUES[move.promotion]||0)
      -(ARMX_PREVIEW_PIECE_VALUES[1]||0);
    totalMaterial+=delta;
    perspectiveScore+=(mover===perspective?1:-1)*delta;
    if(move.promotion===5)queenCount++;
  }
  return armxFullStateContextFromTotals(totalMaterial,perspectiveScore,queenCount);
}
function armxFullResponseKey(contextFeature,replyFeature){
  return contextFeature+'>'+replyFeature;
}
function armxFullHistoricalMoveFeatures(state,move){
  const side=state&&state.side||1;
  const features=armxFullCheapMoveFeatures(move,side);
  if(!move)return features;
  const piece=move.piece||0;
  const enemyKing=side===1?(state&&state.kingB):state&&state.kingW;
  if(Number.isFinite(enemyKing)&&piece!==6&&armxPreviewSquareDistance(move.to,enemyKing)<=2){
    features.add('kingAttack');
    features.add('forcing');
  }
  if(!move.captured&&!move.promotion&&!(move.flags&(4|8))&&!features.has('kingAttack')){
    features.add('quiet');
  }
  return features;
}
function armxFullReplayFromGameStart(game){
  const replay=new Chess();
  replay.boardState=new Int8Array(game.boardState);
  replay.side=game.side;
  replay.castling=game.castling;
  replay.ep=game.ep;
  replay.halfmove=game.halfmove;
  replay.fullmove=game.fullmove;
  replay.kingSq={1:game.kingSq[1],'-1':game.kingSq[-1]};
  replay.historyStack=(game.historyStack||[]).slice();
  replay.positionCounts=new Map(game.positionCounts);
  replay._stonefishRuntimePositionKey=null;
  while(replay.historyStack.length)replay.fastUndo();
  return replay;
}
function armxFullNewNotebook(perspective,game,observationStartPly,previewProfile){
  const replay=armxFullReplayFromGameStart(game);
  return {
    perspective,
    observationStartPly,
    processedPlies:0,
    lastHistoryState:null,
    initialPositionKey:replay.fastPositionKey(),
    replay,
    opponentMoves:0,
    voluntaryOpponentMoves:0,
    opportunities:armxFullFreshCounts(),
    choices:armxFullFreshCounts(),
    responseOpportunities:Object.create(null),
    responseChoices:Object.create(null),
    responseEffects:Object.create(null),
    pendingResponseEffects:[],
    extendedEffects:armxFullFreshEffects(),
    pendingExtendedEffects:[],
    ourExtendedEffects:armxFullFreshEffects(),
    pendingOurExtendedEffects:[],
    ourContextEffects:Object.create(null),
    pendingOurContextEffects:[],
    currentScore:armxPreviewStateSnapshot(replay,perspective).score,
    lastOurFeatures:new Set(),
    surpriseSum:0,
    surpriseWeight:0,
    previewProfile:previewProfile||null,
  };
}
function armxFullChoiceRate(book,feature){
  const evidence=book.opportunities[feature]||0;
  if(!evidence)return {rate:0.5,evidence:0};
  return {rate:((book.choices[feature]||0)+1)/(evidence+2),evidence};
}
function armxFullConditionalRate(book,contextFeature,replyFeature){
  const key=armxFullResponseKey(contextFeature,replyFeature);
  const evidence=book.responseOpportunities[key]||0;
  if(!evidence)return {rate:0.5,evidence:0};
  return {rate:((book.responseChoices[key]||0)+1)/(evidence+2),evidence};
}
function armxFullResponseEffect(book,contextFeature,replyFeature){
  const row=book.responseEffects[armxFullResponseKey(contextFeature,replyFeature)];
  if(!row||row.weight<ARMX_FULL.minEffectEvidence){
    return {
      value:0,evidence:row?row.weight:0,consistency:0,
      observations:row?row.observations:new Set()
    };
  }
  const directionalWeight=(row.positiveWeight||0)+(row.negativeWeight||0);
  const consistency=directionalWeight
    ?Math.abs((row.positiveWeight||0)-(row.negativeWeight||0))/directionalWeight
    :0;
  return {
    value:row.impact/row.weight,
    evidence:row.weight,
    consistency,
    observations:row.observations,
  };
}
function armxFullRecordResponseEffects(book,pairKeys,impact,weight,observationId){
  if(!pairKeys||!pairKeys.length)return;
  const effectScale=Number(ARMX_PREVIEW.effectScale)||360;
  const normalized=armxFullClamp(impact/effectScale,-1,1);
  for(const key of pairKeys){
    let row=book.responseEffects[key];
    if(!row){
      row=book.responseEffects[key]={
        weight:0,impact:0,impactSq:0,positiveWeight:0,negativeWeight:0,
        observations:new Set()
      };
    }
    row.weight+=weight;
    row.impact+=normalized*weight;
    row.impactSq+=normalized*normalized*weight;
    if(normalized>0.015)row.positiveWeight+=weight;
    else if(normalized<-0.015)row.negativeWeight+=weight;
    row.observations.add(observationId);
  }
}
function armxFullResolveResponseEffects(book,currentPly,currentScore){
  if(!book.pendingResponseEffects.length)return;
  const keep=[];
  for(const event of book.pendingResponseEffects){
    if(currentPly<event.resolveAt){keep.push(event);continue;}
    armxFullRecordResponseEffects(
      book,event.pairKeys,currentScore-event.before,event.weight,event.observationId
    );
  }
  book.pendingResponseEffects=keep;
}
function armxFullExtendedEffect(book,feature){
  const row=book&&book.extendedEffects&&book.extendedEffects[feature];
  if(!row||row.weight<ARMX_FULL.minEffectEvidence){
    return {value:0,evidence:row?row.weight:0,consistency:0,observations:row?row.observations:new Set()};
  }
  const value=row.impact/row.weight;
  const directionalWeight=(row.positiveWeight||0)+(row.negativeWeight||0);
  const consistency=directionalWeight
    ?Math.abs((row.positiveWeight||0)-(row.negativeWeight||0))/directionalWeight
    :0;
  return {value,evidence:row.weight,consistency,source:'full',observations:row.observations};
}
function armxFullRecordExtendedEffects(book,features,impact,weight,observationId){
  if(!features||!features.length)return;
  const effectScale=Number(ARMX_PREVIEW.effectScale)||360;
  const normalized=armxFullClamp(impact/effectScale,-1,1);
  for(const feature of features){
    if(!ARMX_FULL_OWN_OUTCOME_FEATURES.includes(feature))continue;
    const row=book.extendedEffects[feature];
    if(!row)continue;
    row.weight+=weight;
    row.impact+=normalized*weight;
    row.impactSq+=normalized*normalized*weight;
    if(normalized>0.015)row.positiveWeight+=weight;
    else if(normalized<-0.015)row.negativeWeight+=weight;
    row.observations.add(observationId);
  }
}
function armxFullResolveExtendedEffects(book,currentPly,currentScore){
  if(!book.pendingExtendedEffects.length)return;
  const keep=[];
  for(const event of book.pendingExtendedEffects){
    if(currentPly<event.resolveAt){keep.push(event);continue;}
    armxFullRecordExtendedEffects(
      book,event.features,currentScore-event.before,event.weight,event.observationId
    );
  }
  book.pendingExtendedEffects=keep;
}
function armxFullOwnExtendedEffect(book,feature){
  const row=book&&book.ourExtendedEffects&&book.ourExtendedEffects[feature];
  if(!row||row.weight<ARMX_FULL.minEffectEvidence){
    return {value:0,evidence:row?row.weight:0,consistency:0,observations:row?row.observations:new Set()};
  }
  const value=row.impact/row.weight;
  const directionalWeight=(row.positiveWeight||0)+(row.negativeWeight||0);
  const consistency=directionalWeight
    ?Math.abs((row.positiveWeight||0)-(row.negativeWeight||0))/directionalWeight
    :0;
  return {value,evidence:row.weight,consistency,source:'full',observations:row.observations};
}
function armxFullRecordOwnExtendedEffects(book,features,impact,weight,observationId){
  if(!features||!features.length)return;
  const effectScale=Number(ARMX_PREVIEW.effectScale)||360;
  const normalized=armxFullClamp(impact/effectScale,-1,1);
  for(const feature of features){
    if(!ARMX_FULL_OWN_OUTCOME_FEATURES.includes(feature))continue;
    const row=book.ourExtendedEffects[feature];
    if(!row)continue;
    row.weight+=weight;
    row.impact+=normalized*weight;
    row.impactSq+=normalized*normalized*weight;
    if(normalized>0.015)row.positiveWeight+=weight;
    else if(normalized<-0.015)row.negativeWeight+=weight;
    row.observations.add(observationId);
  }
}
function armxFullResolveOwnExtendedEffects(book,currentPly,currentScore){
  if(!book.pendingOurExtendedEffects.length)return;
  const keep=[];
  for(const event of book.pendingOurExtendedEffects){
    if(currentPly<event.resolveAt){keep.push(event);continue;}
    armxFullRecordOwnExtendedEffects(
      book,event.features,currentScore-event.before,event.weight,event.observationId
    );
  }
  book.pendingOurExtendedEffects=keep;
}
function armxFullOwnContextEffect(book,stateContext,moveFeature){
  const row=book.ourContextEffects[armxFullResponseKey(stateContext,moveFeature)];
  if(!row||row.weight<ARMX_FULL.minEffectEvidence){
    return {
      value:0,evidence:row?row.weight:0,consistency:0,
      observations:row?row.observations:new Set()
    };
  }
  const directionalWeight=(row.positiveWeight||0)+(row.negativeWeight||0);
  const consistency=directionalWeight
    ?Math.abs((row.positiveWeight||0)-(row.negativeWeight||0))/directionalWeight
    :0;
  return {
    value:row.impact/row.weight,evidence:row.weight,consistency,
    observations:row.observations
  };
}
function armxFullRecordOwnContextEffects(book,pairKeys,impact,weight,observationId){
  if(!pairKeys||!pairKeys.length)return;
  const effectScale=Number(ARMX_PREVIEW.effectScale)||360;
  const normalized=armxFullClamp(impact/effectScale,-1,1);
  for(const key of pairKeys){
    let row=book.ourContextEffects[key];
    if(!row){
      row=book.ourContextEffects[key]={
        weight:0,impact:0,impactSq:0,positiveWeight:0,negativeWeight:0,
        observations:new Set()
      };
    }
    row.weight+=weight;
    row.impact+=normalized*weight;
    row.impactSq+=normalized*normalized*weight;
    if(normalized>0.015)row.positiveWeight+=weight;
    else if(normalized<-0.015)row.negativeWeight+=weight;
    row.observations.add(observationId);
  }
}
function armxFullResolveOwnContextEffects(book,currentPly,currentScore){
  if(!book.pendingOurContextEffects.length)return;
  const keep=[];
  for(const event of book.pendingOurContextEffects){
    if(currentPly<event.resolveAt){keep.push(event);continue;}
    armxFullRecordOwnContextEffects(
      book,event.pairKeys,currentScore-event.before,event.weight,event.observationId
    );
  }
  book.pendingOurContextEffects=keep;
}
function armxFullOwnOutcomeEffect(book,feature){
  // Preview already owns its proven ourEffects subset. Full ARMX's additional
  // signal is intentionally limited to the broader move categories Preview
  // does not use for this candidate-level opponent-handling note.
  return armxFullOwnExtendedEffect(book,feature);
}
function armxFullOutcomeEffect(book,feature){
  const preview=armxFullPreviewEffect(book,'opponentEffects',feature);
  if(preview.evidence>=ARMX_FULL.minEffectEvidence){
    return {...preview,source:'preview'};
  }
  return armxFullExtendedEffect(book,feature);
}
function armxFullPreviewEffect(book,bucketName,feature){
  const profile=book&&book.previewProfile;
  const bucket=profile&&profile[bucketName];
  if(!bucket||!bucket[feature])return {value:0,evidence:0,consistency:0};
  const effect=armxPreviewEffect(bucket,feature);
  return {
    value:Number(effect.value)||0,
    evidence:Number(effect.evidence)||0,
    consistency:1,
    observations:bucket[feature]&&bucket[feature].observations
      ?bucket[feature].observations:new Set(),
  };
}
function armxFullObserveHistoricalOpponent(book,features,available,legalCount,index,stateContexts=new Set()){
  book.opponentMoves++;
  // A forced move says nothing about preference. Keep it out of the tendency
  // notebook while still counting it as an observed opponent move.
  if(legalCount<=1)return [];

  if(book.voluntaryOpponentMoves>=2){
    const probabilities=[];
    for(const feature of features){
      const row=armxFullChoiceRate(book,feature);
      if(row.evidence>=ARMX_FULL.minChoiceEvidence)probabilities.push(row.rate);
    }
    if(probabilities.length){
      const p=armxFullClamp(armxFullAverage(probabilities),0.05,0.95);
      book.surpriseSum+=-Math.log(p);
      book.surpriseWeight++;
    }
  }

  book.voluntaryOpponentMoves++;
  for(const feature of available){
    if(!Object.prototype.hasOwnProperty.call(book.opportunities,feature))continue;
    book.opportunities[feature]=(book.opportunities[feature]||0)+1;
    if(features.has(feature))book.choices[feature]=(book.choices[feature]||0)+1;
  }

  const responseContexts=new Set([...book.lastOurFeatures,...stateContexts]);
  const chosenPairKeys=[];
  for(const contextFeature of responseContexts){
    if(!ARMX_FULL_CONTEXT_FEATURES.includes(contextFeature))continue;
    for(const replyFeature of available){
      if(!ARMX_FULL_NOTE_FEATURES.includes(replyFeature))continue;
      const key=armxFullResponseKey(contextFeature,replyFeature);
      book.responseOpportunities[key]=(book.responseOpportunities[key]||0)+1;
      if(features.has(replyFeature)){
        book.responseChoices[key]=(book.responseChoices[key]||0)+1;
        chosenPairKeys.push(key);
      }
    }
  }
  return chosenPairKeys;
}
function armxFullCachedOpponentLegalMoves(book,previewProfile,index){
  const cached=previewProfile&&previewProfile.opponentLegalMovesByPly
    &&previewProfile.opponentLegalMovesByPly[index];
  return Array.isArray(cached)?cached:book.replay.fastMoves();
}
function armxFullSyncNotebook(game,perspective=game.side,previewProfile=null){
  let books=ARMX_FULL_GAME_NOTES.get(game);
  if(!books){books=new Map();ARMX_FULL_GAME_NOTES.set(game,books);}
  const history=game.historyStack||[];
  const observationStartPly=Math.max(0,Math.trunc(Number(game.armxObservationStartPly)||0));
  let book=books.get(perspective);
  const changedHistory=book&&book.processedPlies>0
    &&history[book.processedPlies-1]!==book.lastHistoryState;
  const changedEmptyPosition=book&&!history.length&&game.fastPositionKey()!==book.initialPositionKey;
  if(!book||history.length<book.processedPlies||changedHistory||changedEmptyPosition
    ||book.observationStartPly!==observationStartPly){
    book=armxFullNewNotebook(perspective,game,observationStartPly,previewProfile);
    books.set(perspective,book);
  }
  book.previewProfile=previewProfile||book.previewProfile;

  while(book.processedPlies<history.length){
    const index=book.processedPlies;
    const state=history[index],move=state&&state.move;
    if(!move)break;

    const actor=book.replay.side;
    const startedOwnEffects=[];
    if(index>=observationStartPly){
      const features=armxFullMoveFeatures(book.replay,move);
      if(actor===-perspective){
        const extendedChosen=Array.from(features).filter(
          feature=>ARMX_FULL_OWN_OUTCOME_FEATURES.includes(feature)
        );
        if(extendedChosen.length){
          book.pendingExtendedEffects.push({
            features:extendedChosen,before:book.currentScore,observationId:index,
            resolveAt:index+1,weight:1,
          });
        }
        const stride=Math.max(1,ARMX_FULL.opportunityScanStride||1);
        const sampleOpportunity=(book.opponentMoves%stride)===0;
        if(sampleOpportunity){
          const legal=armxFullCachedOpponentLegalMoves(
            book,book.previewProfile,index
          );
          const available=new Set(features);
          for(const option of legal){
            for(const feature of armxFullPredictiveMoveFeatures(book.replay,option)){
              available.add(feature);
            }
          }
          const stateContexts=armxFullStateContexts(book.replay,perspective);
          const pairKeys=armxFullObserveHistoricalOpponent(
            book,features,available,legal.length,index,stateContexts
          );
          if(pairKeys.length){
            book.pendingResponseEffects.push({
              pairKeys,before:book.currentScore,observationId:index,
              resolveAt:index+1,weight:1,
            });
          }
        }else{
          // Preview still observes its proven subset every move. Full ARMX samples
          // the broader legal-option set to stay lightweight without inventing
          // preference evidence on unsampled turns.
          book.opponentMoves++;
        }
      }else if(actor===perspective){
        const ownExtended=Array.from(features).filter(
          feature=>ARMX_FULL_OWN_OUTCOME_FEATURES.includes(feature)
        );
        if(ownExtended.length){
          const ownEffect={
            features:ownExtended,before:null,observationId:index,
            resolveAt:index+2,weight:1,
          };
          book.pendingOurExtendedEffects.push(ownEffect);
          startedOwnEffects.push(ownEffect);

          const afterContexts=armxFullStateContextsAfterMove(
            book.replay,move,book.perspective
          );
          const contextPairs=[];
          for(const stateContext of afterContexts){
            if(!ARMX_FULL_STATE_CONTEXTS.includes(stateContext))continue;
            for(const moveFeature of ownExtended){
              contextPairs.push(armxFullResponseKey(stateContext,moveFeature));
            }
          }
          if(contextPairs.length){
            const contextEffect={
              pairKeys:contextPairs,before:null,observationId:index,
              resolveAt:index+2,weight:1,
            };
            book.pendingOurContextEffects.push(contextEffect);
            startedOwnEffects.push(contextEffect);
          }
        }
        book.lastOurFeatures=new Set(features);
      }
    }

    book.replay.fastApply(move);
    book.currentScore=armxPreviewStateSnapshot(book.replay,perspective).score;
    for(const event of startedOwnEffects)event.before=book.currentScore;
    book.processedPlies++;
    book.lastHistoryState=state;
    armxFullResolveResponseEffects(book,book.processedPlies,book.currentScore);
    armxFullResolveExtendedEffects(book,book.processedPlies,book.currentScore);
    armxFullResolveOwnExtendedEffects(book,book.processedPlies,book.currentScore);
    armxFullResolveOwnContextEffects(book,book.processedPlies,book.currentScore);
  }
  armxFullResolveResponseEffects(book,book.processedPlies,book.currentScore);
  armxFullResolveExtendedEffects(book,book.processedPlies,book.currentScore);
  armxFullResolveOwnExtendedEffects(book,book.processedPlies,book.currentScore);
  armxFullResolveOwnContextEffects(book,book.processedPlies,book.currentScore);
  return book;
}
function armxFullNotebookMaturity(book){
  const moveMaturity=armxFullClamp(book.voluntaryOpponentMoves/ARMX_FULL.matureOpponentMoves,0,1);
  let broadFeatures=0;
  for(const feature of ARMX_FULL_NOTE_FEATURES){
    if((book.opportunities[feature]||0)>=ARMX_FULL.minChoiceEvidence)broadFeatures++;
  }
  const breadth=armxFullClamp(broadFeatures/10,0,1);
  return armxFullClamp(moveMaturity*0.72+breadth*0.28,0,1);
}
function armxFullNotebookSummary(book){
  const rows=[];
  for(const feature of ARMX_FULL_NOTE_FEATURES){
    const choice=armxFullChoiceRate(book,feature);
    const effect=armxFullOutcomeEffect(book,feature);
    const frequencyEvidence=Math.min(1,choice.evidence/8);
    const importance=frequencyEvidence*Math.min(0.75,choice.rate)
      +Math.abs(effect.value)*Math.min(1,effect.evidence/4);
    if(choice.evidence>=ARMX_FULL.minChoiceEvidence||Math.abs(effect.value)>=0.10){
      rows.push({
        feature,
        choices:book.choices[feature]||0,
        opportunities:book.opportunities[feature]||0,
        choiceRate:choice.rate,choiceEvidence:choice.evidence,
        effect:effect.value,effectEvidence:effect.evidence,
        effectConsistency:effect.consistency||0,importance,
      });
    }
  }
  rows.sort((a,b)=>b.importance-a.importance);
  return rows.slice(0,10);
}
function armxFullRawFrequency(book,feature){
  const opportunities=book&&book.opportunities&&book.opportunities[feature]||0;
  return opportunities?(book.choices[feature]||0)/opportunities:0;
}
function armxFullFeaturePreference(book,feature){
  const row=armxFullChoiceRate(book,feature);
  if(row.evidence<ARMX_FULL.minChoiceEvidence)return 0;
  const confidence=armxFullClamp(row.evidence/10,0,1);
  const rate=armxFullRawFrequency(book,feature);
  const pieceFeatures=['pawnMove','knightMove','bishopMove','rookMove','queenMove','kingMove'];
  if(pieceFeatures.includes(feature)){
    let weightedRate=0,totalWeight=0;
    for(const name of pieceFeatures){
      const observed=armxFullChoiceRate(book,name);
      if(observed.evidence<ARMX_FULL.minChoiceEvidence)continue;
      const weight=Math.min(12,observed.evidence);
      weightedRate+=observed.rate*weight;
      totalWeight+=weight;
    }
    const priorWeight=ARMX_FULL.pieceBaselinePriorWeight;
    const opponentBaseline=totalWeight
      ?(ARMX_FULL.pieceBaselinePrior*priorWeight+weightedRate)/(priorWeight+totalWeight)
      :ARMX_FULL.pieceBaselinePrior;
    return armxFullClamp((rate-opponentBaseline)*1.8,-1,1)*confidence;
  }
  if(feature==='advance'||feature==='retreat'){
    const other=armxFullRawFrequency(book,feature==='advance'?'retreat':'advance');
    return armxFullClamp((rate-other)*1.35,-1,1)*confidence;
  }
  if(feature==='kingside'||feature==='queenside'){
    const other=armxFullRawFrequency(book,feature==='kingside'?'queenside':'kingside');
    return armxFullClamp((rate-other)*1.15,-1,1)*confidence;
  }
  // The useful note is conditional: when this behavior was actually available,
  // how often did this opponent choose it?
  return armxFullClamp((row.rate-0.5)*2,-1,1)*confidence;
}
function armxFullPolicyFeatureScore(book,features){
  let score=0,evidence=0;
  for(const feature of features){
    if(!ARMX_FULL_NOTE_FEATURES.includes(feature))continue;
    const preference=armxFullFeaturePreference(book,feature);
    if(!preference)continue;
    score+=preference;
    evidence+=Math.min(1,(book.opportunities[feature]||0)/8);
  }
  return evidence?score/Math.sqrt(evidence):0;
}
function armxFullLearnedWeightDelta(book,feature,scale=1){
  return armxFullFeaturePreference(book,feature)*scale;
}
function armxFullCompiledPolicyWeights(previewWeights,book){
  const weights=new Float64Array(previewWeights||13);
  const add=(index,value)=>{
    const delta=value*ARMX_FULL.policyWeightDeltaScale;
    weights[index]=armxFullClamp((weights[index]||0)+delta,-6,6);
  };
  add(0,armxFullLearnedWeightDelta(book,'pawnMove',1.35));
  add(1,armxFullLearnedWeightDelta(book,'knightMove',1.35));
  add(2,armxFullLearnedWeightDelta(book,'bishopMove',1.35));
  add(3,armxFullLearnedWeightDelta(book,'rookMove',1.20));
  add(4,armxFullLearnedWeightDelta(book,'queenMove',1.20));
  add(5,armxFullLearnedWeightDelta(book,'kingMove',1.10));
  add(6,armxFullLearnedWeightDelta(book,'centralize',1.15));
  add(8,armxFullLearnedWeightDelta(book,'advance',1.45)-armxFullLearnedWeightDelta(book,'retreat',0.85));
  add(9,armxFullLearnedWeightDelta(book,'castle',1.55));
  add(10,armxFullLearnedWeightDelta(book,'development',1.45));
  add(11,armxFullLearnedWeightDelta(book,'center',1.35));
  add(12,armxFullLearnedWeightDelta(book,'pawnPush',1.10)+armxFullLearnedWeightDelta(book,'advance',0.55));
  return weights;
}
function armxFullPreviewPolicyFromSyncedProfile(profile,perspective){
  const model=profile&&profile.quietPolicy;
  if(!model||model.count<ARMX_PREVIEW.quietChoiceMinObservations)return null;
  const weights=new Float64Array(model.weights);
  let cache=null;
  const score=move=>{
    if(!cache)cache=new Map();
    const key=move.from|(move.to<<6)|(move.piece<<12)
      |((move.promotion||0)<<15)|((move.flags||0)<<18);
    let value=cache.get(key);
    if(value===undefined){
      value=armxPreviewQuietLogit(armxPreviewQuietFeatures(move,-perspective),weights);
      cache.set(key,value);
    }
    return value;
  };
  const uncertainty=armxPreviewClamp(
    -(model.qualityWeight?model.qualitySum/model.qualityWeight:0)
      /ARMX_PREVIEW.predictionSurpriseScale,0,1
  );
  const searchBudget=SF55C.nodes+Math.round(ARMX_PREVIEW.maxExtraSearchNodes*uncertainty)
    +Math.round(ARMX_PREVIEW.evidenceSearchNodes
      *Math.min(1,model.count/ARMX_PREVIEW.fullSearchEvidence));
  return {
    observations:model.count,
    searchBudget,
    maxDepth:SF55C.maxDepth+ARMX_PREVIEW.maxExtraSearchDepth,
    weights,
    priority:move=>Math.round(300*score(move)),
    isLowPriority:move=>score(move)<0,
  };
}
function armxFullOpponentPolicy(game,perspective=game.side,_style='artemis'){
  // Style is deliberately ignored: all three models receive the same Full ARMX.
  const previewProfile=armxPreviewSyncProfile(game,perspective);
  // Reuse the already-synced frozen Preview profile inside Full ARMX. This
  // reproduces Preview's policy math without a second profile sync.
  const preview=armxFullPreviewPolicyFromSyncedProfile(previewProfile,perspective);
  const book=armxFullSyncNotebook(game,perspective,previewProfile);
  const maturity=armxFullNotebookMaturity(book);
  const noteSummary=armxFullNotebookSummary(book);
  const noteUsefulness=armxFullClamp(
    noteSummary.reduce((sum,row)=>sum+row.importance,0)/3.5,0,1
  );
  const learnedStrength=maturity*noteUsefulness;
  const surprise=book.surpriseWeight
    ?armxFullClamp((book.surpriseSum/book.surpriseWeight-0.45)/1.4,0,1):0;

  const previewSearchBudget=preview&&Number.isFinite(preview.searchBudget)
    ?preview.searchBudget:ARMX_FULL.baseSearchNodes;
  const extraSearchNodes=Math.round(
    ARMX_FULL.maxEvidenceSearchNodes*learnedStrength
      +ARMX_FULL.maxSurpriseSearchNodes*surprise
  );
  const earnedExtraNodes=Math.min(ARMX_FULL.maxExtraNodes,extraSearchNodes);
  const searchBudget=previewSearchBudget+earnedExtraNodes;
  // Extra root breadth is expensive and can dilute depth. Unlock the fourth
  // finalist only when the opponent notebook is genuinely mature/useful.
  const breadthEvidence=learnedStrength*(0.85+0.15*surprise);
  const rootWidth=ARMX_FULL.baseRootWidth
    +(breadthEvidence>=ARMX_FULL.rootBreadthEvidenceThreshold
      ?Math.min(1,ARMX_FULL.maxRootWidth-ARMX_FULL.baseRootWidth):0);
  const previewDepth=preview&&Number.isFinite(preview.maxDepth)
    ?preview.maxDepth:ARMX_FULL.baseDepth;
  const maxDepth=Math.min(
    SF55C.maxDepth+Math.min(2,ARMX_FULL.maxExtraDepth),
    previewDepth+(learnedStrength>=ARMX_FULL.rootBreadthEvidenceThreshold?1:0)
  );

  const previewWeights=preview&&preview.weights?preview.weights:new Float64Array(13);
  const compiledWeights=new Float64Array(previewWeights);
  const policyEvidenceScale=0;
  const cache=new Map();
  const side=-perspective;
  const notePriority=move=>{
    const key=move.from|(move.to<<6)|((move.piece||0)<<12)|((move.promotion||0)<<15)|((move.flags||0)<<18);
    if(cache.has(key))return cache.get(key);
    const value=Math.round(
      ARMX_FULL.policyPriorityScale*policyEvidenceScale
        *armxFullPolicyFeatureScore(book,armxFullCheapMoveFeatures(move,side))
    );
    cache.set(key,value);
    return value;
  };
  const previewPriority=preview&&typeof preview.priority==='function'?preview.priority:()=>0;
  book.lastPolicyTelemetry={
    maturity,noteUsefulness,learnedStrength,surprise,searchBudget,maxDepth,rootWidth,
    voluntaryObservations:book.voluntaryOpponentMoves,
  };

  return {
    model:ARMX_FULL.name,
    version:ARMX_FULL.version,
    observations:book.opponentMoves,
    voluntaryObservations:book.voluntaryOpponentMoves,
    maturity,
    noteUsefulness,
    learnedStrength,
    noteBreadth:noteSummary.length,
    searchBudget,
    maxDepth,
    maxExtraNodes:ARMX_FULL.maxExtraNodes,
    maxExtraDepth:ARMX_FULL.maxExtraDepth,
    rootWidth,
    predictionSurprise:surprise,
    weights:compiledWeights,
    priority:move=>previewPriority(move)+notePriority(move),
    isLowPriority:move=>{
      const previewLow=preview&&typeof preview.isLowPriority==='function'&&preview.isLowPriority(move);
      // Preview owns hard low-priority pruning. Full notes only nudge ordering;
      // they do not independently suppress replies at this small correction scale.
      return previewLow;
    },
  };
}
function armxFullCandidateResponseReport(
  game,entry,book,previewReport,style='artemis',allowExtendedReplyScan=true,hostScore=0
){
  const contextFeatures=new Set(previewReport&&previewReport.features||[]);
  for(const feature of armxFullPredictiveMoveFeatures(game,entry.raw))contextFeatures.add(feature);
  for(const context of armxFullStateContextsAfterMove(game,entry.raw,book.perspective)){
    contextFeatures.add(context);
  }

  const previewReplyFeatures=new Set(ARMX_PREVIEW_REPLY_FEATURES||[]);
  const knownPreviewAvailable=new Set(previewReport&&previewReport.replyFeaturesAvailable||[]);
  const styleProfile=ARMX_FULL.styleProfiles[style]||ARMX_FULL.styleProfiles.artemis;

  const extendedOutcomeFeatures=ARMX_FULL_EXTENDED_REPLY_FEATURES.filter(feature=>{
    if((book.opportunities[feature]||0)<ARMX_FULL.minChoiceEvidence)return false;
    const effect=armxFullOutcomeEffect(book,feature);
    if(effect.source==='preview')return effect.evidence>=ARMX_FULL.minEffectEvidence;
    return effect.evidence>=ARMX_FULL.fullOnlyOutcomeMinEvidence
      &&effect.consistency>=ARMX_FULL.fullOnlyOutcomeMinConsistency;
  });
  const needsCoreReplyScan=allowExtendedReplyScan&&extendedOutcomeFeatures.length>0;
  const styleRange=Math.max(1,Number(styleProfile.advantageRange)||580);
  const styleAhead=armxFullClamp(
    (Number(hostScore)-(Number(styleProfile.aheadThreshold)||0))/styleRange,0,1
  );
  const styleBehind=armxFullClamp(
    (-Number(hostScore)-(Number(styleProfile.behindThreshold)||0))/styleRange,0,1
  );
  const effectiveReplyCompression=(Number(styleProfile.replyCompressionWeight)||0)
    +styleAhead*(Number(styleProfile.aheadReplyCompressionWeight)||0)
    +styleBehind*(Number(styleProfile.behindReplyCompressionWeight)||0);
  const needsReplyCount=Math.abs(effectiveReplyCompression)>=0.08;
  const needsReplySafety=Boolean(
    styleProfile.opponentForcingReplyWeight||styleProfile.behindForcingReplyWeight
      ||styleProfile.opponentKingAttackReplyWeight||styleProfile.behindKingAttackReplyWeight
      ||styleProfile.opponentCaptureReplyWeight||styleProfile.behindCaptureReplyWeight
  );
  const effectiveRepetitionWeight=(Number(styleProfile.repetitionWeight)||0)
    +styleAhead*(Number(styleProfile.aheadRepetitionWeight)||0)
    +styleBehind*(Number(styleProfile.behindRepetitionWeight)||0);
  const needsRepetition=Math.abs(effectiveRepetitionWeight)>=0.08;

  let repetitionPressure=0,replyCount=0;
  let forcingReplyRate=0,kingAttackReplyRate=0,captureReplyRate=0;
  let actualReplyAvailable=null,replyFeatureCounts=null;

  if(needsCoreReplyScan||needsReplyCount||needsReplySafety||needsRepetition){
    const historyDepth=game.historyStack.length;
    try{
      game.fastApply(entry.raw);
      let replies=null;
      if(needsCoreReplyScan||needsReplyCount||needsReplySafety){
        replies=game.fastMoves();
        replyCount=replies.length;
      }
      if(replies){
        actualReplyAvailable=new Set();
        replyFeatureCounts=Object.create(null);
        let forcing=0,kingAttack=0,captures=0;
        for(const reply of replies){
          const replyFeatures=armxFullPredictiveMoveFeatures(game,reply);
          for(const feature of replyFeatures){
            if(!ARMX_FULL_NOTE_FEATURES.includes(feature))continue;
            actualReplyAvailable.add(feature);
            replyFeatureCounts[feature]=(replyFeatureCounts[feature]||0)+1;
          }

          if(needsReplySafety){
            if(replyFeatures.has('forcing'))forcing++;
            if(replyFeatures.has('kingAttack'))kingAttack++;
            if(replyFeatures.has('capture'))captures++;
          }
        }
        if(needsReplySafety&&replyCount){
          forcingReplyRate=forcing/replyCount;
          kingAttackReplyRate=kingAttack/replyCount;
          captureReplyRate=captures/replyCount;
        }
      }
      if(needsRepetition){
        const key=game.fastPositionKey();
        const count=game.positionCounts&&game.positionCounts.get(key)||0;
        repetitionPressure=armxFullClamp(Math.max(0,count-1)/2,0,1);
      }
    }finally{
      while(game.historyStack.length>historyDepth)game.fastUndo();
    }
  }

  let contextualOutcome=0,preferenceSignal=0,evidence=0;
  const independentObservations=new Set();
  const recordObservations=observations=>{
    for(const observation of observations||[])independentObservations.add(observation);
  };
  const usefulReplyFeatures=ARMX_FULL_NOTE_FEATURES.filter(feature=>{
    if((book.opportunities[feature]||0)<ARMX_FULL.minChoiceEvidence)return false;
    if(actualReplyAvailable)return actualReplyAvailable.has(feature);
    return previewReplyFeatures.has(feature)&&knownPreviewAvailable.has(feature);
  });

  // Full ARMX extends Preview's candidate model to broader reply behaviors.
  // This term is still entirely opponent-derived: tendency when available ×
  // observed outcome when this opponent actually chose that behavior.
  if(actualReplyAvailable&&replyCount){
    for(const feature of extendedOutcomeFeatures){
      if(!actualReplyAvailable.has(feature))continue;
      const choice=armxFullChoiceRate(book,feature);
      const effect=armxFullOutcomeEffect(book,feature);
      if(choice.evidence<ARMX_FULL.minChoiceEvidence
          ||effect.evidence<ARMX_FULL.minEffectEvidence)continue;
      const choiceConfidence=armxFullClamp(choice.evidence/8,0,1);
      const effectConfidence=armxFullClamp(effect.evidence/6,0,1);
      const share=armxFullClamp((replyFeatureCounts[feature]||0)/replyCount,0,1);
      const availabilityWeight=0.55+0.45*armxFullClamp(share*2.5,0,1);
      const sourceScale=effect.source==='full'
        ?ARMX_FULL.fullOnlyOutcomeScale*Math.max(0,effect.consistency||0):1;
      const contribution=choice.rate*choice.rate*effect.value
        *choiceConfidence*effectConfidence*availabilityWeight
        *ARMX_FULL.extendedReplyOutcomeScale*sourceScale;
      contextualOutcome+=contribution;
      recordObservations(effect.observations);
      evidence+=Math.min(1.5,(choice.evidence*0.12+effect.evidence*0.18))
        *Math.max(0.25,choice.rate)*availabilityWeight;
    }
  }

  // Context-specific response notes answer a different question: after *this
  // kind of move / in this phase*, does this opponent choose the reply behavior
  // more or less often than its own normal baseline?
  for(const contextFeature of contextFeatures){
    if(!ARMX_FULL_CONTEXT_FEATURES.includes(contextFeature))continue;
    for(const replyFeature of usefulReplyFeatures){
      const conditional=armxFullConditionalRate(book,contextFeature,replyFeature);
      const stateContext=ARMX_FULL_STATE_CONTEXTS.includes(contextFeature);
      const richContext=ARMX_FULL_RICH_CONTEXTS.includes(contextFeature);
      const minimumEvidence=stateContext
        ?ARMX_FULL.stateContextMinEvidence
        :(richContext?ARMX_FULL.richContextMinEvidence:ARMX_FULL.minChoiceEvidence);
      if(conditional.evidence<minimumEvidence)continue;
      const baseline=armxFullChoiceRate(book,replyFeature);
      const delta=conditional.rate-baseline.rate;
      const confidence=armxFullClamp(conditional.evidence/8,0,1);
      const contextScale=stateContext
        ?ARMX_FULL.stateContextScale:(richContext?ARMX_FULL.richContextScale:1);
      if(Math.abs(delta)<0.025)continue;

      preferenceSignal+=delta*confidence*contextScale;
      evidence+=confidence*contextScale;

      const contextEffect=armxFullResponseEffect(book,contextFeature,replyFeature);
      if(contextEffect.evidence>=ARMX_FULL.responseEffectMinEvidence
          &&contextEffect.consistency>=ARMX_FULL.responseEffectMinConsistency){
        const globalEffect=armxFullOutcomeEffect(book,replyFeature);
        const effectConfidence=armxFullClamp(
          (contextEffect.evidence-ARMX_FULL.responseEffectMinEvidence+1)/6,0,1
        )*armxFullClamp(contextEffect.consistency,0,1);
        const baselineExpected=globalEffect.evidence>=ARMX_FULL.minEffectEvidence
          ?baseline.rate*baseline.rate*globalEffect.value:0;
        const contextExpected=conditional.rate*conditional.rate*contextEffect.value;
        // Context-specific outcomes are powerful but noisy. They only earn a
        // bounded incremental vote after repeated independent observations.
        contextualOutcome+=(contextExpected-baselineExpected)
          *confidence*effectConfidence*contextScale*ARMX_FULL.responseEffectScale;
        recordObservations(contextEffect.observations);
        evidence+=0.35*effectConfidence*contextScale;
      }
    }
  }

  let ownOutcome=0,ownOutcomeWeight=0;
  for(const feature of contextFeatures){
    if(!ARMX_FULL_NOTE_FEATURES.includes(feature))continue;
    const effect=armxFullOwnOutcomeEffect(book,feature);
    const enough=effect.evidence>=ARMX_FULL.ownOutcomeMinEvidence
      &&effect.consistency>=ARMX_FULL.ownOutcomeMinConsistency;
    if(!enough)continue;
    const sourceScale=ARMX_FULL.fullOnlyOutcomeScale*Math.max(0,effect.consistency||0);
    const confidence=armxFullClamp(effect.evidence/6,0,1)*sourceScale;
    if(confidence<=0)continue;
    ownOutcome+=effect.value*confidence;
    ownOutcomeWeight+=confidence;
    recordObservations(effect.observations);
  }
  if(ownOutcomeWeight){
    ownOutcome/=ownOutcomeWeight;
    evidence+=Math.min(1.5,0.45*ownOutcomeWeight);
  }

  let ownContextOutcome=0,ownContextWeight=0;
  const stateContexts=Array.from(contextFeatures).filter(
    feature=>ARMX_FULL_STATE_CONTEXTS.includes(feature)
  );
  const moveContexts=Array.from(contextFeatures).filter(
    feature=>ARMX_FULL_OWN_OUTCOME_FEATURES.includes(feature)
  );
  for(const stateContext of stateContexts){
    for(const moveFeature of moveContexts){
      const effect=armxFullOwnContextEffect(book,stateContext,moveFeature);
      if(effect.evidence<ARMX_FULL.ownContextOutcomeMinEvidence
          ||effect.consistency<ARMX_FULL.ownContextOutcomeMinConsistency)continue;
      const confidence=armxFullClamp(effect.evidence/5,0,1)
        *armxFullClamp(effect.consistency,0,1);
      ownContextOutcome+=effect.value*confidence;
      ownContextWeight+=confidence;
      recordObservations(effect.observations);
    }
  }
  if(ownContextWeight){
    ownContextOutcome/=ownContextWeight;
    evidence+=Math.min(1.25,0.40*ownContextWeight);
  }

  return {
    contextFeatures:Array.from(contextFeatures),
    expectedOpponentOutcome:contextualOutcome,
    opponentPreferenceSignal:preferenceSignal,
    ownOutcome,
    ownContextOutcome,
    evidence:Math.min(book.opponentMoves,evidence,independentObservations.size),
    replyCount,
    forcingReplyRate,
    kingAttackReplyRate,
    captureReplyRate,
    repetitionPressure,
    actualReplyFeatures:actualReplyAvailable?Array.from(actualReplyAvailable):[],
  };
}
function armxFullOpponentTendencies(book){
  // Specialist classification uses the opponent's observed voluntary move mix.
  // The core prediction model remains opportunity-conditioned; this classifier
  // answers the narrower question "what kind of opponent have they actually
  // been in this game?" and is much less distorted by rare move categories.
  const observations=Math.max(0,Number(book&&book.voluntaryOpponentMoves)||0);
  const observed=feature=>observations
    ?(Number(book.choices&&book.choices[feature])||0)/observations:0;
  const confidence=armxFullClamp(observations/8,0,1);

  const quiet=observed('quiet');
  const retreat=observed('retreat');
  const capture=observed('capture');
  const trade=observed('trade');
  const simplify=observed('simplify');
  const check=observed('check');
  const kingAttack=observed('kingAttack');

  // A defensive/patient signature is not merely "quiet": it also avoids
  // forcing moves and simplification while preserving retreating flexibility.
  const patientRaw=
    0.90*quiet+0.45*retreat
      -0.55*capture-0.35*trade-0.40*simplify
      -0.70*check-0.55*kingAttack-0.30;
  const aggressiveRaw=
    0.55*capture+0.35*trade+0.40*simplify
      +0.70*check+0.55*kingAttack
      -0.70*quiet-0.20*retreat+0.10;
  return {
    patient:armxFullClamp(patientRaw*confidence,-1,1),
    aggressive:armxFullClamp(aggressiveRaw*confidence,-1,1),
  };
}
function armxFullStyleAdjustment(game,entry,response,style,hostBest,book){
  const profile=ARMX_FULL.styleProfiles[style]||ARMX_FULL.styleProfiles.artemis;
  if(!profile.baseScale)return {signal:0,scale:0,adjustment:0};
  const features=response.contextFeatures||[];
  const hostScore=Number(hostBest&&hostBest.score)||0;
  // Same style mechanism for every sibling; personality lives only in numbers.
  const advantageRange=Math.max(1,Number(profile.advantageRange)||580);
  const ahead=armxFullClamp(
    (hostScore-(Number(profile.aheadThreshold)||0))/advantageRange,0,1
  );
  const behind=armxFullClamp(
    (-hostScore-(Number(profile.behindThreshold)||0))/advantageRange,0,1
  );

  let signal=0;
  for(const feature of features){
    signal+=(profile.weights[feature]||0)
      +ahead*(profile.aheadWeights[feature]||0)
      +behind*(profile.behindWeights[feature]||0);
  }

  const replyCount=Number(response.replyCount)||0;
  const compression=replyCount?armxFullClamp((24-replyCount)/18,-1,1):0;
  const effectiveCompressionWeight=(Number(profile.replyCompressionWeight)||0)
    +ahead*(Number(profile.aheadReplyCompressionWeight)||0)
    +behind*(Number(profile.behindReplyCompressionWeight)||0);
  signal+=effectiveCompressionWeight*compression;
  signal+=((profile.opponentForcingReplyWeight||0)
      +behind*(profile.behindForcingReplyWeight||0))
    *(Number(response.forcingReplyRate)||0);
  signal+=((profile.opponentKingAttackReplyWeight||0)
      +behind*(profile.behindKingAttackReplyWeight||0))
    *(Number(response.kingAttackReplyRate)||0);
  signal+=((profile.opponentCaptureReplyWeight||0)
      +behind*(profile.behindCaptureReplyWeight||0))
    *(Number(response.captureReplyRate)||0);
  const captured=entry&&entry.raw?(ARMX_PREVIEW_PIECE_VALUES[entry.raw.captured||0]||0)/500:0;
  signal+=profile.capturedValueWeight*captured;
  const repetitionPressure=Number(response.repetitionPressure)||0;
  signal+=repetitionPressure*(profile.repetitionWeight
    +ahead*profile.aheadRepetitionWeight+behind*profile.behindRepetitionWeight);
  const halfmovePressure=armxFullClamp(((Number(game.halfmove)||0)-18)/62,0,1);
  if(features.includes('pawnMove')){
    signal+=halfmovePressure*(profile.pawnClockResetWeight||0);
  }
  const entryScore=entry&&Number.isFinite(entry.score)?entry.score:hostScore;
  const candidateHostGap=Math.max(0,hostScore-entryScore);
  signal+=ahead*(profile.advantageDelayWeight||0)*armxFullClamp(candidateHostGap/180,0,1);

  const observedPlies=Math.max(0,(game.historyStack?game.historyStack.length:0)
    -Math.max(0,Math.trunc(Number(game.armxObservationStartPly)||0)));
  const target=Math.max(1,profile.paceTargetPlies);
  const phase=observedPlies/target;
  const paceMultiplier=1
    +profile.earlyBoost*Math.max(0,1-phase)
    +profile.lateBoost*Math.max(0,phase-1);

  const tendencies=armxFullOpponentTendencies(book);
  const patient=Math.max(0,tendencies.patient);
  const aggressive=Math.max(0,tendencies.aggressive);
  const patientThreshold=Number(profile.patientPressureThreshold)||0;
  const patientRange=Math.max(0.01,Number(profile.patientPressureRange)||1);
  const activatedPatient=armxFullClamp((patient-patientThreshold)/patientRange,0,1);
  const forcingCandidate=(features.includes('forcing')?1:0)
    +(features.includes('check')?0.65:0)
    +(features.includes('kingAttack')?0.45:0);
  const defensiveCandidate=(features.includes('quiet')?0.75:0)
    +(features.includes('retreat')?0.55:0)
    +(features.includes('castle')?0.70:0)
    -(features.includes('forcing')?0.35:0);
  signal+=activatedPatient*(profile.patientPressureWeight||0)*forcingCandidate;
  signal+=aggressive*(profile.aggressiveDefenseWeight||0)*defensiveCandidate;

  const opponentMultiplier=1
    +profile.patientOpponentScale*patient
    +profile.aggressiveOpponentScale*aggressive;
  const positionMultiplier=1+profile.aheadScale*ahead+profile.behindScale*behind;
  const scale=profile.baseScale*Math.max(0.15,paceMultiplier)*positionMultiplier*opponentMultiplier;
  const max=ARMX_FULL.maxStyleAdjustment[style]||0;
  return {
    signal,scale,adjustment:armxFullClamp(signal*scale,-max,max),
    tendencies,activatedPatient,compression,effectiveCompressionWeight,repetitionPressure,
    forcingReplyRate:Number(response.forcingReplyRate)||0,
    kingAttackReplyRate:Number(response.kingAttackReplyRate)||0,
    captureReplyRate:Number(response.captureReplyRate)||0,
  };
}
function armxFullMateScale(entry){
  if(!entry)return false;
  const mate=typeof STONEFISH_V5_PRO_MATE==='number'?STONEFISH_V5_PRO_MATE
    :(typeof STONEFISH_V5_MATE==='number'?STONEFISH_V5_MATE:20000000);
  return (Number.isFinite(entry.deep)&&Math.abs(entry.deep)>=mate*0.9)
    ||(Number.isFinite(entry.score)&&Math.abs(entry.score)>=mate*0.9);
}
function armxFullReview(game,finished,style='artemis',perspective=game.side){
  let book=armxFullSyncNotebook(game,perspective);
  let previewProfile=book.previewProfile;
  if(!previewProfile){
    previewProfile=armxPreviewSyncProfile(game,perspective);
    book=armxFullSyncNotebook(game,perspective,previewProfile);
  }
  const maturity=armxFullNotebookMaturity(book);
  const candidates=(finished||[]).filter(entry=>entry&&Number.isFinite(entry.score))
    .slice(0,ARMX_FULL.candidateLimit);
  if(!candidates.length)return {reports:[],winner:null,book,maturity};

  const hostBest=candidates[0];
  const extendedScanStride=Math.max(1,ARMX_FULL.extendedReplyScanStride||1);
  const scanExtendedThisMove=(book.opponentMoves%extendedScanStride)===0;
  const reports=candidates.map((entry,index)=>{
    const previewReport=armxPreviewCandidateReport(game,entry,previewProfile);
    const allowExtendedReplyScan=scanExtendedThisMove
      &&index<ARMX_FULL.extendedReplyScanCandidates;
    const response=armxFullCandidateResponseReport(
      game,entry,book,previewReport,style,allowExtendedReplyScan,hostBest.score
    );

    // Preview is the proven subset. Full ARMX adds only contextual information
    // that Preview does not already encode, avoiding double-counted evidence.
    const previewAdjustment=(Number(previewReport.adjustment)||0)*ARMX_FULL.previewDecisionGain;
    const noteConfidence=armxFullClamp(response.evidence/ARMX_FULL.fullConfidenceEvidence,0,1);
    const learnedSignal=response.expectedOpponentOutcome
      +ARMX_FULL.ownOutcomeScale*(Number(response.ownOutcome)||0)
      +ARMX_FULL.ownContextOutcomeScale*(Number(response.ownContextOutcome)||0);
    const noteAdjustment=armxFullClamp(
      learnedSignal*ARMX_FULL.fullNoteScale*noteConfidence*maturity,
      -ARMX_FULL.maxNoteAdjustment,ARMX_FULL.maxNoteAdjustment
    );
    const adaptiveAdjustment=previewAdjustment+noteAdjustment;

    const styleResult=armxFullStyleAdjustment(game,entry,response,style,hostBest,book);
    const hostGap=hostBest.score-entry.score;
    const deepSacrifice=Number.isFinite(hostBest.deep)&&Number.isFinite(entry.deep)
      ?hostBest.deep-entry.deep:hostGap;
    const styleProfile=ARMX_FULL.styleProfiles[style]||ARMX_FULL.styleProfiles.artemis;
    const hostScore=Number(hostBest&&hostBest.score)||0;
    const advantageRange=Math.max(1,Number(styleProfile.advantageRange)||580);
    const ahead=armxFullClamp(
      (hostScore-(Number(styleProfile.aheadThreshold)||0))/advantageRange,0,1
    );
    const behind=armxFullClamp(
      (-hostScore-(Number(styleProfile.behindThreshold)||0))/advantageRange,0,1
    );
    const allowedHostGap=styleProfile.maxHostGap
      +ahead*(styleProfile.aheadHostGapBonus||0)
      +behind*(styleProfile.behindHostGapBonus||0);
    const allowedDeepSacrifice=styleProfile.maxDeepSacrifice
      +ahead*(styleProfile.aheadDeepGapBonus||0)
      +behind*(styleProfile.behindDeepGapBonus||0);
    const protectedTruth=armxFullMateScale(hostBest)||armxFullMateScale(entry);
    const aheadSafetyFloor=Number.isFinite(styleProfile.aheadCandidateFloor)
      ?styleProfile.aheadCandidateFloor:-Infinity;
    const keepsWinningMargin=!ahead||Number(entry.score)>=aheadSafetyFloor;
    const objectiveEligible=entry===hostBest||(!protectedTruth&&keepsWinningMargin
      &&hostGap<=allowedHostGap&&deepSacrifice<=allowedDeepSacrifice);

    return {
      raw:entry.raw,
      hostScore:entry.score,
      hostDeep:entry.deep,
      adjustment:adaptiveAdjustment,
      signal:Number(previewReport.signal)||0,
      confidence:Number(previewReport.confidence)||0,
      evidence:Number(previewReport.evidence)||0,
      previewReport,
      entry,style,
      notebookResponse:response,
      maturity,
      previewAdjustment,
      noteAdjustment,
      noteConfidence,
      learnedSignal,
      adaptiveAdjustment,
      styleSignal:styleResult.signal,
      styleScale:styleResult.scale,
      styleAdjustment:styleResult.adjustment,
      styleTendencies:styleResult.tendencies||null,
      styleActivatedPatient:Number(styleResult.activatedPatient)||0,
      styleCompression:styleResult.compression||0,
      styleCompressionWeight:styleResult.effectiveCompressionWeight||0,
      styleRepetitionPressure:styleResult.repetitionPressure||0,
      hostGap,deepSacrifice,allowedHostGap,allowedDeepSacrifice,
      objectiveEligible,eligible:objectiveEligible,fullScore:-Infinity,
    };
  });

  const provisionalReport=reports.find(report=>report.entry===hostBest)||reports[0];
  const observedPlies=Math.max(0,(game.historyStack?game.historyStack.length:0)
    -Math.max(0,Math.trunc(Number(game.armxObservationStartPly)||0)));
  const gateHost=Object.assign({},hostBest,{armxOriginalScore:hostBest.score});
  const gateStyleProfile=ARMX_FULL.styleProfiles[style]||ARMX_FULL.styleProfiles.artemis;

  for(const report of reports){
    if(report===provisionalReport){
      report.eligible=true;
      report.previewGate={allowed:true,reason:'provisional'};
      report.fullNoteGate={allowed:true,reason:'provisional'};
      report.styleGate={allowed:true,reason:'provisional'};
      report.previewLead=0;
      report.noteLead=0;
      report.styleLead=0;
      report.decisionLead=0;
      // Anchor the ranking on the native provisional score. Every adaptive
      // contribution below is a pairwise lead relative to this same move.
      report.fullScore=report.entry.score;
      continue;
    }

    let previewGate={allowed:false,reason:'preview-gate-unavailable'};
    if(typeof stonefishV55ARMXChangeDecision==='function'){
      const gateEntry=Object.assign({},report.entry,{armxOriginalScore:report.entry.score});
      previewGate=stonefishV55ARMXChangeDecision(
        gateHost,gateEntry,provisionalReport.previewReport,report.previewReport,observedPlies
      );
    }

    const responseEvidence=Number(report.notebookResponse&&report.notebookResponse.evidence)||0;
    const noteConfidence=Number(report.noteConfidence)||0;
    const notebookDecisionLead=(Number(report.entry.score)||0)+(Number(report.noteAdjustment)||0)
      -((Number(provisionalReport.entry.score)||0)+(Number(provisionalReport.noteAdjustment)||0));
    const signalQuality=(Number(report.learnedSignal)||0)>=ARMX_FULL.fullNoteMinPositiveSignal
      ||(Number(provisionalReport.learnedSignal)||0)<=ARMX_FULL.fullNoteStrongAvoidSignal;
    const matureEvidence=responseEvidence>=ARMX_FULL.fullNoteMinEvidence
      &&noteConfidence>=ARMX_FULL.fullNoteMinConfidence;
    const earlyEvidence=observedPlies>=ARMX_FULL.fullNoteEarlyPlies
      ||(responseEvidence>=ARMX_FULL.fullNoteEarlyEvidence
        &&noteConfidence>=ARMX_FULL.fullNoteEarlyConfidence);
    const fullNoteAllowed=matureEvidence&&earlyEvidence&&signalQuality
      &&notebookDecisionLead>=ARMX_FULL.fullNoteMinDecisionLead;

    const styleLead=(Number(report.styleAdjustment)||0)
      -(Number(provisionalReport.styleAdjustment)||0);
    const minStyleLead=Number(gateStyleProfile.minStyleLead);
    const styleAllowed=Number.isFinite(minStyleLead)&&styleLead>=minStyleLead;

    // Preserve frozen Preview's exact pairwise vote. Preview itself chooses the
    // gain (normally 1.25x, 1.60x only for mature contrastive evidence).
    const previewGain=previewGate.allowed&&Number.isFinite(previewGate.decisionGain)
      ?previewGate.decisionGain:STONEFISH_V5_5_ARMX_DECISION_GAIN;
    const previewLead=previewGate.allowed
      ?stonefishV55ARMXDecisionScore(report.previewReport,previewGain)
        -stonefishV55ARMXDecisionScore(provisionalReport.previewReport,previewGain)
      :0;
    const noteLead=fullNoteAllowed
      ?(Number(report.noteAdjustment)||0)-(Number(provisionalReport.noteAdjustment)||0)
      :0;
    const appliedStyleLead=styleAllowed?styleLead:0;
    const hostLead=(Number(report.entry.score)||0)-(Number(provisionalReport.entry.score)||0);
    // previewLead already contains the native host-score difference. If Preview
    // is not voting, Full notes/style must carry the native gap themselves.
    const effectiveLead=previewGate.allowed
      ?previewLead+noteLead+appliedStyleLead
      :hostLead+noteLead+appliedStyleLead;

    report.previewGate=previewGate;
    report.fullNoteGate={
      allowed:fullNoteAllowed,
      responseEvidence,noteConfidence,notebookDecisionLead,signalQuality,earlyEvidence,
    };
    report.styleGate={allowed:styleAllowed,styleLead};
    report.previewLead=previewLead;
    report.noteLead=noteLead;
    report.styleLead=appliedStyleLead;
    report.decisionLead=effectiveLead;
    report.eligible=Boolean(report.objectiveEligible
      &&(previewGate.allowed||fullNoteAllowed||styleAllowed)
      &&effectiveLead>0);
    report.fullScore=report.eligible
      ?provisionalReport.entry.score+effectiveLead
      :-Infinity;
  }

  reports.sort((a,b)=>b.fullScore-a.fullScore
    ||b.hostScore-a.hostScore
    ||String(a.entry.uci).localeCompare(String(b.entry.uci)));

  return {
    model:ARMX_FULL.name,
    version:ARMX_FULL.version,
    style,
    reset:ARMX_FULL.reset,
    opponentMoves:book.opponentMoves,
    voluntaryOpponentMoves:book.voluntaryOpponentMoves,
    maturity,
    noteUsefulness:Number(book.lastPolicyTelemetry&&book.lastPolicyTelemetry.noteUsefulness)||0,
    learnedStrength:Number(book.lastPolicyTelemetry&&book.lastPolicyTelemetry.learnedStrength)||0,
    predictionSurprise:Number(book.lastPolicyTelemetry&&book.lastPolicyTelemetry.surprise)||0,
    notes:armxFullNotebookSummary(book),
    reports,
    winner:reports.length?reports[0].entry:hostBest,
  };
}
function armxFullRankHost(game,host,style='artemis'){
  const finished=host&&Array.isArray(host.finished)?host.finished:[];
  if(!finished.length){ARMX_FULL_LAST[style]=null;return finished;}
  const original=finished[0];
  const review=armxFullReview(game,finished,style,game.side);
  const winner=review.winner||original;
  const index=finished.indexOf(winner);
  if(index>0){finished.splice(index,1);finished.unshift(winner);}
  ARMX_FULL_LAST[style]={
    ...review,
    searchBudget:host.searchBudget,
    searchDepth:host.depth,
    depthLimit:host.depthLimit,
    rootWidth:host.rootWidth||ARMX_FULL.baseRootWidth,
    requestedRootWidth:host.requestedRootWidth||host.rootWidth||ARMX_FULL.baseRootWidth,
    changedMove:Boolean(original&&winner&&!stonefishV5SameMove(original.raw,winner.raw)),
    provisionalRaw:original&&original.raw,
    recommendedRaw:winner&&winner.raw,
  };
  return finished;
}
function armxFullLast(style='artemis'){
  return ARMX_FULL_LAST[style]||null;
}


// ---------------------------------------------------------------------------
// Full ARMX causal rebuild.
//
// Preview remains the proven opponent-prediction/search substrate. Full ARMX
// adds per-game causal treatment-vs-control evidence about which plan types
// have actually worked against this opponent and gives that evidence a bounded
// finalist vote.
// ---------------------------------------------------------------------------
const ARMX_FULL_PREVIEW_ADJUSTMENT_SCALE=1.30;
const ARMX_CAUSAL_DECISION_SCALE=202;
const ARMX_CAUSAL_MIN_CONFIDENCE=0.04;
const ARMX_CAUSAL_MIN_SIGNAL=0.15;
// Prediction quality is part of Full ARMX's trust contract. A model that does
// not beat a uniform reply prior must fall back toward Preview instead of
// turning coincidental treatment/control splits into a finalist vote.
const ARMX_CAUSAL_MIN_RELIABILITY=0.10;
const ARMX_CAUSAL_MIN_OBSERVED_PLIES=8;
const ARMX_FULL_ZERO_WEIGHTS=new Float64Array(13);

function armxCausalDecisionTrust(causal){
  const confidence=armxFullClamp(Number(causal&&causal.confidence)||0,0,1);
  const reliability=armxFullClamp(Number(causal&&causal.reliability)||0,0,1);
  return confidence*reliability;
}
function armxCausalDecisionAdjustment(causal){
  return armxFullClamp(
    (Number(causal&&causal.signal)||0)*armxCausalDecisionTrust(causal)*ARMX_CAUSAL_DECISION_SCALE,
    -70,70
  );
}

function armxCausalPairwiseFamily(key){
  const text=String(key||'');
  const at=text.indexOf('@');
  return at>=0?text.slice(0,at):text;
}
function armxCausalPairGate(reference,candidate,observedPlies){
  const causalConfidence=Math.max(
    Number(reference&&reference.noteConfidence)||0,
    Number(candidate&&candidate.noteConfidence)||0
  );
  const causalSignal=Math.max(
    Math.abs(Number(reference&&reference.learnedSignal)||0),
    Math.abs(Number(candidate&&candidate.learnedSignal)||0)
  );
  const causalEvidence=Math.max(
    Number(reference&&reference.causal&&reference.causal.evidence)||0,
    Number(candidate&&candidate.causal&&candidate.causal.evidence)||0
  );
  const causalDelayedEvidence=Math.max(
    Number(reference&&reference.causal&&reference.causal.delayedEvidence)||0,
    Number(candidate&&candidate.causal&&candidate.causal.delayedEvidence)||0
  );
  const causalReliability=Math.max(
    Number(reference&&reference.causal&&reference.causal.reliability)||0,
    Number(candidate&&candidate.causal&&candidate.causal.reliability)||0
  );
  return {
    allowed:observedPlies>=ARMX_CAUSAL_MIN_OBSERVED_PLIES
      &&causalConfidence>=ARMX_CAUSAL_MIN_CONFIDENCE
      &&causalSignal>=ARMX_CAUSAL_MIN_SIGNAL
      &&causalReliability>=ARMX_CAUSAL_MIN_RELIABILITY
      &&causalEvidence>=0.8&&causalDelayedEvidence>=0.5,
    confidence:causalConfidence,signal:causalSignal,evidence:causalEvidence,
    delayedEvidence:causalDelayedEvidence,reliability:causalReliability,
  };
}
function armxCausalPairwiseDifferential(reference,candidate,book,effectCache=null,limit=4){
  const referenceKeys=new Set(reference&&reference.causal&&reference.causal.ownKeys||[]);
  const candidateKeys=new Set(candidate&&candidate.causal&&candidate.causal.ownKeys||[]);
  const families=new Map();
  const union=new Set([...referenceKeys,...candidateKeys]);
  for(const key of union){
    const inReference=referenceKeys.has(key),inCandidate=candidateKeys.has(key);
    if(inReference===inCandidate)continue;
    const source=book&&book.our&&book.our.get(key);
    if(!source)continue;
    let effect=effectCache&&effectCache.get(source);
    if(!effect){
      effect=armxCausalEffect(source);
      if(effectCache)effectCache.set(source,effect);
    }
    if(!effect
        ||effect.confidence<ARMX_CAUSAL_MIN_CONFIDENCE
        ||Number(effect.evidence)<2
        ||Number(effect.delayedEvidence)<0.5)continue;
    const direction=inCandidate?1:-1;
    const strength=effect.confidence*Math.abs(effect.value);
    const family=armxCausalPairwiseFamily(key);
    const row={key,family,direction,strength,...effect};
    const prior=families.get(family);
    if(!prior||strength>prior.strength)families.set(family,row);
  }
  const rows=[...families.values()]
    .sort((a,b)=>b.strength-a.strength).slice(0,Math.max(1,limit));
  const signedEvidence=rows.reduce(
    (sum,row)=>sum+row.direction*row.value*row.confidence,0
  );
  // Divide by sqrt(N), not N: independent discriminators can reinforce each
  // other, while correlated context labels are already collapsed by family.
  const differential=rows.length?signedEvidence/Math.sqrt(rows.length):0;
  const reliability=Math.max(
    Number(reference&&reference.causal&&reference.causal.reliability)||0,
    Number(candidate&&candidate.causal&&candidate.causal.reliability)||0
  );
  return {
    signal:differential,reliability,
    adjustment:armxFullClamp(
      differential*reliability*ARMX_CAUSAL_DECISION_SCALE,-70,70
    ),
    rows,
  };
}

function armxFullOpponentPolicy(game,perspective=game.side,_style='artemis'){
  // Style is deliberately ignored: all three models share identical Full ARMX
  // opponent adaptation, budget, depth, and reply policy.
  const profile=armxPreviewSyncProfile(game,perspective);
  const preview=armxFullPreviewPolicyFromSyncedProfile(profile,perspective);
  const opponentMoves=Number(profile&&profile.opponentMoves)||0;
  if(!preview&&opponentMoves<=0)return null;

  const model=profile&&profile.quietPolicy;
  const voluntaryObservations=model?Number(model.count)||0:0;
  const rawSurprise=model&&model.qualityWeight>0
    ?armxFullClamp(-(model.qualitySum/model.qualityWeight)/ARMX_PREVIEW.predictionSurpriseScale,0,1)
    :0;
  const maturity=armxFullClamp(opponentMoves/ARMX_FULL.matureOpponentMoves,0,1);
  const evidenceFactor=armxFullClamp(opponentMoves/6,0,1);
  const noteUsefulness=armxFullClamp(
    (voluntaryObservations?Math.min(1,voluntaryObservations/8)*0.65:0)+evidenceFactor*0.35,
    0,1
  );
  const learnedStrength=maturity*noteUsefulness;

  const previewBudget=preview&&Number.isFinite(preview.searchBudget)
    ?preview.searchBudget:ARMX_FULL.baseSearchNodes;
  const extraSearchNodes=Math.round(
    ARMX_FULL.maxEvidenceSearchNodes*evidenceFactor
      +ARMX_FULL.maxSurpriseSearchNodes*rawSurprise*armxFullClamp(opponentMoves/4,0.25,1)
  );
  const earnedExtraNodes=Math.min(ARMX_FULL.maxExtraNodes,extraSearchNodes);
  const searchBudget=previewBudget+earnedExtraNodes;
  const previewDepth=preview&&Number.isFinite(preview.maxDepth)
    ?preview.maxDepth:ARMX_FULL.baseDepth;
  const maxDepth=Math.min(
    SF55C.maxDepth+ARMX_FULL.maxExtraDepth,
    Math.max(previewDepth,opponentMoves>=2?SF55C.maxDepth+ARMX_FULL.maxExtraDepth:previewDepth)
  );

  const previewPriority=preview&&typeof preview.priority==='function'?preview.priority:()=>0;
  return {
    model:ARMX_FULL.name,
    version:ARMX_FULL.version,
    fullFoundation:'preview-causal-2',
    observations:opponentMoves,
    voluntaryObservations,
    maturity,
    noteUsefulness,
    learnedStrength,
    noteBreadth:0,
    searchBudget,
    maxDepth,
    maxExtraNodes:ARMX_FULL.maxExtraNodes,
    maxExtraDepth:ARMX_FULL.maxExtraDepth,
    rootWidth:ARMX_FULL.baseRootWidth,
    predictionSurprise:rawSurprise,
    // Keep WASM policy_weights zeroed so noisy linear weights never trigger
    // false depth-1 razoring or override C search_history inside PVS.
    weights:ARMX_FULL_ZERO_WEIGHTS,
    priority:previewPriority,
    isLowPriority:()=>false,
  };
}

function armxFullTendenciesFromProfile(profile){
  const observations=Math.max(0,Number(profile&&profile.opponentMoves)||0);
  if(!observations)return {patient:0,aggressive:0};
  const choices=profile.opponentChoices||{};
  const opportunities=profile.opponentOpportunities||{};
  const rate=feature=>{
    const opp=opportunities[feature]||0;
    return opp?(choices[feature]||0)/opp:0;
  };
  const confidence=armxFullClamp(observations/8,0,1);
  const quiet=profile.quietPolicy&&observations
    ?armxFullClamp((profile.quietPolicy.count||0)/observations,0,1):0.5;
  const capture=rate('capture'), trade=rate('trade'), simplify=rate('simplify');
  const patientRaw=0.80*quiet-0.60*capture-0.45*trade-0.45*simplify-0.15;
  const aggressiveRaw=0.60*capture+0.45*trade+0.45*simplify-0.70*quiet+0.15;
  return {
    patient:armxFullClamp(patientRaw*confidence,-1,1),
    aggressive:armxFullClamp(aggressiveRaw*confidence,-1,1),
  };
}

function armxFullReview(game,finished,style='artemis',perspective=game.side){
  const profile=armxPreviewSyncProfile(game,perspective);
  const candidates=(finished||[]).filter(entry=>entry&&Number.isFinite(entry.score))
    .slice(0,Math.max(ARMX_PREVIEW.candidateLimit,ARMX_FULL.candidateLimit));
  if(!candidates.length)return {reports:[],winner:null,maturity:0,notes:[]};

  const observedPlies=Math.max(0,profile.processedPlies-profile.observationStartPly);
  const baseReports=candidates.map(entry=>armxPreviewCandidateReport(game,entry,profile));
  const causalBook=armxCausalSync(game,perspective);
  const causalContexts=armxCausalContexts(game,perspective);
  const causalEffectCache=new Map();
  const hostBest=candidates[0];
  const hostScore=Number(hostBest.score)||0;
  const styleProfile=ARMX_FULL.styleProfiles[style]||ARMX_FULL.styleProfiles.artemis;
  const needsStyle=style!=='artemis'&&styleProfile.baseScale>0;
  const styleTendencies=needsStyle?armxFullTendenciesFromProfile(profile):null;
  const styleBook=needsStyle?{
    voluntaryOpponentMoves:profile.quietPolicy?profile.quietPolicy.count:0,
    choices:profile.opponentChoices||{},
    perspective,
  }:null;

  const advRange=Math.max(1,Number(styleProfile.advantageRange)||580);
  const styleAhead=armxFullClamp((hostScore-(Number(styleProfile.aheadThreshold)||0))/advRange,0,1);
  const styleBehind=armxFullClamp((-hostScore-(Number(styleProfile.behindThreshold)||0))/advRange,0,1);
  const effectiveRepetitionWeight=needsStyle
    ?((Number(styleProfile.repetitionWeight)||0)
      +styleAhead*(Number(styleProfile.aheadRepetitionWeight)||0)
      +styleBehind*(Number(styleProfile.behindRepetitionWeight)||0))
    :0;
  const needsRepetition=needsStyle&&Math.abs(effectiveRepetitionWeight)>=0.08
    &&game.positionCounts&&game.positionCounts.size>0;
  const allowedHostGap=needsStyle
    ?(styleProfile.maxHostGap
      +styleAhead*(styleProfile.aheadHostGapBonus||0)
      +styleBehind*(styleProfile.behindHostGapBonus||0))
    :ARMX_FULL.maxHostGap;
  const allowedDeepSacrifice=needsStyle
    ?(styleProfile.maxDeepSacrifice
      +styleAhead*(styleProfile.aheadDeepGapBonus||0)
      +styleBehind*(styleProfile.behindDeepGapBonus||0))
    :ARMX_FULL.maxDeepSacrifice;
  const aheadSafetyFloor=needsStyle&&Number.isFinite(styleProfile.aheadCandidateFloor)
    ?styleProfile.aheadCandidateFloor:-Infinity;
  const keepsWinningMarginAll=!styleAhead;

  const reports=baseReports.map((base,index)=>{
    const entry=candidates[index];
    const adjustment=(Number(base.adjustment)||0)*ARMX_FULL_PREVIEW_ADJUSTMENT_SCALE;
    const causal=armxCausalCandidateReport(
      game,entry,causalBook,causalContexts,profile,causalEffectCache
    );
    const causalAdjustment=armxCausalDecisionAdjustment(causal);

    let forcingReplyRate=0,kingAttackReplyRate=0,captureReplyRate=0,repetitionPressure=0;
    const replyMoves=Array.isArray(base.replyMoves)?base.replyMoves:[];
    const replyCount=Number(base.replyCount)||replyMoves.length||0;
    if(needsStyle){
      if(replyMoves.length){
        const enemyKing=game.kingSq[perspective];
        let forcing=0,kingAttack=0,captures=0;
        for(let r=0;r<replyMoves.length;r++){
          const reply=replyMoves[r];
          if(reply.captured){captures++;forcing++;}
          else if(reply.promotion){forcing++;}
          const rPiece=reply.piece||0;
          if(rPiece!==6&&armxPreviewSquareDistance(reply.to,enemyKing)<=2)kingAttack++;
        }
        forcingReplyRate=forcing/replyMoves.length;
        kingAttackReplyRate=kingAttack/replyMoves.length;
        captureReplyRate=captures/replyMoves.length;
      }
      if(needsRepetition){
        const depth=game.historyStack.length;
        game.fastApply(entry.raw);
        const key=game.fastPositionKey();
        const count=game.positionCounts.get(key)||0;
        repetitionPressure=armxFullClamp(Math.max(0,count-1)/2,0,1);
        while(game.historyStack.length>depth)game.fastUndo();
      }
    }

    const response={
      contextFeatures:Array.isArray(base.features)?base.features:[],
      evidence:Number(base.evidence)||0,
      replyCount,forcingReplyRate,kingAttackReplyRate,captureReplyRate,
      repetitionPressure,
    };
    const styleResult=needsStyle
      ?armxFullStyleAdjustmentFromTendencies(game,entry,response,style,hostBest,styleBook,styleTendencies)
      :{signal:0,scale:0,adjustment:0,tendencies:null,activatedPatient:0};

    const hostGap=hostScore-(Number(entry.score)||0);
    const deepSacrifice=Number.isFinite(hostBest.deep)&&Number.isFinite(entry.deep)
      ?hostBest.deep-entry.deep:hostGap;
    const protectedTruth=armxFullMateScale(hostBest)||armxFullMateScale(entry);
    const keepsWinningMargin=keepsWinningMarginAll||Number(entry.score)>=aheadSafetyFloor;
    const objectiveEligible=index===0||(!protectedTruth&&keepsWinningMargin
      &&hostGap<=allowedHostGap&&deepSacrifice<=allowedDeepSacrifice);

    return {
      raw:entry.raw,entry,
      hostScore:entry.score,hostDeep:entry.deep,
      adjustment,
      multiplier:1,
      adaptedScore:entry.score+adjustment,
      signal:Number(base.signal)||0,
      confidence:Number(base.confidence)||0,
      evidence:Number(base.evidence)||0,
      featureEvidence:Number(base.featureEvidence)||0,
      independentObservations:Number(base.independentObservations)||0,
      previewReport:base,
      previewAdjustment:adjustment,
      causal,
      noteAdjustment:causalAdjustment,
      noteConfidence:Number(causal.confidence)||0,
      learnedSignal:Number(causal.signal)||0,
      adaptiveAdjustment:adjustment+causalAdjustment,
      styleSignal:Number(styleResult.signal)||0,
      styleScale:Number(styleResult.scale)||0,
      styleAdjustment:Number(styleResult.adjustment)||0,
      styleTendencies:styleResult.tendencies||null,
      styleActivatedPatient:Number(styleResult.activatedPatient)||0,
      hostGap,deepSacrifice,objectiveEligible,
      previewGate:{allowed:index===0,reason:index===0?'provisional':'pending'},
      fullNoteGate:{allowed:false,reason:'causal-rebuild-pending'},
      styleGate:{allowed:false,styleLead:0},
      previewLead:0,noteLead:0,styleLead:0,decisionLead:0,fullScore:-Infinity,
      shadowDecisionLead:0,shadowFullScore:-Infinity,
    };
  });

  const provisional=reports[0];
  provisional.fullScore=provisional.hostScore;
  provisional.shadowFullScore=provisional.hostScore;
  provisional.savedFullScore=provisional.hostScore;
  provisional.savedCausalAllowed=false;
  let winner=provisional;
  let shadowWinner=provisional;

  // First reproduce the saved 53.5% decision path exactly. This remains the
  // authority for whether Full ARMX is allowed to intervene at all.
  for(let i=1;i<reports.length;i++){
    const report=reports[i];
    if(!report.objectiveEligible)continue;
    const provisionalEntry=provisional.entry,challengerEntry=report.entry;
    provisionalEntry.armxOriginalScore=provisionalEntry.score;
    challengerEntry.armxOriginalScore=challengerEntry.score;

    const gate=stonefishV55ARMXChangeDecision(
      provisionalEntry,challengerEntry,provisional,report,observedPlies
    );
    report.previewGate=gate;
    const previewLead=(Number(report.hostScore)||0)+report.adjustment*STONEFISH_V5_5_ARMX_DECISION_GAIN
      -((Number(provisional.hostScore)||0)+provisional.adjustment*STONEFISH_V5_5_ARMX_DECISION_GAIN);
    report.previewLead=gate.allowed?previewLead:0;

    const causalConfidence=Math.max(
      Number(report.noteConfidence)||0,Number(provisional.noteConfidence)||0
    );
    const causalSignal=Math.max(
      Math.abs(Number(report.learnedSignal)||0),Math.abs(Number(provisional.learnedSignal)||0)
    );
    const causalEvidence=Math.max(
      Number(report.causal&&report.causal.evidence)||0,
      Number(provisional.causal&&provisional.causal.evidence)||0
    );
    const causalDelayedEvidence=Math.max(
      Number(report.causal&&report.causal.delayedEvidence)||0,
      Number(provisional.causal&&provisional.causal.delayedEvidence)||0
    );
    const causalReliability=Math.max(
      Number(report.causal&&report.causal.reliability)||0,
      Number(provisional.causal&&provisional.causal.reliability)||0
    );
    const causalAllowed=observedPlies>=ARMX_CAUSAL_MIN_OBSERVED_PLIES
      &&causalConfidence>=ARMX_CAUSAL_MIN_CONFIDENCE
      &&causalSignal>=ARMX_CAUSAL_MIN_SIGNAL
      &&causalReliability>=ARMX_CAUSAL_MIN_RELIABILITY
      &&causalEvidence>=0.8&&causalDelayedEvidence>=0.5;
    const causalLead=causalAllowed
      ?(Number(report.noteAdjustment)||0)-(Number(provisional.noteAdjustment)||0):0;
    report.fullNoteGate={
      allowed:causalAllowed,
      confidence:causalConfidence,signal:causalSignal,evidence:causalEvidence,
      delayedEvidence:causalDelayedEvidence,reliability:causalReliability,
    };
    report.savedCausalAllowed=causalAllowed;
    report.savedCausalLead=causalLead;
    report.noteLead=causalLead;

    const styleLead=(Number(report.styleAdjustment)||0)
      -(Number(provisional.styleAdjustment)||0);
    const minStyleLead=Number(styleProfile.minStyleLead);
    const styleAllowed=needsStyle&&Number.isFinite(minStyleLead)&&styleLead>=minStyleLead
      &&report.objectiveEligible;
    report.styleGate={allowed:styleAllowed,styleLead};
    report.styleLead=styleAllowed?styleLead:0;

    const nonCausalLead=(gate.allowed?previewLead:report.hostScore-provisional.hostScore)
      +(styleAllowed?styleLead:0);
    const effectiveLead=nonCausalLead+causalLead;
    report.decisionLead=effectiveLead;
    report.savedFullScore=report.objectiveEligible&&(gate.allowed||causalAllowed||styleAllowed)&&effectiveLead>0
      ?provisional.hostScore+effectiveLead:-Infinity;
    report.fullScore=report.savedFullScore;
    report.shadowDecisionLead=nonCausalLead;
    report.shadowFullScore=report.objectiveEligible&&(gate.allowed||styleAllowed)&&nonCausalLead>0
      ?provisional.hostScore+nonCausalLead:-Infinity;
    if(report.fullScore>winner.fullScore)winner=report;
    if(report.shadowFullScore>shadowWinner.shadowFullScore)shadowWinner=report;
  }

  const savedWinner=winner;

  // Pairwise evidence is now a refinement only. It cannot create an
  // intervention where the saved causal path stayed with the non-causal
  // finalist, and it cannot cancel a saved intervention. It may only choose a
  // better member of the same saved-causal-eligible candidate set.
  if(savedWinner!==shadowWinner){
    let refinedWinner=savedWinner;
    let refinedScore=Number(savedWinner.savedFullScore);
    for(const report of reports){
      if(report===savedWinner||!report.savedCausalAllowed
          ||!Number.isFinite(report.savedFullScore))continue;
      const pairwise=armxCausalPairwiseDifferential(
        savedWinner,report,causalBook,causalEffectCache
      );
      report.pairwiseCausal=pairwise;
      if(!pairwise.rows.length)continue;
      const score=Number(report.savedFullScore)+pairwise.adjustment;
      report.pairwiseRefinementScore=score;
      if(score>refinedScore){
        refinedScore=score;
        refinedWinner=report;
      }
    }
    if(refinedWinner!==savedWinner){
      refinedWinner.pairwiseRefinedFrom=savedWinner.raw;
      refinedWinner.fullScore=refinedScore;
      refinedWinner.decisionLead=refinedScore-provisional.hostScore;
      winner=refinedWinner;
    }else{
      savedWinner.pairwiseRefinementScore=refinedScore;
    }
  }

  const maturity=armxPreviewClamp(observedPlies/24,0,1);
  return {
    model:ARMX_FULL.name,version:ARMX_FULL.version,style,reset:ARMX_FULL.reset,
    opponentMoves:profile.opponentMoves,
    voluntaryOpponentMoves:profile.quietPolicy?profile.quietPolicy.count:0,
    maturity,
    noteUsefulness:baseReports.reduce((s,r)=>s+(Number(r.confidence)||0),0)/Math.max(1,baseReports.length),
    learnedStrength:baseReports.reduce((s,r)=>s+Math.abs(Number(r.signal)||0),0)/Math.max(1,baseReports.length),
    predictionSurprise:profile.quietPolicy&&profile.quietPolicy.qualityWeight
      ?Math.max(0,-profile.quietPolicy.qualitySum/profile.quietPolicy.qualityWeight):0,
    notes:armxPreviewProfileNotes(profile),
    // The live decision path only needs compact causal telemetry. Detailed
    // top-effect expansion is diagnostic-only and can be requested explicitly.
    causal:armxCausalSummary(causalBook,profile,false,causalEffectCache),
    reports,
    winner:winner.entry,
    winnerWithoutCausal:shadowWinner.entry,
    causalChangedWinner:!stonefishV5SameMove(winner.entry.raw,shadowWinner.entry.raw),
  };
}
function armxFullStyleAdjustmentFromTendencies(game,entry,response,style,hostBest,book,cachedTendencies){
  const profile=ARMX_FULL.styleProfiles[style]||ARMX_FULL.styleProfiles.artemis;
  if(!profile.baseScale)return {signal:0,scale:0,adjustment:0};
  const features=response.contextFeatures||[];
  const hostScore=Number(hostBest&&hostBest.score)||0;
  const advantageRange=Math.max(1,Number(profile.advantageRange)||580);
  const ahead=armxFullClamp((hostScore-(Number(profile.aheadThreshold)||0))/advantageRange,0,1);
  const behind=armxFullClamp((-hostScore-(Number(profile.behindThreshold)||0))/advantageRange,0,1);

  let signal=0;
  for(const feature of features){
    signal+=(profile.weights[feature]||0)
      +ahead*(profile.aheadWeights[feature]||0)
      +behind*(profile.behindWeights[feature]||0);
  }
  const replyCount=Number(response.replyCount)||0;
  const compression=replyCount?armxFullClamp((24-replyCount)/18,-1,1):0;
  const effectiveCompressionWeight=(Number(profile.replyCompressionWeight)||0)
    +ahead*(Number(profile.aheadReplyCompressionWeight)||0)
    +behind*(Number(profile.behindReplyCompressionWeight)||0);
  signal+=effectiveCompressionWeight*compression;
  signal+=((profile.opponentForcingReplyWeight||0)+behind*(profile.behindForcingReplyWeight||0))*(Number(response.forcingReplyRate)||0);
  signal+=((profile.opponentKingAttackReplyWeight||0)+behind*(profile.behindKingAttackReplyWeight||0))*(Number(response.kingAttackReplyRate)||0);
  signal+=((profile.opponentCaptureReplyWeight||0)+behind*(profile.behindCaptureReplyWeight||0))*(Number(response.captureReplyRate)||0);
  const captured=entry&&entry.raw?(ARMX_PREVIEW_PIECE_VALUES[entry.raw.captured||0]||0)/500:0;
  signal+=profile.capturedValueWeight*captured;
  const repetitionPressure=Number(response.repetitionPressure)||0;
  signal+=repetitionPressure*(profile.repetitionWeight+ahead*profile.aheadRepetitionWeight+behind*profile.behindRepetitionWeight);
  const halfmovePressure=armxFullClamp(((Number(game.halfmove)||0)-18)/62,0,1);
  if(features.includes('pawnMove')||features.includes('pawnPush')){
    signal+=halfmovePressure*(profile.pawnClockResetWeight||0);
  }
  const entryScore=entry&&Number.isFinite(entry.score)?entry.score:hostScore;
  const candidateHostGap=Math.max(0,hostScore-entryScore);
  signal+=ahead*(profile.advantageDelayWeight||0)*armxFullClamp(candidateHostGap/180,0,1);

  const observedPlies=Math.max(0,(game.historyStack?game.historyStack.length:0)
    -Math.max(0,Math.trunc(Number(game.armxObservationStartPly)||0)));
  const target=Math.max(1,profile.paceTargetPlies);
  const phase=observedPlies/target;
  const paceMultiplier=1+profile.earlyBoost*Math.max(0,1-phase)+profile.lateBoost*Math.max(0,phase-1);

  const tendencies=cachedTendencies||armxFullOpponentTendencies(book);
  const patient=Math.max(0,tendencies.patient);
  const aggressive=Math.max(0,tendencies.aggressive);
  const patientThreshold=Number(profile.patientPressureThreshold)||0;
  const patientRange=Math.max(0.01,Number(profile.patientPressureRange)||1);
  const activatedPatient=armxFullClamp((patient-patientThreshold)/patientRange,0,1);
  const forcingCandidate=(features.includes('forcing')||features.includes('capture')||features.includes('check')?1:0)
    +(features.includes('check')?0.65:0)
    +(features.includes('kingAttack')?0.45:0);
  const defensiveCandidate=(features.includes('quiet')?0.75:0)
    +(features.includes('retreat')?0.55:0)
    +(features.includes('castle')?0.70:0)
    -(features.includes('forcing')||features.includes('capture')?0.35:0);
  signal+=activatedPatient*(profile.patientPressureWeight||0)*forcingCandidate;
  signal+=aggressive*(profile.aggressiveDefenseWeight||0)*defensiveCandidate;

  const opponentMultiplier=1+profile.patientOpponentScale*patient+profile.aggressiveOpponentScale*aggressive;
  const positionMultiplier=1+profile.aheadScale*ahead+profile.behindScale*behind;
  const scale=profile.baseScale*Math.max(0.15,paceMultiplier)*positionMultiplier*opponentMultiplier;
  const max=ARMX_FULL.maxStyleAdjustment[style]||0;
  return {
    signal,scale,adjustment:armxFullClamp(signal*scale,-max,max),
    tendencies,activatedPatient,compression,effectiveCompressionWeight,repetitionPressure,
    forcingReplyRate:Number(response.forcingReplyRate)||0,
    kingAttackReplyRate:Number(response.kingAttackReplyRate)||0,
    captureReplyRate:Number(response.captureReplyRate)||0,
  };
}

if(typeof globalThis!=='undefined'){
  globalThis.ARMX_FULL=ARMX_FULL;
  globalThis.armxFullSyncNotebook=armxFullSyncNotebook;
  globalThis.armxFullOpponentPolicy=armxFullOpponentPolicy;
  globalThis.armxFullReview=armxFullReview;
  globalThis.armxFullRankHost=armxFullRankHost;
  globalThis.armxFullLast=armxFullLast;
}
