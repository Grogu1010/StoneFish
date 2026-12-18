'use strict';
// Generate a distinct compiled scoring routine in each kernel. Bitboard
// directions are relative to the side being evaluated, with A1 at bit 0.
module.exports=function native(add){
const G=i=>'global.get '+i,L=i=>'local.get '+i,I=i=>'i32.const '+i,B=n=>'i64.const 0x'+BigInt.asUintN(64,n).toString(16);
const op=(a,b,f)=>a+' '+b+' '+f;
const bin=f=>(...xs)=>xs.reduce((a,b)=>op(a,b,f));
const and=bin('i64.and'),or=bin('i64.or'),sum=bin('i32.add'),sub=bin('i32.sub'),mul=bin('i32.mul');
const not=a=>a+' i64.const -1 i64.xor',count=a=>a+' i64.popcnt i32.wrap_i64',any=a=>a+' i64.eqz i32.eqz';
const times=(n,x)=>mul(I(n),x),diff=(a,b)=>sub(a,b);
const gt=(a,n)=>op(a,I(n),'i32.gt_s'),eq=(a,n)=>op(a,I(n),'i32.eq');
const sh=(a,n)=>op(a,'i64.const '+Math.abs(n),n<0?'i64.shr_u':'i64.shl');
const west=a=>sh(and(a,B(0xfefefefefefefefen)),-1),east=a=>sh(and(a,B(0x7f7f7f7f7f7f7f7fn)),1);
const beside=a=>or(west(a),east(a));
// Instead of duplicating a large expression, collapse rank bits with a
// fixed number of shifts in a helper called from file-sensitive variants.
const files=a=>a+' call $fileMask';
const helper='(func $fileMask (param i64) (result i64) '+[-8,-16,-32,8,16,32].map(n=>or(L(0),sh(L(0),n))+' local.set 0').join(' ')+' local.get 0)';
function side(c){
 const p=G(36+c),e=G(37-c),our=G(34+c),their=G(35-c),all=or(our,their);
 const n=G(43+4*c),b=G(44+4*c),r=G(45+4*c),q=G(46+4*c),minor=or(n,b);
 const enemyN=G(47-4*c),enemyB=G(48-4*c),enemyR=G(49-4*c),enemyQ=G(50-4*c);
 const k=G(4+c),ek=G(5-c),ring=x=>x+' i32.const 3 i32.shl i64.load offset=23424';
 const step=c?-8:8,up=x=>sh(x,step),down=x=>sh(x,-step);
 const rank=(lo,hi=lo)=>B(Array.from({length:hi-lo+1},(_,i)=>255n<<BigInt((c?8-lo-i:lo+i-1)*8)).reduce((a,b)=>a|b,0n));
 const light=B(0x55aa55aa55aa55aan),dark=not(light),pa=up(beside(p)),ea=down(beside(e));
 const centre=B(0x00003c3c3c3c0000n),core=B(0x0000001818000000n);
 const free=not(all),supported=and(p,pa),heavy=or(r,q);
 return {p,e,our,their,all,n,b,r,q,minor,enemyN,enemyB,enemyR,enemyQ,k,ek,ring,rank,up,down,light,dark,pa,ea,centre,core,free,supported,heavy};
}
function value(name,description,mg,eg,feature){
 const a=feature(side(0)),b=feature(side(1));
 const weight=sum(times(mg,L(3)),times(eg,sub(I(24),L(3))));
 // local 3 contains the clamped phase before the tempo calculation.
 const code='local.get 1 '+mul(diff(a,b),weight)+' i32.add local.set 1';
 add(name,description,'evaluation',wat=>{
  const start=wat.indexOf('  (func (;17;)'),end=wat.indexOf('  (func (;18;)');
  const fn=wat.slice(start,end),anchor=/i32\.const 24\s+local\.get 3\s+i32\.sub\s+i32\.const 10\s+i32\.mul/;
  if(start<0||end<start||!anchor.test(fn))throw Error('Phase anchor');
  let result=wat.slice(0,start)+fn.replace(anchor,m=>code+'\n    '+m)+wat.slice(end);
  if(code.includes('$fileMask'))result=result.trimEnd().slice(0,-1)+'\n'+helper+')';
  return result;
 });
}
value('Chain','Reward mutually reinforcing pawn chains and their advanced tips.',9,13,({supported,rank})=>sum(count(supported),count(and(supported,rank(5,7)))));
value('Outpost','Reward supported knights on forward squares outside enemy pawn attacks.',28,13,({n,pa,ea,rank})=>count(and(n,pa,not(ea),rank(4,6))));
value('BishopColour','Penalise blocked pawns sharing a colour complex with a friendly bishop.',-7,-11,({p,b,up,all,light,dark})=>sum(...[light,dark].map(x=>mul(any(and(b,x)),count(and(up(and(p,x)),all))))));
value('Battery','Reward rooks and queens occupying the same file without an intervening pawn on that file.',19,12,({r,q,p,e})=>count(and(r,files(q),not(files(or(p,e))))));
value('Phalanx','Value mobile adjacent pawns with two clear forward squares.',10,20,({p,free,up,rank})=>count(and(up(and(p,east(p),rank(3,6))),free,east(free))));
value('Shelter','Scale king shelter holes by enemy major-piece presence.',-10,-2,({p,k,ring,up,enemyQ,enemyR})=>mul(sum(any(enemyR),times(2,any(enemyQ))),count(and(ring(k),not(p),up(ring(k)),not(downKing(k))))));
function downKing(k){return op('i64.const 1',k+' i64.extend_i32_u','i64.shl')}
value('Breakthrough','Reward pawn levers that attack the opponent pawn chain.',10,7,({pa,e,rank})=>sum(count(and(pa,e)),count(and(pa,e,rank(5,7)))));
value('Space','Score safe central territory controlled by pawns and unoccupied by friendly pieces.',8,1,({pa,ea,our,centre,core})=>sum(count(and(pa,not(ea),not(our),centre)),count(and(pa,core))));
value('Seventh','Reward rook invasions on the seventh rank with enemy pawns or a trapped king.',15,24,({r,e,rank,ek})=>mul(count(and(r,rank(7))),any(or(and(e,rank(7)),and(downKing(ek),rank(8))))));
value('Binder','Penalise minor pieces pinned down directly in front of friendly pawns.',-14,-5,({p,minor,up,rank})=>count(and(up(p),minor,rank(3,4))));
value('KingEscort','Reward king contact with advancing friendly pawns.',2,21,({p,k,ring,rank})=>count(and(p,rank(4,7),ring(k))));
value('SafePush','Reward advanced pawn pushes onto vacant squares safe from opposing pawns.',7,16,({up,p,ea,free,rank})=>count(and(up(p),rank(6,8),free,not(ea))));
value('Islands','Penalise disconnected groups of pawn files.',-6,-10,({p})=>count(and(files(p),not(east(files(p))),B(255n))));
value('MinorBalance','Revalue bishops versus knights as the pawn count falls.',2,3,({b,n,p,e})=>mul(sub(count(b),count(n)),sub(I(9),count(or(p,e)))));
value('Contact','Score pawn attacks on opposing minors and major pieces separately.',12,7,({pa,enemyN,enemyB,enemyR,enemyQ})=>sum(count(and(pa,or(enemyN,enemyB))),times(2,count(and(pa,or(enemyR,enemyQ))))));
value('BackRank','Detect kings without a free forward flight square against heavy pieces.',-28,-15,({k,ring,rank,our,ea,enemyR,enemyQ})=>mul(any(and(downKing(k),rank(1))),any(or(enemyR,enemyQ)),andZero(and(ring(k),rank(2),not(or(our,ea))))));
function andZero(x){return x+' i64.eqz'}
value('FileGate','Score rooks on semi-open and fully open files separately.',10,8,({p,e,r})=>sum(count(and(r,not(files(p)))),count(and(r,not(files(or(p,e)))))));
value('Blockade','Reward minor pieces blockading advanced enemy pawns.',9,18,({minor,e,down,rank})=>count(and(minor,down(e),rank(2,4))));
value('Exchange','Reward extra material more when few non-pawn pieces remain.',1,2,({minor,r,q})=>mul(sum(times(3,count(minor)),times(5,count(r)),times(9,count(q))),'i32.const 12 local.get 3 i32.gt_s'));
value('TwoWings','Reward bishops when pawns remain on both wings.',12,24,({b,p,e})=>mul(count(b),any(and(or(p,e),B(0x0707070707070707n))),any(and(or(p,e),B(0xe0e0e0e0e0e0e0e0n)))));
value('ConnectedRooks','Reward adjacent rooks and rooks doubled on a file.',13,10,({r,up})=>sum(count(and(r,up(r))),count(and(r,east(r))),gt(count(r),1)+' i32.const 8 '+count(files(r))+' i32.eq i32.and'));
value('PawnStorm','Reward supported pawn pressure in the enemy king ring.',13,4,({ek,ring,pa,supported,up})=>sum(count(and(ring(ek),pa)),count(and(ring(ek),up(supported)))));
value('Development','Penalise a developed queen with multiple minors still on their home rank.',-10,0,({minor,rank,q})=>mul(count(and(minor,rank(1))),any(and(q,rank(3,8)))));
value('Opposition','Reward the side holding direct king opposition in pawn endings.',0,26,({k,ek,up,down})=>{
 const king=downKing(k),other=downKing(ek);
 return mul(any(and(other,or(up(up(king)),down(down(king)),east(east(king)),west(west(king))))),eq(G(8),0),op(G(0),I(k===G(4)?-1:1),'i32.eq'));
});
value('StormGuard','Value friendly minor defenders near a king facing a queen.',14,3,({minor,k,ring,enemyQ})=>mul(count(and(minor,ring(k))),any(enemyQ)));
};
