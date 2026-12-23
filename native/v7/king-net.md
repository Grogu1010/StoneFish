# Stonefish v7 learning trials

This branch contains the original 1,514,293-position experimental network and the same selected policy and outcome heads. Neither experiment was promoted.

## Standard benchmark

Both trials use the original 50 varied openings from seed 701 with colours reversed. The opponent is unchanged v6.7. Each engine uses normal settings. These openings are separate from the self-play and screening seed ranges but have been reused during development.

| Engine | Wins | Draws | Losses | Points | ms per move |
|---|---:|---:|---:|---:|---:|
| [Cache fix](https://github.com/Grogu1010/StoneFish/actions/runs/51230346521) | 50 | 14 | 36 | 57 | 1013 |
| [Selected learning build](https://github.com/Grogu1010/StoneFish/actions/runs/51278726883) | 46 | 12 | 42 | 52 | 1115 |
| [Larger training set](https://github.com/Grogu1010/StoneFish/actions/runs/51283427223) | 39 | 21 | 40 | 49.5 | 1041 |

The paired score changes relative to the cache fix were −5 ± 5.56 and −7.5 ± 6.30 points respectively using approximate 95% margins across 50 pairs. The first build improved six results and worsened 15. The second improved seven and worsened 22. These trials do not establish which individual component caused the changes.

## Learning and selection

- The [larger evaluator](https://github.com/Grogu1010/StoneFish/actions/runs/51277694143) uses 256 units per perspective, a material term and phase and king layout dependent outputs. The standalone setting scored 2 wins, 3 draws and 7 losses in screening.
- [Self-play](https://github.com/Grogu1010/StoneFish/actions/runs/51277593998) used the reference engine at 1,024 nodes over 2,048 games with 246,904 decisions. Deeper reviews used up to 65,536 nodes per search for 6,063 suspected mistakes. In 3,687 cases another move scored at least 35 cp better. These are search estimates.
- [Policy and WDL training](https://github.com/Grogu1010/StoneFish/actions/runs/51277945197) used 15 shards and held one out by game. Policy ranked a target above one alternative in 75.55% of held-out pairs. Reviewed corrections received four times the training weight. Outcome log loss was 0.5214. The 81 unfinished games were excluded from outcome labels. The win, draw and loss estimates reflect short self-play and may be miscalibrated in full games.
- ARMX estimates material mistakes following forcing and quiet moves over recent history and adjusts move priority. It can select near ties after an all-rival check and an additional same-depth search. The engine used that option on 57 and 95 moves respectively. Risky attacking moves can receive one extra ply from depth four. The policy protects high-ranked moves from late reductions. Both builds keep the deterministic 4,194,304-node ceiling.
- [Two-generation selection](https://github.com/Grogu1010/StoneFish/actions/runs/51278294319) used 4,096 nodes per move against commit 8e0478f. Four entries played 12 games each, then four played 16 each. Games open after 240 half-moves counted as draws. A crossover duplicated a parent, repeating 16 games. The current script mutates duplicates. See selection.json. The winner used 65% neural evaluation, 35% classical evaluation, nine protected moves and six cp near-tie tolerance.
- [Expansion](https://github.com/Grogu1010/StoneFish/actions/runs/51279270073) scored 32,247,838 legal continuations from the training shards with the reference engine at depth one plus quiescence. Source records omit castling and en passant rights, so those rights were disabled for expansion. After filtering duplicate piece placements against all original boards including validation, [pretraining](https://github.com/Grogu1010/StoneFish/actions/runs/51280309141) used 31,169,741 teacher positions before fine-tuning on 1,514,293 original annotations. Held-out error rose from 85.372 to 87.041 cp on 101,988 boards.

## Reproduction

From the repo root use `node native/v7/make-host.cjs`, `node native/v7/build.cjs` and `WASM_CXX=clang++-18 node native/v7/build.cjs --browser`. Run `node --test native/v7/king-test.cjs native/v7/learning-test.cjs`. The checked-in weights and generated host work without training artifacts. The original training workflows require the corresponding archived data.

The first experiment ran as separate Actions stages. The consolidated v7-evolve.yml chains self-play, policy and outcome retraining, selection and a new 100-game match starting at seed 51001. Change native/v7/next-generation.txt on v7-learning to trigger a bounded cycle. It keeps the position network fixed and publishes test artifacts only. The combined workflow has not yet run end to end.
