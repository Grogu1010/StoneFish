# v7 odds referee

Keep the standard match separate. From the repository root, build the desired v7 engine first. Run `node native/v7/odds.cjs material N` with N from 0 through 15, then `node native/v7/odds.cjs material report` in the directory containing all logs. Substitute `turn` for both commands to test turn odds. Each report replays all games and checks legality and final results. Both tests use 50 games per colour, starting before the first move. A pass requires at least one win and at least twice as many wins as losses. Draws are reported separately.

Material odds retain all pawns and a king, rook, bishop and knight on their original squares. The eight ways to choose the retained pieces rotate in colour-swapped pairs. Only the remaining rook keeps castling rights.

Turn odds begin with White. v6.7 usually plays twice. Check immediately passes play to the checked side. When v6.7 starts in check, its forced escape counts as its first move. Giving check ends the pair immediately. A double pawn push on move one gives no en passant opportunity on move two. Repetition distinguishes first and second moves. Both engines receive only ordinary board snapshots and position counts. All scheduling, legal move validation, king protection and adjudication happen in the referee.
