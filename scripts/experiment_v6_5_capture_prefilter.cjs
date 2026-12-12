'use strict';
// Apply AFTER CaptureHint --native. Avoid speculative make/unmake on ordinary
// captures whose projected child hash cannot match either TT slot.
// No cutoff, move-order change, or legal-move bypass is intended.
const fs=require('node:fs'),assert=require('node:assert/strict'),path=require('node:path');
function once(s,a,b){assert.equal(s.split(a).length,2,a);return s.replace(a,()=>b);}
const layout=path.join(__dirname,'wasm_v64_layout.cjs');
let l=fs.readFileSync(layout,'utf8');
l=once(l,"['captureHintProbes', 0], ['captureHints', 0],","['captureHintProbes', 0], ['captureHints', 0], ['capturePrefilterSkips', 0],");
fs.writeFileSync(layout,l);
const file=path.join(__dirname,'wasm_v64_search.cjs');
let s=fs.readFileSync(file,'utf8');
s=once(s,"  b.addFunc('boostTTChildCaptures',",`  b.addFunc('captureChildMayHit', [['m',T_I32]],T_I32,[
    ['from',T_I32],['to',T_I32],['moving',T_I32],['captured',T_I32],['tag',T_I32],['ptr',T_I32],['key',T_I64]
  ],()=>d.seq(
    d.set('from',d.and(d.get('m'),d.i32(63))),
    d.set('to',d.and(d.shru(d.get('m'),d.i32(6)),d.i32(63))),
    d.set('moving',h.getBoard(d.get('from'))),
    d.set('captured',h.getBoard(d.get('to'))),
    // Special flags or promotion, en passant state, and uncertain castle
    // transitions all retain the exact original make/unmake path.
    d.if_(d.or(d.ne(d.and(d.shru(d.get('m'),d.i32(18)),d.i32(127)),d.i32(0)),
      d.or(d.ne(d.gget('ep'),d.i32(-1)),d.or(d.eqz(d.get('captured')),d.eqz(d.get('moving'))))),[
      d.ret(d.i32(1))
    ]),
    d.if_(d.and(d.ne(d.gget('castling'),d.i32(0)),d.or(d.eq(d.abs32(d.get('moving')),d.i32(6)),
      d.i64_ne(d.i64_and(d.i64_or(d.bit64(d.get('from')),d.bit64(d.get('to'))),
        d.i64(BigInt.asIntN(64,0x8100000000000081n))),d.i64(0n)))),[
      d.ret(d.i32(1))
    ]),
    // A real capture resets halfmove to zero, so any optional clock salt
    // is inactive. Piece, side, castle and EP deltas match native makeMove.
    d.set('key',d.i64_xor(d.i64_xor(d.gget('hash'),d.gget('zSide')),
      d.i64_xor(h.ld64A(M.Z_PIECE,zPieceIdx(d.get('moving'),d.get('from'))),
        d.i64_xor(h.ld64A(M.Z_PIECE,zPieceIdx(d.get('moving'),d.get('to'))),
          h.ld64A(M.Z_PIECE,zPieceIdx(d.get('captured'),d.get('to'))))))),
    d.set('tag',d.wrap(d.i64_shru(d.get('key'),d.i64(32n)))),
    d.set('ptr',h.ttBucketPtr(h.hashMix32(d.get('key'),M.TT_BUCKET_MASK))),
    d.if_(d.or(d.eq(d.ld32(d.get('ptr'),0),d.get('tag')),d.eq(d.ld32(d.get('ptr'),16),d.get('tag'))),[d.ret(d.i32(1))]),
    d.gset('capturePrefilterSkips',d.add(d.gget('capturePrefilterSkips'),d.i32(1))),
    d.i32(0)
  ),true);

  b.addFunc('boostTTChildCaptures',`);
const a=s.indexOf("  b.addFunc('boostTTChildCaptures',"),z=s.indexOf("  b.addFunc('alphaBeta',",a);
assert.ok(a>=0&&z>a);
let q=s.slice(a,z);
q=once(q,"d.if_(d.call('makeMove',d.get('m'),d.get('ply'),d.i32(0)),[",
  "d.if_(andThen(d.call('captureChildMayHit',d.get('m')),d.call('makeMove',d.get('m'),d.get('ply'),d.i32(0))),[");
s=s.slice(0,a)+q+s.slice(z);
s=once(s,"d.gset('captureHintProbes',d.i32(0)),d.gset('captureHints',d.i32(0)),",
  "d.gset('captureHintProbes',d.i32(0)),d.gset('captureHints',d.i32(0)),d.gset('capturePrefilterSkips',d.i32(0)),");
s=once(s,"  // 21. Utility / stats / reset exports",
  "  b.addFunc('getCapturePrefilterSkips',[],T_I32,[],()=>d.gget('capturePrefilterSkips'),true);\n  // 21. Utility / stats / reset exports");
fs.writeFileSync(file,s);
