# StoneFish v7 Goblin

This experimental native build starts at Gravity I, commit `587631bfc13b42b43fcb89fdb0c822ecf4c54d77`. The 150 planning signals, v6.7 opponent and paired opening generator are unchanged. The browser bundle remains at the base version.

## How Goblin chooses a move

When behind, the neural evaluation now counts real attacks into the opposing king's ring, coordinated attackers, threats against major pieces and pawn targets. The bonus grows with the deficit and caps at 44 centipawns. The parallel search keeps testing defensive alternatives even when successive iterations agree on a large disadvantage.

After the full root pass, Goblin can compare the leader with up to two near alternatives. Each candidate gets a private copy of the board and a fresh search table. The first pass examines every legal reply at short depth. A second pass deepens the four most promising replies and the main search's suggested refutation when available. These estimates use only StoneFish's own analysis. The opponent's engine, future moves and opening numbers are unavailable to the selector.

Goblin compares how quickly the strongest defence becomes apparent. A natural move that fails after deeper analysis makes a position harder to defend. The resulting preference can trigger a new search. A change requires a full search inside the allowed score range, a deeper test and a final safety check. The allowance varies from 3 centipawns when ahead to at most 40 when badly behind. The reported move score remains the search evaluation.

## Reproduction

Use the pinned Ember weights and checksum verified by `native/v7/build.cjs`. From the repository root, follow the checkout and fetch steps in `.github/workflows/v7-planner.yml`, then run

```sh
node native/v7/build.cjs --profile --ember
node native/v7/plan-ember-test.cjs
node native/v7/goblin-test.cjs
```

The single worker match uses 16 shards and 50 colour-reversed pairs against v6.7. Only completed games count. The summary records the total positions examined by reply surveys, candidate moves surveyed, further checks attempted, and practical switches. Draws count as half a point for match score. The target requires 82 outright wins and mean time per move at most 6 times v6.7. No automatic follow-up trial or promotion is configured.
