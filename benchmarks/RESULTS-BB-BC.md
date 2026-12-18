# Focus and Atlas vs v6.6

Both builds cleared 3× mean move speed. Neither reached the 1.7 wins per loss minimum or the 5:1 goal. Keep v6.6 as flagship.

| Candidate | W/D/L | W:L | Points / 100 | Candidate / v6.6 mean ms | Speed |
| --- | --- | ---: | ---: | --- | ---: |
| [BB Focus](https://github.com/Grogu1010/StoneFish/actions/runs/50185222688) | 24/29/47 | 0.511 | 38.5 | 315.7 / 1010.1 | 3.200× |
| [BC Atlas](https://github.com/Grogu1010/StoneFish/actions/runs/50187946944) | 28/25/47 | 0.596 | 40.5 | 318.4 / 1006.0 | 3.160× |

Both runs used 16 GitHub workers, natural move selection without external budgets or reviewer searches, and both colours from opening indices 3000–3049. All games finished. [Paired verification](https://github.com/Grogu1010/StoneFish/actions/runs/50190207182) confirmed identical starts and colours and 50 distinct opening positions. Atlas scored better on 15 pairs, the same on 22 and worse on 13. The two-point gain is inconclusive. Precision played different openings.

## Search and training

[The middlegame replay](https://github.com/Grogu1010/StoneFish/actions/runs/50184958207) compared four builds on 60 positions. Focus matched 40 recorded v6.6 moves, Sweep 37, Pulse 35 and Precision 31. Agreement was a selection proxy and did not predict a winning match.

[Training](https://github.com/Grogu1010/StoneFish/actions/runs/50185412352) used 7,054 filtered positions from AY and AZ to fit regularised piece-square corrections. On 3,750 BA validation positions the average absolute difference between raw evaluation and v6.6 search scores fell from 89.26 to 85.60 centipawns. BA was used to choose correction scale. Neither BB nor BC supplied training data. The committed table lets buildBC.cjs regenerate Atlas without the archived games.

Atlas lost 13 and won 3 of the 29 games both engines rated within a pawn at half-moves 40–41. Its close late positions showed 12 drops of at least a pawn on the next turn against 8 for v6.6. These observations use live scores and cannot attribute errors to specific moves.
