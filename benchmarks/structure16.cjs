'use strict';
// Add a white-minus-black correction in centipawns to the tapered
// evaluation. All terms depend only on the board, so cached values can
// be reused after a transposition or after either player changes plan.
module.exports=function augment(wat){
 const code=`
 (func $structure (export "bishopStructure") (param $p i64) (param $b i64)
   (param $all i64) (param $white i32) (result i32)
   (local $ahead i64) (local $defended i64) (local $locked i64)
   (local $complex i64) (local $score i32) (local $same i32)
   ;; Mask the edges before shifting sideways, then advance one rank.
   local.get $p i64.const 0xfefefefefefefefe i64.and i64.const 1 i64.shr_u
   local.get $p i64.const 0x7f7f7f7f7f7f7f7f i64.and i64.const 1 i64.shl
   i64.or local.set $ahead
   local.get $white
   if
    local.get $ahead i64.const 8 i64.shl local.set $ahead
    local.get $all i64.const 8 i64.shr_u local.set $locked
   else
    local.get $ahead i64.const 8 i64.shr_u local.set $ahead
    local.get $all i64.const 8 i64.shl local.set $locked
   end
   local.get $p local.get $ahead i64.and local.tee $defended
   i64.popcnt i32.wrap_i64 i32.const 7 i32.mul local.set $score
   local.get $b i64.eqz if local.get $score return end
   local.get $p local.get $locked i64.and local.set $locked
   ;; Both complexes covered. Keep the existing bishop-pair value,
   ;; but recognise when one member is obstructed by its own pawns.
   local.get $b i64.const 0xaa55aa55aa55aa55 i64.and i64.eqz
   local.get $b i64.const 0x55aa55aa55aa55aa i64.and i64.eqz
   i32.or i32.eqz
   if
    local.get $score local.get $locked i64.popcnt i32.wrap_i64
    i32.const 5 i32.mul i32.sub return
   end
   i64.const 0x55aa55aa55aa55aa i64.const 0xaa55aa55aa55aa55
   local.get $b i64.const 0xaa55aa55aa55aa55 i64.and i64.eqz
   select local.set $complex
   ;; One colour remains. Penalise same-colour obstructions, reward
   ;; connected pawns on the complementary colour, and scale by pawn count.
   local.get $p local.get $complex i64.and i64.popcnt i32.wrap_i64 local.set $same
   local.get $score
   local.get $p i64.popcnt i32.wrap_i64 local.get $same i32.const 2 i32.mul i32.sub
   i32.const 3 i32.mul i32.add
   local.get $locked local.get $complex i64.and i64.popcnt i32.wrap_i64 i32.const 9 i32.mul i32.sub
   local.get $defended local.get $complex i64.const -1 i64.xor i64.and
   i64.popcnt i32.wrap_i64 i32.const 6 i32.mul i32.add)
 `;
 const start=wat.indexOf('  (func (;17;)'),end=wat.indexOf('  (func (;18;)');
 const fn=wat.slice(start,end);
 const anchor=/i32\.const 24\s+local\.get 3\s+i32\.sub\s+i32\.const 10\s+i32\.mul/g;
 if(start<0||end<=start||fn.match(anchor)?.length!==1)throw Error('Tapered score anchor changed');
 const adjust=`local.get 1
  global.get 36 global.get 44 global.get 34 global.get 35 i64.or i32.const 1 call $structure
  global.get 37 global.get 48 global.get 34 global.get 35 i64.or i32.const 0 call $structure
  i32.sub i32.const 24 i32.mul i32.add local.set 1`;
 const out=wat.slice(0,start)+fn.replace(anchor,m=>adjust+'\n    '+m)+wat.slice(end);
 return out.trimEnd().slice(0,-1)+code+')';
};
