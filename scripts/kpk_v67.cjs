'use strict';

// Generate distances to safe promotion by retrograde analysis. Pawn moves
// north on files a-d. Rotate ranks and reflect files at lookup time.
// Store no moves. Zero means drawn (or illegal), positive means won.
function buildKPK() {
  const size = 24 * 64 * 64 * 2;
  const table = new Uint8Array(size);
  const distance = (x,y) => Math.max(Math.abs((x&7)-(y&7)), Math.abs((x>>3)-(y>>3)));
  const squares = Array.from({length:64}, (_,i)=>i);
  const steps = squares.map(k=>squares.filter(t=>distance(k,t)===1));
  const attacks = (p,k) => (k>>3)===(p>>3)+1 && Math.abs((p&7)-(k&7))===1;
  const index = (p,a,b,t) => ((((p>>3)-1)*4+(p&7))*64+a)*128+2*b+t;
  // At promotion at least one of queen/rook wins unless the pawn is
  // immediately capturable. A rook avoids a queen-only stalemate.
  const pending = [];
  for (let p=8;p<56;p++) {
    if ((p&7)>=4) continue;
    for (const a of squares) for (const b of squares) {
      if (a===p || b===p || distance(a,b)<=1) continue;
      const white = index(p,a,b,0);
      if (!attacks(p,b)) {
        const to=p+8;
        if (p>=48 && a!==to && b!==to && (distance(b,to)>1 || distance(a,to)===1))
          table[white]=1;
        else pending.push(white);
      }
      if (distance(p,b)!==1 || distance(a,p)===1) pending.push(white+1);
    }
  }
  // Synchronous passes: first discovery gives shortest forced conversion
  // against the defender's longest resistance.
  const next = [];
  for (let ply=2; ;ply++) {
    let count=0;
    for (const id of pending) {
      const b=(id>>1)&63, a=(id>>7)&63, q=id>>13;
      const p=8+(q>>2)*8+(q&3);
      let won=false;
      if ((id&1)===0) {
        for (const t of steps[a]) {
          if (t!==p && distance(t,b)>1 && table[index(p,t,b,1)]) { won=true; break; }
        }
        if (p<48 && p+8!==a && p+8!==b) {
          if (table[index(p+8,a,b,1)]) won=true;
          if (p<16 && p+16!==a && p+16!==b && table[index(p+16,a,b,1)]) won=true;
        }
      } else {
        let legal=0;
        won=true;
        for (const t of steps[b]) {
          if (distance(a,t)<=1 || attacks(p,t)) continue;
          legal++;
          if (t===p || !table[index(p,a,t,0)]) { won=false; break; }
        }
        if (!legal && !attacks(p,b)) won=false;
      }
      if (won) next.push(id);
      else pending[count++]=id;
    }
    if (!next.length) break;
    for (const id of next) table[id]=ply;
    pending.length=count;
    next.length=0;
  }
  return table;
}
module.exports = { buildKPK };
