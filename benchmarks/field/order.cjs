'use strict';
module.exports=function order(add){
 const to='local.get 8',from='local.get 6 i32.const 63 i32.and',piece='local.get 6 i32.const 12 i32.shr_u i32.const 7 i32.and';
 const bb=x=>'i64.const 1 '+x+' i64.extend_i32_u i64.shl';
 const mask=(sq,offset)=>sq+' i32.const 3 i32.shl i64.load offset='+offset;
 const has=(sq,set)=>bb(sq)+' '+set+' i64.and i64.eqz i32.eqz';
 const bySide=(w,b)=>w+' '+b+' local.get 10 i32.const 1 i32.eq select';
 const ring=mask(bySide('global.get 5','global.get 4'),23424);
 const ownRing=mask(bySide('global.get 4','global.get 5'),23424);
 const pawnThreat=sq=>bySide(mask(sq,62336),mask(sq,61824))+' '+bySide('global.get 37','global.get 36')+' i64.and i64.eqz i32.eqz';
 const rank=sq=>sq+' i32.const 3 i32.shr_u '+bySide('i32.const 0','i32.const 7')+' i32.xor';
 function rule(name,desc,expr,points){
  add(name,desc,'ordering',wat=>{
   const start=wat.indexOf('  (func (;24;)'),end=wat.indexOf('  (func (;25;)');
   const fn=wat.slice(start,end),a=/local\.get 5\s+i32\.const 6000\s+i32\.add/;
   if(start<0||end<start||!a.test(fn))throw Error('Missing history score');
   const code='local.get 5 '+expr+' i32.const '+points+' i32.mul i32.add local.set 5';
   return wat.slice(0,start)+fn.replace(a,m=>code+'\n'+m)+wat.slice(end);
  });
 }
 rule('Evacuate','Search escapes from enemy pawn attacks first.',pawnThreat(from)+' '+pawnThreat(to)+' i32.sub '+piece+' i32.const 1 i32.gt_s i32.mul',2100);
 rule('Infiltrate','Prefer moves entering the opposing king ring.',has(to,ring)+' '+has(from,ring)+' i32.sub',1850);
 rule('Fork','Order knight moves by attacks on enemy queens, rooks and king.',piece+' i32.const 2 i32.eq '+mask(to,22912)+' '+bySide('global.get 49 global.get 50 i64.or','global.get 45 global.get 46 i64.or')+' '+bb(bySide('global.get 5','global.get 4'))+' i64.or i64.and i64.popcnt i32.wrap_i64 i32.mul',2300);
 rule('Sprint','Search imminent promotion threats early.',piece+' i32.const 1 i32.eq '+rank(to)+' i32.const 5 i32.ge_s i32.and',3700);
 rule('Retreat','Defer quiet retreats without a pawn threat during development.',rank(from)+' '+rank(to)+' i32.gt_s '+pawnThreat(from)+' i32.eqz i32.and global.get 8 i32.const 14 i32.gt_s i32.and',-1350);
 rule('Resupply','Prioritise quiet moves onto squares supported by friendly pawns.',bySide(mask(to,61824),mask(to,62336))+' '+bySide('global.get 36','global.get 37')+' i64.and i64.eqz i32.eqz',1250);
 rule('GuardDuty','Bring defenders into the own king ring when enemy heavy pieces remain.',has(to,ownRing)+' '+bySide('global.get 50','global.get 46')+' i64.eqz i32.eqz i32.and',1500);
 rule('Follow','Prefer quiet replies that land near the last move.',has(to,mask('local.get 3 i32.const 6 i32.shr_u i32.const 63 i32.and',23424))+' local.get 3 i32.eqz i32.eqz i32.and',1350);
 rule('KingMarch','Search king approaches to enemy pawns first in endings.',piece+' i32.const 6 i32.eq global.get 8 i32.const 6 i32.le_s i32.and '+mask(to,23424)+' '+bySide('global.get 37','global.get 36')+' i64.and i64.popcnt i32.wrap_i64 i32.mul',2200);
 rule('Centralise','Promote minor-piece moves from the rim to the central sixteen squares.',has(to,'i64.const 0x00003c3c3c3c0000')+' '+has(from,'i64.const 0x00003c3c3c3c0000')+' i32.sub '+piece+' i32.const 2 i32.ge_s '+piece+' i32.const 3 i32.le_s i32.and i32.mul',1300);
};
