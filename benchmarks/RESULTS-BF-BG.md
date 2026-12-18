# Vector and Harbor vs v6.6

Keep v6.6 as flagship. Each new candidate completed 100 games at natural settings on 16 GitHub runners. No external reviewer searches were used. Both cleared 3× lower average move time. Neither reached 1.7 wins per loss or the 5:1 goal.

| Build | Wins / draws / losses | Points | W:L | Mean ms vs baseline | Speed |
| --- | --- | ---: | ---: | --- | ---: |
| [Sentinel](https://github.com/Grogu1010/StoneFish/actions/runs/50208414163) | 30 / 28 / 42 | 44 | 0.714 | 307.4 vs 973.4 | 3.166× |
| [Vector](https://github.com/Grogu1010/StoneFish/actions/runs/50215424915) | 25 / 26 / 49 | 38 | 0.510 | 305.8 vs 996.5 | 3.259× |
| [Harbor](https://github.com/Grogu1010/StoneFish/actions/runs/50217721655) | 31 / 24 / 45 | 43 | 0.689 | 315.4 vs 1042.1 | 3.304× |

Indices 3100–3149 supplied 50 reversed-colour pairs and 49 distinct starting FENs. Against the previous Sentinel schedule, [Vector](https://github.com/Grogu1010/StoneFish/actions/runs/50217721702) improved on 11 distinct starts, tied on 22 and declined on 16. [Harbor](https://github.com/Grogu1010/StoneFish/actions/runs/50219577849) improved on 11, tied on 25 and declined on 13. These runs reuse openings seen in development. An independent release test should use fresh starts.

## Where the time went

[Recorded node throughput](https://github.com/Grogu1010/StoneFish/actions/runs/50219577849) excludes forced moves. The match times above include all moves.

| Match side | Nodes per second | Nodes per move | Mean depth in plies |
| --- | ---: | ---: | ---: |
| Sentinel | 2,736,642 | 851,386 | 15.71 |
| v6.6 vs Sentinel | 2,815,801 | 2,791,059 | 18.33 |
| Vector | 2,750,174 | 853,163 | 16.24 |
| v6.6 vs Vector | 2,755,078 | 2,776,379 | 18.83 |
| Harbor | 2,846,966 | 910,429 | 15.59 |
| v6.6 vs Harbor | 2,936,515 | 3,097,540 | 18.33 |

The candidates process slightly fewer nodes per second. Their lower move times come from smaller searches. Node counts and nominal depth describe work, not the quality of the searched lines.

## Vector

The v6.6 self-play diagnostic contained 123 completed games and 18,854 timed moves. frequencyBF.json stores only aggregate counts from 11,172 non-promotion examples with numeric loss below 50 cp, depth at least 7, multiple legal moves and an absolute player score no greater than 500 cp. Normalise Black by reversing ranks and mirror origins on files e–h. The index is 64 times origin plus destination. The original report is not in the repository.

[Training](https://github.com/Grogu1010/StoneFish/actions/runs/50214902587) used these counts as a feature alongside piece type, geometry and phase, fitting 12,515 legal quiet choices. On 2,925 held-out examples the chosen move ranked 8.85 on average vs 12.35 with uniform scoring. The uniform baseline is not the existing search. [Native integration](https://github.com/Grogu1010/StoneFish/actions/runs/50215127445) checked the zero-weight patch against Sentinel at 300 fixed-work roots. Vector uses the intermediate policy scale in the native quiet move scorer.

## Harbor

Harbor independently adds king-relative friendly and enemy pawn counts to Sentinel's native evaluation, interpolating weights by game phase. [Fitting](https://github.com/Grogu1010/StoneFish/actions/runs/50215793315) used 13,360 positions. [Parity checks](https://github.com/Grogu1010/StoneFish/actions/runs/50215950421) passed on 12,121 roots within rounding tolerance. Mean absolute error against live search scores fell from 85.15 to 84.03 cp across 3,061 validation examples. That improvement did not produce a higher match score.
