# Precision vs Stonefish v6.6

Retain v6.6 as flagship. [Precision](https://github.com/Grogu1010/StoneFish/actions/runs/50180413207) played 100 complete games with 28 wins, 28 draws and 44 losses. The win/loss ratio was 0.636, below both 1.7 and 5. Mean move times were 300.8 ms for Precision and 1013.0 ms for v6.6 (3.368×). The 50 pairs scored 6 won, 28 tied and 16 lost. Both colours used opening indices 2900–2949, with 16 workers, natural timing and no reviewer searches.

## Selection and throughput

[Matched replay](https://github.com/Grogu1010/StoneFish/actions/runs/50180212686) used 27 close late positions with up to 14 pieces. Search depth is in plies. Time includes the two prior turns used to warm each engine, averaged over the three searches. Agreement with the recorded v6.6 move is a proxy only.

| Build | Depth | Mean ms | Agreement |
| --- | ---: | ---: | ---: |
| Rebound | 17.81 | 359.6 | 13/27 |
| Precision | 18.81 | 439.8 | 15/27 |
| Stride | 19.04 | 419.1 | 13/27 |

[Binaryen 120](https://github.com/Grogu1010/StoneFish/actions/runs/50180554769) preserved moves, scores, node counts and depths across 100 fixed-work replays. With eight warmups excluded, O3, O4 and Os achieved 0.989×, 0.983× and 0.990× the original throughput. Keep the existing kernel.

## Where games diverged

[Live player scores](https://github.com/Grogu1010/StoneFish/actions/runs/50183162819) were sampled on consecutive half-moves, excluding forced moves. Behind means both players scored Precision more than 100 centipawns down. Close means both scores were within 100 centipawns of equality. Groups overlap across checkpoints.

| Half-moves | Behind W/D/L | Close W/D/L |
| --- | --- | --- |
| 20–21 | 0/2/25 | 6/19/15 |
| 40–41 | 0/2/26 | 5/18/11 |
| 60–61 | 0/2/36 | 3/17/5 |
| 80–81 | 0/4/39 | 1/13/2 |

The starting positions vary in quality. A deficit at a checkpoint does not establish which move caused it. In the 50 games with both opening scores inside 150 centipawns, Precision scored 8/22/20. Investigate middlegame search on matched positions before assuming a further endgame extension will repair the match deficit.

On late non-forced moves within 150 centipawns of equality Precision averaged 20.21 plies against 21.92. The previous two trials used different openings, so their larger depth gaps cannot establish causation.
