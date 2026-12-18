# Harbor time and strength experiments

The current benchmark target is at least 50 points from 100 completed games against v6.6 and at least 3× faster mean move time in the same match. One draw earns half a point. Matching this score on one schedule does not establish equal underlying strength. Historical results used a stricter win/loss threshold. All results below used natural engine times, at most 16 active games, paired colours and live player scores only.

## Development schedule

[Verified comparison](https://github.com/Grogu1010/StoneFish/actions/runs/50236361259) on 3100–3149. There were 50 opening pairs and 49 distinct starting FENs. The close group uses the original Harbor match's first scores from both colours, both inside 150 centipawns, for all builds.

| Build | W/D/L | Points | Speed | Mean ms, trial / v6.6 | Close W/D/L |
| --- | --- | ---: | ---: | --- | --- |
| [Harbor](https://github.com/Grogu1010/StoneFish/actions/runs/50217721655) | 31/24/45 | 43 | 3.304× | 315.4 / 1042.1 | 6/20/14 |
| [Plus](https://github.com/Grogu1010/StoneFish/actions/runs/50227833127) | 30/23/47 | 41.5 | 3.077× | 321.9 / 990.4 | 8/14/18 |
| [Deep](https://github.com/Grogu1010/StoneFish/actions/runs/50229814399) | 37/17/46 | 45.5 | 2.690× | 398.0 / 1070.8 | 12/13/15 |
| [Deep Guard](https://github.com/Grogu1010/StoneFish/actions/runs/50232031528) | 34/24/42 | 46 | 2.336× | 443.7 / 1036.4 | 10/16/14 |
| [Deep Verify](https://github.com/Grogu1010/StoneFish/actions/runs/50232031528) | 40/23/37 | 51.5 | 2.284× | 463.1 / 1057.7 | 11/19/10 |

Plus and Deep allowed up to 17% and 85% extra internal time respectively. Guard extended search on defensive pressure. Verify postponed early convergence when the leading move looked stable in a close position. Verify scored six points above Deep, with a two-sided paired sign-flip p of 0.228, grouping repeated FENs. That gain was inconclusive.

## Transposition table experiments

At identical depths on [71 matched positions](https://github.com/Grogu1010/StoneFish/actions/runs/50228090546) a 2 MiB table cut total time from 28.05 s to 26.58 s relative to 4 MiB. The 8 and 16 MiB tables took 29.82 and 28.65 s. On [197 matched turns with memory retained between searches](https://github.com/Grogu1010/StoneFish/actions/runs/50229950644) 2 MiB took 48.06 s against 46.09 s for 4 MiB. All match builds retain 4 MiB.
