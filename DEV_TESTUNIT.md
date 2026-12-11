# StoneFish v6.5 Dev Testunit

**CycleExit** is the experimental v6.5 build for the Dev tab, browser tournament worker and `v65` API preview. Home continues to use the released v6.4 engine.

This build checks whether a move or an opponent reply would cause threefold repetition. It can try a fresh continuation at two consecutive search depths. It also accounts for a bishop controlling the path of an advanced passed pawn. The search can still choose a draw. A material edge alone cannot establish that a position is won.

The build uses the [development recipe at e91d7ff](https://github.com/Grogu1010/StoneFish/blob/e91d7ff640bbe862fbb9a51d25bf1bd36ca5b443/.github/workflows/v6_5_cycle_exit.yml). The [16-game development comparison](https://github.com/Grogu1010/StoneFish/actions/runs/48897905241) uses normal play against v6.4 with colours reversed. Release acceptance requires a separate holdout.

The SHA-256 digest of `models/v6_5.js` is `0f0b96b1ef5005df8bb2fca3ffca6edcaa98efa8b2adbfd9fae97cbb0ab3a6f2`.
