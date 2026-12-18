# Select defensive experiments

Retain v6.6 as flagship and Verify Select as the experimental reference. Both trials completed 100 games against v6.6 on indices 3200–3249 with reversed colours, natural time, 16 runners and no reviewer searches. The target is 50 points and 3× speed in one run.

| Variant | Wins / draws / losses | Points | Mean ms, trial / v6.6 | Speed |
| --- | --- | ---: | --- | ---: |
| [Select](https://github.com/Grogu1010/StoneFish/actions/runs/50241337118) | 31/24/45 | 43 | 332.2 / 1034.2 | 3.113× |
| [Hold](https://github.com/Grogu1010/StoneFish/actions/runs/50263258550) | 29/19/52 | 38.5 | 343.9 / 1001.8 | 2.913× |
| [Counter](https://github.com/Grogu1010/StoneFish/actions/runs/50266024731) | 32/15/53 | 39.5 | 344.4 / 962.4 | 2.794× |

[Select diagnostics](https://github.com/Grogu1010/StoneFish/actions/runs/50263115365) identified 31 games where both live evaluations on plies 20 and 21 put Select more than a pawn behind. Select scored 1.5 points on those starts. Hold and Counter each scored 2. On the other 69 games Select scored 41.5, Hold 36.5 and Counter 37.5. This grouping uses Select's play after the opening and is exploratory.

Hold adjusted the engine's draw score according to material and static evaluation and restricted additional cycle-avoidance searches. It improved on 11 paired starts, tied 23 and declined on 16. Counter preserved Select's draw policy and allowed checking sacrifices at the negative-capture cutoff near the top of quiescence search. It improved on 7 paired starts, tied 28 and declined on 15. Neither is a demonstrated upgrade.

[Disabled-rule checks](https://github.com/Grogu1010/StoneFish/actions/runs/50263926705) matched Select's move, score, depth and node count in all 300 fixed-work positions. This supersedes a failed test invocation in which the build script overwrote the shard argument.

[First differences](https://github.com/Grogu1010/StoneFish/actions/runs/50268754373) appeared on candidate moves by ply 20 in 53 Hold games and 74 Counter games. The unchanged v6.6 player diverged first in 32 and 18 games respectively. Identical starts do not imply identical timed search trajectories. The first difference does not identify a blunder.
