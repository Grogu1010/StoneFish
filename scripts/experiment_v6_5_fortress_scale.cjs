'use strict';
// Narrow static drawish scaling, not a terminal draw or pre-solved move.
// A bare defending king on the promotion corner cannot be driven out by
// rook-file pawns alone or a wrong-colored bishop. Two knights vs a bare
// king are generally not forced wins; leave tactical mate search intact.
const fs=require('node:fs'),path=require('node:path');
const p=path.resolve(__dirname,'wasm_v64_eval.cjs');
let s=fs.readFileSync(p,'utf8');
const anchor="  b.addFunc('evaluateMiss',";
const helper=`  const bareKingFortress = (side,other,corner,fileMask,wrongMask) => {
    const p=d.gget(side+'Pawns'),b=d.gget(side+'Bishops');
    return d.and(
      d.and(d.eqz(d.get(other+'mc')),d.eqz(d.get(other+'pc'))),
      d.and(d.eq(d.gget(other==='w'?'wk':'bk'),d.i32(corner)),
        d.and(d.i64_ne(p,d.i64(0n)),d.and(d.i64_eqz(d.i64_and(p,d.i64(~fileMask))),
          d.or(d.eqz(d.get(side+'mc')),
            d.and(d.eq(d.get(side+'mc'),d.i32(1)),d.i64_ne(d.i64_and(b,d.i64(BigInt.asIntN(64,wrongMask))),d.i64(0n)))))))
    );
  };
`;
function patch(from,to){if(s.split(from).length!==2)throw Error('Fortress anchor mismatch '+from);s=s.replace(from,to);}
patch(anchor,helper+anchor);
const branch=`    // Known drawish material/geometry: static utility only. Search
    // still checks terminal mate and all legal moves normally.
    d.if_(d.or(
      d.or(bareKingFortress('w','b',56,A_FILE_64,0xaa55aa55aa55aa55n),
           bareKingFortress('w','b',63,H_FILE_64,0x55aa55aa55aa55aan)),
      d.or(d.or(bareKingFortress('b','w',0,A_FILE_64,0x55aa55aa55aa55aan),
                bareKingFortress('b','w',7,H_FILE_64,0xaa55aa55aa55aa55n)),
        d.and(d.eqz(d.or(d.get('wpc'),d.get('bpc'))),
          d.or(d.and(d.and(d.eq(d.get('wmc'),d.i32(2)),d.eqz(d.get('bmc'))),d.eq(d.popcnt64(d.gget('wKnights')),d.i32(2))),
               d.and(d.and(d.eq(d.get('bmc'),d.i32(2)),d.eqz(d.get('wmc'))),d.eq(d.popcnt64(d.gget('bKnights')),d.i32(2))))))
    ),[
      d.set('val',d.i32(8)),
      d.if_(d.gget('evalCacheEnabled'),[
        d.st64(d.get('entryPtr'),d.gget('hash'),0),
        d.st32(d.get('entryPtr'),d.get('val'),8),
        d.st32(d.get('entryPtr'),d.gget('evalCacheEpochCount'),12)
      ]),
      d.ret(d.get('val'))
    ]),

`;
patch("    // Mopup branch",branch+"    // Mopup branch");
fs.writeFileSync(p,s);
console.log('Narrow drawish fortress utility enabled.');
