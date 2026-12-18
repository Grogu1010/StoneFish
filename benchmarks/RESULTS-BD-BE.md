# Shield and Sentinel vs v6.6

Keep v6.6 as flagship. Both trials cleared the 3× speed requirement. Neither reached 1.7 wins per loss or the 5:1 goal.

| Trial | W/D/L | W:L | Points | Mean ms, candidate / v6.6 | Speed | Opening pairs won/tied/lost |
| --- | --- | ---: | ---: | --- | ---: | --- |
| [Shield](https://github.com/Grogu1010/StoneFish/actions/runs/50205503289) | 25/28/47 | 0.532 | 39 | 319.8 / 1027.7 | 3.213× | 7/22/21 |
| [Sentinel](https://github.com/Grogu1010/StoneFish/actions/runs/50208414163) | 30/28/42 | 0.714 | 44 | 307.4 / 973.4 | 3.166× | 6/27/17 |

Each match used 16 runners, 50 reversed-colour pairs, natural search and no external reviewer. All 200 games finished. Shield used indices 3000–3049 and Sentinel used 3100–3149. Differences across opening sets cannot isolate the effect of a search change.

## Shield

[Replay](https://github.com/Grogu1010/StoneFish/actions/runs/50205229716) compared Precision and three variants across 112 positions. Shield retained the Precision kernel and used smaller late-move reductions when it detected danger. It averaged 16.77 plies and 490 ms versus 16.47 and 494 ms for Precision. [Matched results against Atlas](https://github.com/Grogu1010/StoneFish/actions/runs/50208266885) showed 13 improved pairs, 19 unchanged and 18 worse for a loss of 1.5 points.

## Sentinel

[The risk model](https://github.com/Grogu1010/StoneFish/actions/runs/50205649860) was fitted on 14,812 non-forced positions from AY, AZ and BA. Inputs include material, static evaluation, legal move count and the transposition table depth hint. The target is a drop of at least 40 centipawns on the same player's next turn from a search score within 250 centipawns of equality. The separate Atlas sample had 62/842 such drops in the highest risk group and 21/1590 in the lowest.

Sentinel uses Precision as its base. [The timing audit](https://github.com/Grogu1010/StoneFish/actions/runs/50211176580) found the following non-forced searches. Factors scale an internal budget and do not dictate elapsed time.

| Factor | Moves | Mean ms | Drops / eligible |
| ---: | ---: | ---: | ---: |
| 0.75 | 985 | 167 | 12 / 977 |
| 0.96 | 2221 | 361 | 88 / 2189 |
| 1.00 | 3492 | 233 | 16 / 2929 |
| 1.32 | 943 | 631 | 67 / 937 |

These figures show that the predictor separates risk levels. The matched control below compares the entire time allocation policy.

## Matched Precision control

[Precision on indices 3100–3149](https://github.com/Grogu1010/StoneFish/actions/runs/50211316582) finished 27/20/53 against v6.6 and scored 37 points at 3.482× speed (282.1 ms versus 982.4 ms). Sentinel scored 44 on the same schedule. The seven-point gain came from three more wins, eight more draws and eleven fewer losses. Sentinel spent 25.3 ms more per move on average.

[Verification](https://github.com/Grogu1010/StoneFish/actions/runs/50213811887) confirmed the colours and starting positions matched across both runs. All 100 games per build count. The 50 opening pairs contained 49 distinct starting FENs. Sentinel improved on 15 distinct starts, tied on 25 and declined on 9. A two-sided sign-flip test grouping both colours and duplicate FENs together gave p = 0.104. The observed difference warrants further testing and does not establish a reliable strength gain. Neither build qualifies for release.
