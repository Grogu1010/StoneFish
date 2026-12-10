# Stonefish v6.5 development

Candidate A forks the released v6.4 binary without modifying it. All moves still come from live search. Changes: cap speculative leader/two-rival probes to positions where all rivals can be checked; after two aspiration failures in adaptive mode, widen to a full window instead of risking another narrow retry; expose aspiration re-search counts. These are hypotheses, not measured gains.

## Acceptance targets

- 2.5x faster: v6.4 mean move latency / v6.5 mean move latency >= 2.5 in normal default play (also report median/p95 and fixed-depth throughput). No shorter artificial clocks in the default test.
- Strength target (revised by Jay): at least five wins per loss AND at least 5/6 (83.333...%) overall match score (draw = 0.5). Report confidence intervals and raw counts; no all-draw results. This is not a fivefold Elo increase.
- Require legal moves, unchanged caller positions, fixed-work determinism, tactical and perft parity; use disjoint opening holdouts and at least 100 games for the final comparison. Report truncations separately.
- No public promotion until all three targets are verified on the same candidate in genuine default games. The v6.4 kernel remains the immutable control. No preselected moves, benchmark-specific overrides, or reduced time allowance as a substitute for an actual efficiency gain.

## Round 2: native and adaptive experiments

Candidate A initial CI: 3/3 regression tests; six depth-10 positions both visited 303,432 nodes; 154.72 ms v6.4 vs 150.62 ms candidate, a 1.027x result not established beyond timing noise. Four 100 ms color-paired equal-time games: 1 win, 1 draw, 2 losses, 37.5% score. Equal-time disables adaptive-only policy changes, so this is not a final evaluation of Candidate A.

Native experiment matrix: rebuilt control, direct full-window re-search for promising reduced root moves, delayed internal iterative reduction at PV nodes (depth threshold 7 instead of 4), and both changes. Build with the original optimized v6.4 flags. Verify perft and native state restoration, fixed-work determinism and mate tactics. Report fixed-depth and real default position timings; the matrix is not a promotion decision.

Adaptive experiment: compare Candidate A with a policy permitting an earlier same-depth proof in a quiet, stable, clearly dominant root (depth >=8, 4 stable iterations, score >=100 cp, gap >=90 cp, score drift <=10 cp). Require fresh bounds for the incumbent and every rival; resume normal search if inconclusive. Keep original deadlines, tactical policy and fixed-work behavior. Run color-paired default games plus default position screening. These are exploratory results, not final holdouts.

Native matrix results (run 48511100337): all four variants passed native perft/eval/state checks and both native regression tests. Default-position ratios: control 1.214x, direct 1.260x, PV IIR 1.310x, combined 2.090x. Combined mean 725.97 ms vs 1516.96 ms, mean full-root depth 17.5 vs 18.875, agreement 12/16. Fixed-depth combined 0.967x, 324,193 vs 303,432 nodes. Different runners and shallow sampling mean these are screening results, not demonstrated strength or a confirmed 2.5x speedup. Preserve these exact artifacts and compare control/combined/PV IIR with color-paired equal-time and genuine default games before embedding a native candidate.

## Round 3: retain useful work and reduce kernel cost

Combined round-2 candidate equal-time 12 games: 6 wins, 3 draws, 3 losses (62.5%, 2:1); approximate paired interval 43.7–81.3%. Control and PV IIR alone both scored 37.5%. Default matches were still running when this entry was written. Keep combined as the experimental base, not the shipped engine.

Test four independent additions on top of combined: protect recent deeper exact TT entries from shallow non-exact overwrites; use packed pawn and piece-square caches; depth/age-aware TT replacement; conservative deeper same-search exact PV cache reuse. The combined reference is rebuilt and run alongside them. Each variant must pass deterministic and native state/legality/mate checks before match screening. No time limit reductions. Partition the existing opening suite by pair index before selection for later holdout runs; the previous unsplit experiments may have already sampled some of those positions, so a truly unseen final suite still needs new openings. Do not select a winner solely by latency or tiny match samples.

## Round 4: tactical search quality per node

Independent additions on the combined native base: preserve searched lower bound on quiescence capture fail-high (fail-soft) rather than return beta; permit greater history learning for deep quiet cutoff moves (gravity update unchanged, cap 1000 instead of 400); test their combination and a rebuilt control. These are search heuristic experiments, not guaranteed correctness-preserving score changes. Validate native build, mates, fixed-work determinism and legality, then screen in equal-node and equal-time matches (12 color-balanced games each); five fixed-depth timings per variant. Equal-node games isolate decision quality from wall-clock speed and avoid selecting an engine merely for stopping early. No default deadline changes.

## Round 5: combine the strongest signals, not the largest isolated numbers

Round 3 (12 games each at equal time): combined 2/5/5, packed 5/3/4, retain 5/3/4, PVTT 5/4/3, age 5/6/1 (66.7%, 5:1). Default position ratios respectively 1.94x, 1.97x, 2.15x, 1.18x, 1.94x. Age's paired score interval 43.5–89.9% includes parity, so its 5:1 observed ratio is not established strength. Round 4 qhist 5/4/3 equal-node and 4/6/2 equal-time; history alone 6/4/2 equal-node but 2/3/7 equal-time. Early-proof wrapper 1/3/0 default, 1.299x average game speed, only four games. Do not claim a demonstrated combined 2.5x and 5:1.

Round 5 builds age, age+retain, age+qhist, and age+retain+qhist. Validate native and regression tests, repeat fixed-depth timing, compare default position speed, and run 24 equal-time games at 150ms and eight real default games per configuration (128 total, two disjoint color-pair shards per mode). Keep all candidates isolated. Report full game speed and strength together; do not promote based on a single ratio.

## Direction decision: Age is the primary v6.5 development line

Jay selected Age as the candidate to pursue. Freeze the original depth-age formula as a control (quality = signed search depth - 4 * root-search age + 2 for exact bounds). Explore three one-factor modifications: age penalty 2 (longer retention), age penalty 8 (faster retirement), and exact-bound bonus 6. Default builder flags reproduce the previous Age behavior and do not change legacy policy. All use the same combined root/PV changes and unchanged time limits. Evaluate 12 fixed-node games and 12 equal-time games per configuration, plus native correctness tests and repeated latency probes. Continue the previously queued Round 5 tests; do not interpret a tiny favorable sample as a completed goal. Keep v6.4 the flagship until a single candidate demonstrates both speed and strength in sufficiently large matched tests.

## Revised acceptance gate

The new acceptance script pools raw JSONL game records from complete, color-paired default holdout shards, requiring at least 100 games, no truncated games, 5:1 or greater win/loss ratio and 5/6 or greater match score, plus 2.5x mean per-move latency measured in those same games. Compare unrounded totals and reject duplicate game IDs and mismatched candidate, baseline or bundle SHA-256. This is a necessary quantitative gate, not automatic release approval: correctness, statistical confidence, and a genuinely new holdout must also be verified. Existing holdout partition has only 12 or 13 pairs; create a new 50+ pair suite before final acceptance. Older benchmark logs without fingerprints cannot qualify.

## Age admission experiment

First completed Round 5 Age shard at 150ms: 4/3/5 (45.8%); prior 5/6/1 result did not reproduce on this shard. Continue with Age as experimental line, not confirmed gain. Add opt-in admission control: if both TT bucket slots contain unrelated entries with quality >=8, decline a new depth<=0 entry rather than evict either; existing matching entries and empty slots follow the old path. Compare original Age and admission variant with validated native builds, 12 equal-time games per variant and default/fixed-depth speed tests. No change to evaluation, time budget, or public engine.

## Age search quality

Round 5 equal-time 24 games each: Age 9/6/9 (50%), Age-Retain 5/11/8 (43.75%), Age-QHist 8/10/6 (54.17%), Age-All 6/9/9 (43.75%; one truncated game provisionally scored draw). The early 5:1 result has not held up. Default matches pending. Keep Age as experimental baseline and shift to search-quality improvements. Inspection found that the passed-pawn extension is applied to the first quiet child but omitted from later quiet-child scout and re-search depths. Age-Passer applies the existing extension consistently to those children, without adding new extension conditions. Age-LMR lowers the additional late quiet reduction in deep non-PV nodes with nonpositive history from two plies to one; this may spend more nodes but recover overlooked alternatives. Age-Search combines both. Validate all variants and compare fixed-node quality, equal-time strength and latency; no reduced default budget. All experimental switches default off.

## Required match protocol — natural default play only

Jay clarified that Stonefish is not a clock-controlled engine in normal use. All development and acceptance head-to-heads must use the real getStonefishV64Move(game) and getStonefishV65Move(game) entrypoints without externally imposed time, node, depth or other search overrides, or benchmark-specific warmups. Each engine keeps its native adaptive policy and is allowed to spend unequal amounts of time. Measure elapsed move latency and win/draw/loss in the same games. Historical equal-time, equal-node and handicap results are diagnostic history only, not evidence of current default playing strength; do not rank or select candidates from them. Fixed-work correctness tests and fixed-depth throughput microbenchmarks remain separate engineering diagnostics, never matches or acceptance evidence. Workflow wall-time limits protect CI resources; if a job times out it is incomplete, not a chess result. Existing runs at older commits may finish under their original protocol; disregard constrained match results. The new default-only benchmark rejects artificial match modes and budget overrides. Historical workflows are manual-only to avoid rerunning obsolete experiments on every push. New natural Age matrix tests eight variants, eight color-paired games each, before larger final validation. All three acceptance targets remain unchanged.

## Age capacity and complete games

Completed natural-play Round 2 Combined: 1/5/2, 43.75%, 0.964x speed; control 2/5/1, 56.25%, 0.884x. Neither isolated default-position speedup nor old equal-time outcomes predict actual games. Age natural matrix still pending. Test Age with 4 MiB and 8 MiB transposition tables versus its original 2 MiB, and 4 MiB TT + 2 MiB evaluation cache versus original 1 MiB. Larger caches may retain deeper reusable results, at the cost of memory and potentially poorer locality. Build switches must be set before importing the WASM layout. Validate native generation, perft and legal deterministic search, run default-position latency, then 8 natural games per variant (32 total). Remove the 360-ply match cap: games end only when the chess game reports a terminal state. An infrastructure timeout leaves an incomplete shard, never a draw or passing acceptance result. All matches remain natural default, no time or work overrides.

## Age single-pass move ordering

Existing vector move selection scans scores once for the maximum, then scans again to find the first equal score. Experimental Age-OnePass maintains per-lane maximum and first index using SIMD compare/select; combines lane winners with the earliest-index tie break, and processes scalar tail normally. This is intended to preserve every ordering decision, not change search selectivity. Validate against original Age kernel with identical flags using cross-kernel perft, evaluator parity, exact opening move/score/node-count parity and native deterministic tests. Run eight natural default games for each of Age and Age-OnePass plus default-position latency. No new search limits. Do not declare a speed gain until data is available. The additional native SIMD instructions are confined to this experimental feature; the default remains original picker.

## Draw utility consistency on Age

First completed genuine default Age comparison (round 5): 2 wins, 6 draws, 0 losses; 62.5%, with separate 4-game speed ratios 1.853x and 0.994x. Both complete, but not yet meeting the speed or score goal. Draws dominate the sample. Source inspection found main search returns the root-oriented contempt value at detected draws, while quiescence search returns zero for the same draw predicate. Age-QDraw is an opt-in experiment that uses the same root-oriented draw utility in quiescence (no change to the draw rules, evaluation, time budget, or default Age). This may reduce horizon-dependent draw preferences; it is not guaranteed to increase wins. It leaves other terminal scoring paths unchanged and must pass native correctness tests and genuine default matches before selection. Prioritize evidence from natural play rather than constrained historical games.

## Picker differential validation

OnePass passed initial cross-kernel evaluation parity (6681 positions) and identical opening search move, score and nodes, with default-position screening 2.020x versus 1.520x for Age on separate runners. This is not proof of intrinsic speed; natural games pending. Add a direct test-only picker export and scalar oracle to exercise all suffix lengths, boundary sizes 1–256, both first and last ply buffers, ties, signed extreme scores and complete move/score swaps. The flag is not enabled in production candidate builds. Age-Passer first natural shard 2/2/0 (75%, 1.762x); other shard pending. Do not add further match matrices until existing natural-play evidence is available.

## Frozen final holdout book

Added 50 manually specified new opening continuations across ten standard families, selected without candidate results or engine evaluations, each with both colors (100 games). They are deeper continuations than the old development book, not wholly unrelated opening families; validate legality and uniqueness against all old starting positions. The holdout selector requires all 100 games with optional color-pair sharding, and the acceptance gate checks the exact book hash and game-ID/opening/color manifest, not merely the count. No final games are launched before choosing one candidate. This leaves all current development tests natural default only and avoids consuming more CI capacity for unvalidated variants.
