'use strict';
// The move generator stores four diagonal rays per square in directions
// +9, -7, +7 and -9. Keep the first blocker and remove everything beyond.
const rays=Array.from({length:4},(_,d)=>{
 const load='i32.const 3 i32.shl i64.load offset='+(24960+512*d);
 return `local.get $sq ${load} local.tee $ray
   local.get $occ i64.and local.tee $block i64.eqz
   if (result i64) local.get $ray
   else
    local.get $ray
    ${d%2?'i32.const 63 local.get $block i64.clz i32.wrap_i64 i32.sub':'local.get $block i64.ctz i32.wrap_i64'} ${load}
    i64.xor
   end i64.or`;
}).join('\n');
const helpers=`
(func $reach (export "diagonalReach") (param $sq i32) (param $occ i64) (result i64)
 (local $ray i64) (local $block i64)
 i64.const 0 ${rays})
(func $pattack (param $p i64) (param $w i32) (result i64)
 (local $a i64)
 local.get $p i64.const 0xfefefefefefefefe i64.and i64.const 1 i64.shr_u
 local.get $p i64.const 0x7f7f7f7f7f7f7f7f i64.and i64.const 1 i64.shl
 i64.or local.set $a
 local.get $w if (result i64) local.get $a i64.const 8 i64.shl
 else local.get $a i64.const 8 i64.shr_u end)
(func $forward (param $p i64)(param $w i32)(result i64)
 local.get $w if (result i64) local.get $p i64.const 8 i64.shl
 else local.get $p i64.const 8 i64.shr_u end)
`;
const bitCount=x=>x+' i64.popcnt i32.wrap_i64';
const bonus=(x,n)=>bitCount(x)+' i32.const '+n+' i32.mul';
const cmp=(x,n)=>x+' i64.eqz i32.eqz i32.const '+n+' i32.mul';
const wing='local.get $safe';
const modes={
 Mobilise:bonus('local.get $minor i64.const 0x00003c3c3c3c0000 i64.and',8)+' '+
    bonus('local.get $b local.get $home i64.and local.get $p local.get $w i32.eqz call $pattack i64.and',9)+' i32.sub',
 Sanctuary:'local.get $eq i64.eqz if (result i32) i32.const 0 else '+
    bonus('local.get $king i32.const 3 i32.shl i64.load offset=23424 local.get $p i64.and',9)+
    ' local.get $king i32.const 7 i32.and i32.const 3 i32.sub i32.const 1 i32.le_u i32.const 16 i32.mul i32.sub end',
 Centre:bonus('local.get $minor local.get $pa i64.and local.get $danger i64.const -1 i64.xor i64.and i64.const 0x00003c3c3c3c0000 i64.and',16)+' '+
    bonus('local.get $pa i64.const 0x0000001818000000 i64.and',6)+' i32.add',
 Connection:`local.get $r local.get $home i64.and i64.popcnt i64.const 2 i64.eq
   if (result i32)
    local.get $r local.get $home i64.and i64.ctz i32.wrap_i64 i32.const 6 i32.shl
    i32.const 63 local.get $r local.get $home i64.and i64.clz i32.wrap_i64 i32.sub
    i32.add i32.const 3 i32.shl i64.load offset=29056 local.get $occ i64.and
    i64.eqz i32.const 23 i32.mul
   else i32.const 0 end
   local.get $r local.get $home i64.const -1 i64.xor i64.and i64.popcnt i32.wrap_i64 i32.const 4 i32.mul i32.add`,
 Panorama:bonus(wing,3)+' i32.const 12 i32.sub '+bonus(wing+' i64.const 0x0000001818000000 i64.and',4)+' i32.add',
 Hunter:bonus('local.get $att local.get $ep i64.and local.get $danger i64.const -1 i64.xor i64.and',15)+' '+
    bonus('local.get $ep local.get $complex i64.and local.get $occ local.get $w call $forward i64.and',5)+' i32.add',
 Spear:bonus('local.get $att local.get $ek i32.const 3 i32.shl i64.load offset=23424 i64.and',9)+
    ' local.get $q i64.eqz if (result i32) i32.const 1 else i32.const 2 end i32.mul',
 Anchor:bonus('local.get $links local.get $w call $forward local.get $att i64.and',15)+' '+
    bonus('local.get $p local.get $w call $forward local.get $safe i64.and',5)+' i32.add',
 Crosswind:cmp(wing+' i64.const 0x0707070707070707 i64.and',12)+' '+cmp(wing+' i64.const 0xe0e0e0e0e0e0e0e0 i64.and',12)+
    ' i32.add i32.const 12 i32.sub '+bonus('local.get $att local.get $er local.get $eq i64.or i64.and',11)+' i32.add'
};
module.exports=function apply(wat,name,bishop){
 if(!modes[name])throw Error(name);
 const body=bishop?`
   local.get $b i64.eqz if i32.const 0 return end
   local.get $p local.get $occ local.get $w i32.eqz call $forward i64.and local.set $blocked
   local.get $b i64.popcnt i64.const 1 i64.ne
   if i32.const 0 ${bonus('local.get $blocked',4)} i32.sub return end
   i64.const 0xaa55aa55aa55aa55 i64.const 0x55aa55aa55aa55aa
   local.get $b i64.const 0xaa55aa55aa55aa55 i64.and i64.eqz i32.eqz select local.set $complex
   local.get $b i64.ctz i32.wrap_i64 local.get $occ call $reach local.set $att
   local.get $att local.get $own local.get $danger i64.or i64.const -1 i64.xor i64.and local.set $safe
   local.get $p local.get $pa i64.and local.get $complex i64.const -1 i64.xor i64.and local.set $links
   ${bonus('local.get $links',10)}
   ${bonus('local.get $blocked local.get $complex i64.and',8)} i32.sub
   ${bonus('local.get $safe',2)} i32.add i32.const 8 i32.sub
   ${modes[name]} i32.add
   local.tee $score i32.const 55 i32.gt_s if i32.const 55 return end
   local.get $score i32.const -45 local.get $score i32.const -45 i32.gt_s select`:modes[name];
 const fn=`(func $assess (param $w i32) (result i32)
  (local $p i64)(local $ep i64)(local $b i64)(local $minor i64)(local $occ i64)
  (local $own i64)(local $danger i64)(local $pa i64)(local $r i64)(local $er i64)
  (local $q i64)(local $eq i64)(local $home i64)(local $king i32)(local $ek i32)
  (local $blocked i64)(local $complex i64)(local $att i64)(local $safe i64)(local $links i64)(local $score i32)
  global.get 34 global.get 35 i64.or local.set $occ
  ${[['p',36,37],['ep',37,36],['own',34,35],['b',44,48],['r',45,49],['er',49,45],['q',46,50],['eq',50,46],['king',4,5],['ek',5,4]].map(([x,w,b])=>'global.get '+w+' global.get '+b+' local.get $w select local.set $'+x).join('\n')}
  global.get 43 global.get 47 local.get $w select local.get $b i64.or local.set $minor
  i64.const 255 i64.const 0xff00000000000000 local.get $w select local.set $home
  local.get $p local.get $w call $pattack local.set $pa
  local.get $ep local.get $w i32.eqz call $pattack local.set $danger
  ${body})`;
 const anchor=/i32\.const 24\s+local\.get 3\s+i32\.sub\s+i32\.const 10\s+i32\.mul/g;
 const a=wat.indexOf('  (func (;17;)'),b=wat.indexOf('  (func (;18;)'),part=wat.slice(a,b);
 if(a<0||b<=a||part.match(anchor)?.length!==1)throw Error('Taper changed');
 const code='local.get 1 i32.const 1 call $assess i32.const 0 call $assess i32.sub '+
  (bishop?'i32.const 24':'local.get 3')+' i32.mul i32.add local.set 1';
 return (wat.slice(0,a)+part.replace(anchor,m=>code+'\n    '+m)+wat.slice(b)).trimEnd().slice(0,-1)+helpers+fn+')';
};
