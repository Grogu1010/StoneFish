# Gravity Ultra I

[Gravity I run 52279113594](https://github.com/Grogu1010/StoneFish/actions/runs/52279113594) played 50 openings in both colours against v6.7. Gravity scored 74 wins, 11 draws and 15 losses. The replay regenerated all opening histories and checked all 13,186 subsequent plies, 6,606 Gravity decisions and 100 endings. The original average move times were 1,660 ms for Gravity and 310 ms for v6.7.

## What separated these games

All 11 draws returned to a prior position at least twice, as did five wins. Only three draws ended by threefold repetition. Three ended on the 50-move rule, three with insufficient material and two in stalemate. Repetition alone would interfere with successful conversions. A single bad score would also interrupt recoveries. In one win three consecutive scores averaged about −621 centipawns.

The following two conditions together covered the entire set of non-wins. Neither occurred on any of the 4,317 decisions in the wins. Use the mean of the last three search scores from Gravity's perspective, including the proposed move. Forced turns and broken continuations reset the history.

| First condition reached | Wins | Draws | Losses |
|---|---:|---:|---:|
| Returning to a previous position with a mean at most +90 cp | 0 | 9 | 2 |
| At least six consecutive moves without check, capture or promotion with a mean at most −500 cp | 0 | 2 | 13 |
| Neither | 74 | 0 | 0 |

The native engine can also intervene earlier during a sharp decline, a sustained slide within a quiet sequence, or a deficit averaging at least 650 cp. The exact thresholds are in [gravity-ultra.cjs](gravity-ultra.cjs). This moved the first warning earlier in 17 games, reducing the median from Gravity's 30th decision after the opening to its 22nd. In all 26 games at least 20 more Gravity turns followed the first warning. These thresholds were selected on this match. A perfect separation on these records does not establish causation or predict a fresh result.

## What changes during play

Gravity completes its usual search and cycle handling. Only a flagged proposal invokes the extra search. It tests the incumbent one ply deeper and screens fresh legal alternatives that avoid immediate draws and repetition. Passing moves must survive a comparison at the incumbent's new depth. The maximum concession is 18 cp near equality, 35 cp when down at least 150 cp and 65 cp when down at least 450 cp. Forced moves and proven mates remain untouched.

If a qualifying alternative exists the original proposal is excluded. A competitive forcing move gets priority when breaking quiet play. A different quiet move can still be the best available correction. If no alternative clears the score floor the engine retains Gravity's choice. An intervention cannot guarantee that the position improves or that the motif never recurs. Speculative search memory is restored before the next turn. No opening number, stored move, result label or opponent evaluation is used to choose moves.

## Checks on the original non-wins

Each row uses the worker's zero-based game ID. Turns count only Gravity decisions after the common opening. The probe column gives one turn at which a local comparison found an eligible alternative. The local check reconstructed the board, ran a cold native search and tested the archived proposal at its recorded depth with its score history. The cache and helper scheduling can differ from a full game. This check only establishes that the engine could choose a different move at this point.

| Game | Result | Ending | Core warning | First signal | First warning | Probe turn | Total turns |
|---:|:---:|---|---:|---|---:|---:|---:|
| 1 | L | mate | 26 | decline | 21 | 29 | 66 |
| 2 | D | threefold | 39 | drift | 8 | 8 | 42 |
| 10 | D | stalemate | 60 | decline | 52 | 52 | 221 |
| 12 | L | mate | 21 | drift | 19 | 20 | 66 |
| 21 | L | mate | 26 | deficit | 4 | 4 | 33 |
| 24 | L | mate | 62 | decline | 40 | 40 | 176 |
| 27 | L | mate | 6 | deficit | 3 | 3 | 36 |
| 28 | L | mate | 37 | decline | 27 | 27 | 55 |
| 34 | L | mate | 7 | deficit | 3 | 3 | 69 |
| 43 | D | threefold | 11 | passive | 11 | 11 | 45 |
| 44 | D | 50 moves | 56 | repeat | 56 | 56 | 140 |
| 46 | D | threefold | 43 | decline | 37 | 38 | 80 |
| 57 | D | material | 48 | repeat | 48 | 48 | 126 |
| 60 | D | 50 moves | 35 | decline | 34 | 34 | 156 |
| 65 | L | mate | 33 | passive | 33 | 33 | 75 |
| 72 | D | stalemate | 20 | passive | 20 | 20 | 132 |
| 76 | L | mate | 26 | decline | 22 | 22 | 96 |
| 80 | L | mate | 10 | decline | 8 | 8 | 54 |
| 82 | L | mate | 25 | drift | 7 | 10 | 48 |
| 83 | L | mate | 42 | drift | 9 | 10 | 73 |
| 88 | D | material | 28 | decline | 22 | 23 | 111 |
| 89 | D | material | 42 | repeat | 42 | 65 | 86 |
| 90 | L | mate | 30 | passive | 30 | 30 | 50 |
| 92 | L | mate | 30 | passive | 30 | 30 | 50 |
| 98 | D | 50 moves | 133 | decline | 94 | 95 | 158 |
| 99 | L | mate | 15 | passive | 15 | 15 | 45 |

## Match audit

The worker test uses the same seed, v6.7, 50 colour-swapped openings, phase 6 and 16 shards. Checkpoints have a separate branch prefix. The play jobs do not retrieve the original game records. Only the report job fetches the 16 pinned original checkpoints and compares every ply of both sides. A win that follows a different line counts as a retained result only. The audit fails if any original winning line differs, and still uploads the per-game comparison in summary-ultra.json.

The distinction matters because even the unmodified parent produced different moves in local repeat searches. The report records the first different ply, whether the change came from the base search, an Ultra switch or the opponent, the number of interventions, wins retained, identical lines and conversions. The existing strength and speed targets remain 82 wins and at most 6× v6.7's mean move time.
