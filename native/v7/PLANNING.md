# Strategic v7 experiment

The reference is [checkpoint 26](https://github.com/Grogu1010/StoneFish/tree/v7-checkpoint-26-58), the input to [round 27](https://github.com/Grogu1010/StoneFish/actions/runs/51299890562/job/158897607751). Its historical 50 wins, 16 draws and 34 losses earned 58 points against v6.7. The original archive has SHA-256 f9309e1226dfe26c90a14198eaad2945da0894c9f4d8802a0872b9c11cb94c24. Regenerating the JS host with the restored heads and configuration reproduced the archived JS byte for byte.

## What changes

The planner runs once per position before iterative deepening. The existing native and browser kernels still calculate the search scores. Both receive the same candidate ordering, protected moves, and extension flags. The generated host uses the original search for close alternatives and will only switch after a same-depth probe inside the score window. Planning is additional work outside the kernel node counter. No new training, opening sequences or opening book lookups are involved in choosing v7 moves.

Set the move option `phase` from 1 through 6 to choose a cumulative build. Each phase includes those above it. The default is 6. An unchanged copy of checkpoint 26 is used as the external control. The first five phases influence root ordering and verified tie selection. Phase six also protects moves from late root reductions, extends up to three candidates and asks for greater depth before accepting convergence on volatile lines.

## Signal index

Each line lists ten IDs from left to right. These describe the implemented signals. Board features use the change in our position minus the change in theirs. Transition features can also use the move, history, legal responses, or a simulated recapture. Their signs are priorities, not centipawns.

| Phase | IDs | Signals in order |
| --- | --- | --- |
| 1 | 1–10 | Centre occupation and attack, multipurpose development, repeated move, exposed queen, bishop activity, blocked pawn, castling and cover, pawn offer, development lead, prepared central thrust |
| 1 | 11–20 | Chains, base pressure, doubled pawn and file access, active isolani, backward pawn, closed-piece balance, locks, mobility after exchange, pawn holes, supported advances |
| 1 | 21–30 | Blocked bishop, bad bishop trade, future scope, pawn colour, releasable diagonal, weak colour, king defender trade, shelter bishop, bishop pair, dominant bishop |
| 1 | 31–40 | Reachable outpost, secure outpost, knight route, closed knight, removal of strong knight, fork destination, multiple targets, defensive knight, trapped knight, deep post |
| 2 | 41–50 | Exchange outcome, top enemy piece, retention, queen trade, enemy activation, bishop pair cost, exchange sacrifice, defender removal, simplification, ending transition |
| 2 | 51–60 | Worst piece, weakness pressure, approach squares, two wings, switch of flank, king-side concentration, quiet mobility, idle pawn move, plan completion, defensive pivot |
| 2 | 61–70 | Best reply estimate, break denial, outpost denial, king danger, mutual support, file denial, approaching lever, last threat removed, restriction, double-purpose defence |
| 3 | 71–80 | Local force, storm, opposite wings, file opening, bishop offer near king, escape denial, net, reinforcement, central king, checking counterplay |
| 3 | 81–90 | Overload, interference, deflection, clearance, intermediate move, trapping, discovered line, absolute pin, double attack, forcing offer |
| 3 | 91–100 | Open file entry, future file, behind passer, doubling, seventh rank, half-open pressure, lift, premature entry, active rook, two-rook activation |
| 4 | 101–110 | Activity-adjusted value, bishop scope, closed knight mobility, passer value, immobile piece, rook access, queen targets, minor coordination, combined pressure, post-break revaluation |
| 4 | 111–120 | Opposition, critical-square distances, promotion race, outside passer, king diversion, bridge and third rank, wrong bishop corner, liquidation, king activation, waiting triangle |
| 5 | 121–130 | Reply risk, counterplay, return material, avoid checks, draw danger, favourable trade, create passer, safe attack, repetition and checks, immediate target |
| 5 | 131–140 | Counterattack, attack preservation, multiple threats, checks and draws, fortress, defensive offer, low winning material, forcing complications, passer compensation, reply scarcity |
| 6 | 141–150 | Quiet improvement, structure change, sacrificial risk, critical exchange, instability, delayed benefit, continuation comparison, reply impact, quiet defence, unstable follow-up |

## Limits of the experiment

These are heuristics. A knight route assumes static occupancy. Attack maps describe geometry and may include pinned attackers. A recapture estimate tries a legal low-value recapturer. The phase-six comparison tries one estimated reply and up to three continuations for each of two candidate types. The full engine search can choose other moves. A plan is recomputed each turn and there is no persistent multi-move script. Signals for corresponding squares, triangulation, fortresses, perpetual checks and rook endings are pattern or distance estimates. They do not solve arbitrary endgames. The existing exact KPK calculation remains available. The planner does not guarantee optimal Italian play.

## Verification

Run from the repository root with Node, the existing native compiler and Node headers.

```sh
node native/v7/make-host.cjs
node native/v7/plan-test.cjs
node native/v7/build.cjs
node native/v7/bench.cjs verify 0
```

The fixture rows contain ID, initial FEN, history, assumed static score, move and expected sign. The activation suite records observed signals, mostly from diagnostic games. It catches dead signals and unexpected changes. It does not certify the move as optimal. Separate hand-authored checks include the Italian position, a blocked bishop, a challengeable outpost, KPK race geometry, corner fortress, checkmate, stalemate and special-move state restoration. Test positions are never read by the engine.

The worker workflow checks out the pinned reference into `reference`, compiles both engines separately, runs 16 shards and verifies 50 unique colour-swapped opening pairs per comparison. Run the same shards locally with `node native/v7/plan-match.cjs local`, followed by `node native/v7/plan-match.cjs report`. Set `PLAN_REFERENCE=v67` for the separate final-phase flagship comparison. The match worker always uses autonomous v7 search. Set `PLAN_WASM=1` to run the Wasm kernel. The report's approximate 95% margin uses openings as independent units. All six phase comparisons share the same openings and require independent confirmation before promotion.

Run `node native/v7/plan-parity.cjs` after building. This checks all six phases on seven positions against the native and Wasm kernels. Use `--wasm-only` in an environment without Node headers. On the experimental branch the CI workflow runs the checks on planner changes. Include `[match]` in a qualifying push commit to also start the longer tournament. It never promotes or trains an engine.

## Autonomous search

Normal v7 play has no move clock, node budget, or predetermined final iteration. The move is forced, mate is detected, or the engine verifies a converging candidate against all alternatives. It may then select a verified near tie or a repetition escape. Both the main search and quiescence skip node exhaustion, including during verification. The kernel retains its existing 63-ply recursion guard for memory safety. Positions with unstable scores can take much longer. A CI job timeout interrupts the job without selecting a move.

The worker does not accept a per-move budget. The temporary reference checkout receives the same search stopping policy as the candidate, preserving its original weights and strategy. The v6.7 opponent keeps its own production behaviour. Explicitly bounded kernel calls are restricted to developer diagnostics, such as parity checks. These are not match results.
