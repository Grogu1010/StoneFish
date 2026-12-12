# StoneFish v6.5 Dev Testunit

**ExposedLead (FastCycle + ExposedLead)** is the experimental v6.5 build for the Dev tab, browser tournament worker and `v65` API preview. Home continues to use the released v6.4 engine.

This build accelerates exact historical repetition checks and requires stronger verification before early search exits when a reported advantage accompanies an exposed king and an opposing queen. Defensive repetitions remain legal and available. The model is byte-identical to the guard artifact in the [16-game development screen](https://github.com/Grogu1010/StoneFish/actions/runs/48906647908): 7 wins, 7 draws, 2 losses, 65.625% score, 3.5:1 win/loss, 1.182x pooled mean move speed, two repetition draws, no truncations.

The separate [32-game transfer screen](https://github.com/Grogu1010/StoneFish/actions/runs/48907840258) is intended to test generalization. The 2.5x speed, 5:1 win/loss and 83.333% match-score release targets are not established. User requested this experimental promotion; release v6.4 and final holdout remain unchanged.

The SHA-256 digest of `models/v6_5.js` is `e99d9d46e296e6c703927878df6d6ff22b93ecf1a1695676368f46ceb7685584`.
