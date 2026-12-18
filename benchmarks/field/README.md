# Stonefish v6.7 tournament

[Compiled field](https://github.com/Grogu1010/StoneFish/actions/runs/50273128924) · [Live scores and game records](https://github.com/Grogu1010/StoneFish/actions/runs/50273464389)

This experiment compares 50 changes to a common Verify Select base against the unchanged v6.6. All candidates use the same internal pace coefficient of 0.38 instead of Select's 0.43. A score difference from the original Select benchmark cannot be attributed to the new mechanism alone. The 50 entries share move generation and search infrastructure.

Each match uses 50 colour-reversed pairs and no external time or node limit. Each completed game scores 1, 0.5 or 0 points from the candidate's perspective. The speed ratio divides v6.6's arithmetic mean wall time per move by the candidate's mean, including forced moves. A candidate must finish every game, score at least 50 points and achieve at least 3× speed on unrounded sums. A ply-cap result disqualifies that match.

## Reading results

In the Actions run, each batch report displays a table of all its candidates. The scores artifact name gives the batch leader's score and speed. Each results file contains all rows. Raw games are compressed individually and retained for 14 days. The last ranking step publishes leaderboard.json. Qualifiers rank first, then points, then speed, then lower numeric ID.

The independent confirmation uses 50 more reversed pairs for the highest-ranked qualifier only. Treat the initial scores as exploratory since selecting the best of 50 can overstate strength. No automatic release or changes to the live engine are part of this experiment.

## Schedule

The opening generator starts at index 3300 for the main schedule and 4400 for the holdout. Duplicate positions are skipped using the first four FEN fields across both sets. The fixed schedule is generated before play. Every candidate faces the same boards. One batch runs at a time. Each of its 16 workers runs games sequentially and rotates which pairs it gets across candidates.

| Batch | Candidates |
| --- | --- |
| 1 | Elastic |
| 2 | BishopColour, Evacuate, Momentum, Seventh |
| 3 | Outpost, Fork, Scarcity, Islands, WideRetry |
| 4 | Chain, Infiltrate, Disputed, Blockade, MaterialOdds |
| 5 | Battery, Sprint, FullBoard, MinorBalance, LateLeader |
| 6 | Phalanx, Retreat, Volatility, Contact, Recheck |
| 7 | Shelter, Resupply, Trust, BackRank, RootShare |
| 8 | Breakthrough, GuardDuty, ColdStart, FileGate, Recapture |
| 9 | Space, Follow, Deadlock, Exchange, StormGuard |
| 10 | Binder, KingMarch, TwoWings, ConnectedRooks, PawnStorm |
| 11 | KingEscort, Centralise, SafePush, Development, Opposition |

## Candidate index

| ID | Name | Mechanism |
| --- | --- | --- |
| 1 | Chain | Reward mutually reinforcing pawn chains and their advanced tips. |
| 2 | Outpost | Reward supported knights on forward squares outside enemy pawn attacks. |
| 3 | BishopColour | Penalise blocked pawns sharing a colour complex with a friendly bishop. |
| 4 | Battery | Reward rooks and queens occupying the same file without an intervening pawn on that file. |
| 5 | Phalanx | Value mobile adjacent pawns with two clear forward squares. |
| 6 | Shelter | Scale king shelter holes by enemy major-piece presence. |
| 7 | Breakthrough | Reward pawn levers that attack the opponent pawn chain. |
| 8 | Space | Score safe central territory controlled by pawns and unoccupied by friendly pieces. |
| 9 | Seventh | Reward rook invasions on the seventh rank with enemy pawns or a trapped king. |
| 10 | Binder | Penalise minor pieces pinned down directly in front of friendly pawns. |
| 11 | KingEscort | Reward king contact with advancing friendly pawns. |
| 12 | SafePush | Reward advanced pawn pushes onto vacant squares safe from opposing pawns. |
| 13 | Islands | Penalise disconnected groups of pawn files. |
| 14 | MinorBalance | Revalue bishops versus knights as the pawn count falls. |
| 15 | Contact | Score pawn attacks on opposing minors and major pieces separately. |
| 16 | BackRank | Detect kings without a free forward flight square against heavy pieces. |
| 17 | FileGate | Score rooks on semi-open and fully open files separately. |
| 18 | Blockade | Reward minor pieces blockading advanced enemy pawns. |
| 19 | Exchange | Reward extra material more when few non-pawn pieces remain. |
| 20 | TwoWings | Reward bishops when pawns remain on both wings. |
| 21 | ConnectedRooks | Reward adjacent rooks and rooks doubled on a file. |
| 22 | PawnStorm | Reward supported pawn pressure in the enemy king ring. |
| 23 | Development | Penalise a developed queen with multiple minors still on their home rank. |
| 24 | Opposition | Reward the side holding direct king opposition in pawn endings. |
| 25 | StormGuard | Value friendly minor defenders near a king facing a queen. |
| 26 | Evacuate | Search escapes from enemy pawn attacks first. |
| 27 | Infiltrate | Prefer moves entering the opposing king ring. |
| 28 | Fork | Order knight moves by attacks on enemy queens, rooks and king. |
| 29 | Sprint | Search imminent promotion threats early. |
| 30 | Retreat | Defer quiet retreats without a pawn threat during development. |
| 31 | Resupply | Prioritise quiet moves onto squares supported by friendly pawns. |
| 32 | GuardDuty | Bring defenders into the own king ring when enemy heavy pieces remain. |
| 33 | Follow | Prefer quiet replies that land near the last move. |
| 34 | KingMarch | Search king approaches to enemy pawns first in endings. |
| 35 | Centralise | Promote minor-piece moves from the rim to the central sixteen squares. |
| 36 | Momentum | Predict the next aspiration window from the last signed score change. |
| 37 | WideRetry | Use a full window as soon as either side of a narrow search fails. |
| 38 | Volatility | Track a running estimate of score noise to size aspiration windows. |
| 39 | Trust | Allow selective root search only on alternating depths and back it with regular full sweeps. |
| 40 | FullBoard | Disable selective root and partial-depth replacements and insist on a completed iteration. |
| 41 | Disputed | Reopen defensive lines when the shallow evaluation and the principal variation have opposing signs. |
| 42 | Scarcity | Protect every late alternative in endings with very few legal moves. |
| 43 | Elastic | Adapt late move reductions to search growth instead of using one static schedule. |
| 44 | ColdStart | Rebuild the principal variation from depth one even with a deep transposition hint. |
| 45 | Deadlock | Use the halfmove clock to increase urgency when an advantage is at risk of expiring. |
| 46 | MaterialOdds | Set draw value by the imbalance between pieces and pawns in asymmetric trades. |
| 47 | LateLeader | Require another full root sweep after the preferred move changes late. |
| 48 | Recheck | Challenge an apparent advantage with a deeper narrow search before accepting it. |
| 49 | RootShare | Track how much of each completed search was spent after a leader switch and resist early exits after costly changes. |
| 50 | Recapture | Protect all replies after a sequence of captures or an exchange on the same square. |

## Reproduction

Run `node benchmarks/field/build.cjs` from the repo root with Node 24 and WABT installed. The build checks the source hashes before changing model names, checks legal moves and verifies that searches leave the board intact. Run `node benchmarks/field/play.cjs schedule` to generate the two opening sets. The tournament workflow consumes the fixed build artifact so the roster is pinned across all jobs. To repeat after artifact expiry, rebuild and point the schedule job at the new run.
