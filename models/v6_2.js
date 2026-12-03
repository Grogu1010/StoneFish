// Stonefish_v6.2 — Dev mode model with ARMX 1.5
function getStonefishV62Move(game) {
  if (typeof getStonefishV61Armx15FullMove === 'function') {
    return getStonefishV61Armx15FullMove(game);
  }
  if (typeof getStonefishV61Move === 'function') {
    return getStonefishV61Move(game);
  }
  const raw = game.fastMoves();
  return raw.length ? raw[0] : null;
}

if (typeof globalThis !== 'undefined') globalThis.getStonefishV62Move = getStonefishV62Move;
if (typeof window !== 'undefined') window.getStonefishV62Move = getStonefishV62Move;
if (typeof self !== 'undefined') self.getStonefishV62Move = getStonefishV62Move;
