'use strict';
// With a large reported edge and an unshielded king, check the engine's
// normal continuation before trusting an early exit against a queen.
const fs = require('node:fs');
const assert = require('node:assert/strict');
const [input, output] = process.argv.slice(2);
let src = fs.readFileSync(input, 'utf8');
function patch(anchor, replacement) {
  assert.equal(src.split(anchor).length, 2, anchor);
  src = src.replace(anchor, () => replacement);
}
patch('      const rootGuard = options.rootGuard !== false;',`      const rootGuard = options.rootGuard !== false;
      let exposed = false;
      if (adaptive && game.boardState.includes(-5 * game.side)) {
        const king = game.kingSq[game.side];
        let shield = 0;
        for (let file = Math.max(0,(king & 7)-1); file <= Math.min(7,(king & 7)+1); file++) {
          const pawn = (king & 56) + 8 * game.side + file;
          if (game.boardState[pawn] === game.side) shield++;
        }
        exposed = shield === 0;
      }`);
patch('const uncertain = !adaptive || sharp ||',`const verifyLead = exposed && prevScore >= 150;
        const uncertain = verifyLead || !adaptive || sharp ||`);
patch('if (adaptive && rootGuard && !rootInCheck && proofStable', 'if (adaptive && !verifyLead && rootGuard && !rootInCheck && proofStable');
patch('if (adaptive && lastFullDepth >= minConvDepth', 'if (adaptive && !verifyLead && lastFullDepth >= minConvDepth');
patch('if (adaptive && !sharp && lastFullDepth >= 9', 'if (adaptive && !verifyLead && !sharp && lastFullDepth >= 9');
fs.writeFileSync(output,src);
