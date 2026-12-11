# CycleExit development record

The aim is to convert an advantage before threefold repetition while keeping a draw available to the defender. All results here use development positions. The final holdout is untouched.

## What the historical games show

The 40 fixtures in `v6_5_cycle_exit.json` are the last candidate decisions of repetition games in the 24 accessible four-game CloseProof or StaticContext vs v6.4 jobs from run 48880260053. These are 96 games from a larger tournament. A job ID and a game ID together identify a game. Each fixture contains the opening and the full subsequent move sequence before the decision. Replay asserts that the recorded move and optional reply really create a third occurrence.

An independent single-thread Stockfish 17.1 reference sampled every fourth candidate turn and the last four candidate turns. At 100,000 nodes per position, 901 samples across the 40 games yielded 12 games with at least one estimate of +100 cp or more, six with +150 cp or more, and only one with +100 cp at the last candidate turn. Sampling a maximum favours noisy high estimates. A centipawn threshold does not establish a forced win.

A second check at 900,000 nodes on every final decision gave exactly 0 cp in 39 positions. The exception was game 66 in job 150319633512, with +95 cp for Black and Qh1+ as the preferred continuation. A repeat can be a good practical defence in many of these positions. No draw is disabled globally.

## What the candidate does

* A legal move is checked against exact position counts and every legal reply. Positions reached twice previously can yield a draw immediately or on the opponent's reply.
* In a position evaluated at +150 cp or better, the engine can switch before a second occurrence if the fresh continuation matches the previous score at two consecutive depths. When a draw is available to the opponent, the previous optimistic score no longer sets the threshold. A fresh continuation normally needs +65 cp at both depths.
* A more speculative exception allows ties at the draw value with a material advantage of at least one pawn, at least three points of extra non-pawn material, static evaluation of at least −200 cp and full-root depth of at least 12. The alternative still needs completed searches at both depths. The two probes share caches. They are not independent proofs.
* The later EarlyCycle experiment also checks that material exception on second occurrences. MaterialDraw additionally changes negative contempt to +22 cp with the stated material edge, static evaluation above −200 cp and at least three reversible plies. This can affect other lines of play before an actual repetition is available. Material can be misleading and this requires further defensive testing.
* BishopBlockade discounts a high passed pawn when a defending bishop occupies or attacks one of the next two squares, the advancing side has no other pieces except its king and pawns, and phase is at most six. The correction runs after the pawn cache lookup. It is a positional heuristic. A pinned or overloaded bishop might not be able to stop the pawn.

## Evaluation and regression checks

The bishop correction passed 16 perft positions at depths two and three, 6,681 incremental evaluation and check comparisons, and 64 cache checks. The 20 mirrored and control checks in `v6_5_bishop_contract.cjs` include a position where inherited asymmetric trade weights and endgame scaling produce a 3 cp difference in the adjustment after reflection.

On two seeded sets of 256 synthetic bishop-versus-pawns positions where the correction changed the score, the mean absolute error against a 60,000-node reference fell from 469.88 to 393.36 cp and from 462.58 to 362.52 cp. The reference scores were clipped to ±1200 cp. Of 512 positions, 351 improved. This deliberately selects affected positions and says little about how often they occur in games.

## Natural games

Each row uses the same eight development openings with colours reversed, the immutable v6.4 opponent and no clock overrides. The speed ratio divides v6.4 mean move latency by candidate mean move latency. Intervals are approximate paired 95% intervals from the repository harness.

| Run | Build | W / D / L | Score | Interval | Repetition draws | Mean speed |
| --- | --- | --- | --- | --- | --- | --- |
| 48896735168 | CycleExit with early consensus | 2 / 8 / 6 | 37.5% | 27.1–47.9% | 4 | 1.959× |
| 48897344676 | Same plus BishopBlockade | 0 / 6 / 10 | 18.75% | 1.5–36.0% | 2 | 1.809× |
| 48897905241 | Full search with EarlyCycle and MaterialDraw | 4 / 10 / 2 | 56.25% | 36.1–76.4% | 5 | 1.066× |

The first six local games of the original consensus experiment had 1 win, 4 draws and 1 loss with 2.752× mean speed. The two subsequent 16-game scores above were poor. The final row removes the experimental early exit and adds EarlyCycle and MaterialDraw. It changes multiple factors, so the difference cannot be attributed to a single feature. No final holdout or release approval follows from this screen.

## Historical continuations

Each continuation replays all original moves before the specified decision. Both engines then start with fresh search state and play under normal default settings. The archive is deliberately small and selected for diagnosis. The same position can produce different moves across timed runs.

The full-search model named `conv` in the archive is the v6.5 Dev Testunit installed in [main commit ec06932](https://github.com/Grogu1010/StoneFish/commit/ec06932359275c3bf9a8199415b300f8946c5589). The `guard` variant disables early confidence exits and root reduction while the engine reports at least +150 cp, the opponent still has a queen and no friendly pawn shields the king on the next rank. It keeps the existing search deadline and target depth. This variant has only targeted replay evidence.

| Game | Fixture index | Candidate moves before final decision | Full search | Guard |
| --- | --- | --- | --- | --- |
| 66 | 4 | 0 | Win and fifty-move draw | Two wins |
| 66 | 4 | 5 | Win | Untested |
| 55 | 0 | 21 | Win | Draw |
| 46 | 31 | 36 | Threefold draw | Win |
| 89 | 7 | 26 | Threefold draw | Threefold draw |

In game 66 on move 47, Black originally repeated with Qh5+. In both archived full-search replays Black chose Qxc4 instead. The first ended with Qg7# on move 105. The second reached the fifty-move threshold. Merely breaking a cycle is insufficient for conversion.

The full-search candidate avoided the immediate repetition in the single final position where the 900,000-node reference still saw an advantage. Across the 40 final decisions it chose 12 immediate repetitions and left 14 possible repetition replies, compared with 13 and 14 for the parent in a separate timed replay. Direct mirrored tests retained the draw in all four losing cases and avoided it in all four winning cases. Both the full-search and guard builds passed those tests, the five mate-in-one fixtures and five live search checks.

## Reproduction

Use the build commands in `.github/workflows/v6_5_cycle_exit.yml` at e91d7ff in a disposable build directory. Copy the resulting model into a separate checkout containing the replay scripts. Run the following from the repository root with the resulting full-search model. The independent reference can be a native UCI executable or the single-thread Stockfish 17.1 JavaScript CLI. It is used only for offline analysis.

```sh
node --test tests/v6_5_cycle_exit.test.js tests/v6_5_cycle_archive.test.js
node benchmarks/v6_5_cycle_exit.cjs models/v6_5.js
node benchmarks/v6_5_cycle_continuation.cjs models/v6_5.js 4 0
node scripts/experiment_v6_5_exposed_lead.cjs models/v6_5.js guard.js
node benchmarks/v6_5_cycle_continuation.cjs guard.js 31 36
node benchmarks/v6_5_cycle_reference.cjs "$STOCKFISH" sample
node benchmarks/v6_5_cycle_reference.cjs "$STOCKFISH" final
```

The archive test independently verifies legal moves, terminal status and final positions from the saved lines. It does not require the live engine to recreate identical timed decisions.
