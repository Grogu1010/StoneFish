# v6.7 trials against v6.6

Keep v6.6 as flagship. Both candidates passed the speed target and missed the minimum strength of 1.7 wins per loss and the goal of 5.

| Trial | W/D/L | W:L | Mean ms (candidate / v6.6) | Speed | Opening pairs won/tied/lost |
| --- | --- | --- | --- | --- | --- |
| [AY Rebound](https://github.com/Grogu1010/StoneFish/actions/runs/50167700660) | 26/21/53 | 0.491 | 325.0 / 1035.5 | 3.186× | 6/19/25 |
| [AZ Balance](https://github.com/Grogu1010/StoneFish/actions/runs/50170693211) | 25/22/53 | 0.472 | 330.1 / 1062.5 | 3.218× | 1/28/21 |

Each match used 16 GitHub runners, natural player settings and 50 reversed-colour pairs. All games finished. AY used opening indices 2700–2749 and AZ used 2800–2849. Compare each against its own baseline. Speed uses the ratio of arithmetic mean move times including forced moves.

## Search observations

The [AY](https://github.com/Grogu1010/StoneFish/actions/runs/50170543207) and [AZ](https://github.com/Grogu1010/StoneFish/actions/runs/50174284558) diagnostics count drops of at least 100 centipawns by the same player's next turn, starting within 150 centipawns of equality. The counts exclude forced moves and mate scores from the change calculation. These are live estimates and cannot establish a blunder.

| Trial | Candidate drops / close moves | v6.6 drops / close moves | Late drops, candidate / v6.6 |
| --- | --- | --- | --- |
| AY | 22 / 2702 | 11 / 2658 | 11 / 6 |
| AZ | 18 / 2770 | 12 / 2607 | 11 / 6 |

In close late positions, mean search depth trailed v6.6 by 2.58 plies in AY and 2.28 in AZ. Test endgame search changes on matched positions before spending another full match on time allocation alone.

[History trimming](https://github.com/Grogu1010/StoneFish/actions/runs/50168203044) preserved move, score, depth and node count on 68 replay positions. The 64 timed comparisons after warmup yielded only 1.00135× speed. Neither candidate uses this change.
