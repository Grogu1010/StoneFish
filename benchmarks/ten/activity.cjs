'use strict';
const fs=require('node:fs'),zlib=require('node:zlib'),assert=require('node:assert/strict');
const [batch,id]=process.argv.slice(2);
const models=require('../../field/models.json');
const square=s=>s.charCodeAt(0)-97+8*(Number(s[1])-1);
const colour=s=>(s^(s>>3))&1;
const board=fen=>fen.split(' ')[0].split('/').reverse().join('').replace(/[1-8]/g,n=>'.'.repeat(+n));
const own=(p,white)=>white?p:p.toLowerCase();
function activity(b,s,white){
 const king=b.indexOf(own('K',!white));
 let mobility=0,pressure=false,major=false,wings=0,links=0;
 for(const df of [-1,1])for(const dr of [-1,1]){
  for(let f=(s&7)+df,r=(s>>3)+dr;f>=0&&f<8&&r>=0&&r<8;f+=df,r+=dr){
   const p=b[r*8+f];
   if(p!=='.'&&p===own(p.toUpperCase(),white))break;
   mobility++;if(f<=2)wings|=1;if(f>=5)wings|=2;
   if(Math.max(Math.abs(f-(king&7)),Math.abs(r-(king>>3)))<=1)pressure=true;
   if(/r|q/i.test(p))major=true;
   if(p!=='.')break;
  }
 }
 const pawn=own('P',white);
 for(let a=0;a<64;a++)if(b[a]===pawn&&colour(a)!==colour(s))
  for(const d of [7,9])if(Math.abs(((a+d)&7)-(a&7))===1&&b[a+d]===pawn)links++;
 return {mobility,pressure,major,wings:wings===3,links};
}
const t={extensions:0,early:0,repeatSearches:0,depthSum:0,id:+id,name:models[id-1].name,turns:0,choices:0,directTrades:0,chainGames:0,
 lone:0,reach:0,king:0,major:0,wings:0,links:0,pushes:0,opposite:0,afterTrade:0,afterReach:0,activeChain:0};
for(let i=1;i<=100;i++){
 const g=JSON.parse(zlib.gunzipSync(fs.readFileSync('logs/'+id+'-'+i+'.json.gz')));
 const white=g.white==='v67';
 let kept=null,linked=false,combined=false;
 for(const [ix,m] of g.moves.entries()){
  if(m.model!=='v67'||m.legalMoves===1)continue;
  const z=m.search,b=board(m.fen),from=square(m.move),to=square(m.move.slice(2));
  assert.equal(z.armxVersion,'1.6');
  t.turns++;
  t.extensions+=Number(z.armxSpent>0);
  t.early+=Number(!!z.armxSaved);
  t.repeatSearches+=z.aspirationResearches||0;
  t.depthSum+=z.fullRootDepth||0;
  if(z.tradeSquare>=0){
   t.choices++;
   const reply=g.moves[ix+1];
   if(from===z.tradeSquare&&/[bn]/i.test(b[to])&&reply&&square(reply.move.slice(2))===to){
    kept=colour(z.keepSquare);t.directTrades++;
   }
  }
  if(z.pawnColour<0)continue;
  assert.equal(b[z.keepSquare],own('B',white));
  assert.notEqual(z.pawnColour,colour(z.keepSquare));
  const a=activity(b,z.keepSquare,white);
  t.lone++;t.reach+=a.mobility;t.king+=+a.pressure;t.major+=+a.major;
  t.wings+=+a.wings;t.links+=a.links;
  const retained=kept===colour(z.keepSquare);
  if(retained){
   t.afterTrade++;t.afterReach+=a.mobility;
   if(linked&&a.links&&a.mobility>=5)combined=true;
  }
  if(b[from]!==own('P',white)||m.move.length!==4)continue;
  t.pushes++;
  if(colour(to)!==z.pawnColour)continue;
  t.opposite++;
  if(retained&&[-9,-7,7,9].some(d=>to+d!==from&&Math.abs(((to+d)&7)-(to&7))===1&&b[to+d]===own('P',white)))linked=true;
 }
 t.chainGames+=+linked;t.activeChain+=+combined;
}
function ratio(a,b){return b?+(a/b).toFixed(3):null}
const summary={...t,meanFullDepth:ratio(t.depthSum,t.turns),meanReach:ratio(t.reach,t.lone),postTradeReach:ratio(t.afterReach,t.afterTrade),kingRate:ratio(t.king,t.lone),majorRate:ratio(t.major,t.lone),bothWings:ratio(t.wings,t.lone),meanLinks:ratio(t.links,t.lone),preferredPawnRate:ratio(t.opposite,t.pushes)};
console.log('Activity',JSON.stringify(summary));
fs.writeFileSync('results-'+batch+'-activity.txt',JSON.stringify(summary));
fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,'\nBishop activity on non-forced turns\n\n'+
 'Mean reach '+summary.meanReach+' squares. Direct exchanges '+t.directTrades+'. Games with a later chain push '+t.chainGames+'. Games with the linked chain and at least five reachable squares after the exchange '+t.activeChain+'.\n');

fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,'\nARMX extensions '+t.extensions+', early exits under the new rule '+t.early+', aspiration retries '+t.repeatSearches+', mean full depth '+summary.meanFullDepth+' over '+t.turns+' non-forced moves.\n');
