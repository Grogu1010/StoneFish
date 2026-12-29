// Position and transition features only. No opening keys, move strings or FEN book.
// Indices correspond to the strategic checklist. Positive is good for the side
// being evaluated. These signals guide ordering/protection, never replace alpha-beta.
const Planner = ((Math,Number,Array,Set,Uint8Array,Float64Array) => {
  const file = q => q & 7, rank = q => q >> 3, colour = q => (file(q)+rank(q))&1;
  const rel = (q,s) => s===1 ? rank(q) : 7-rank(q);
  const dx = (a,b) => Math.abs(file(a)-file(b));
  const dist = (a,b) => Math.max(dx(a,b),Math.abs(rank(a)-rank(b)));
  const centre = q => Math.max(Math.abs(file(q)-3.5),Math.abs(rank(q)-3.5))<1;
  const squares = Array.from({length:64},(_,i)=>i);
  const rings = squares.map(a=>squares.filter(b=>dist(a,b)===1));
  const jumps = squares.map(a=>squares.filter(b=>dx(a,b)*Math.abs(rank(a)-rank(b))===2));
  const lines = squares.map(a=>rings[a].map(b=>{
    const ray=[];
    for(let q=b;q>=0 && q<64 && dist(q,q-b+a)===1;q+=b-a) ray.push(q);
    return ray;
  }));
  const pawnRays=[-1,1].map(s=>rings.map((ring,q)=>ring.filter(x=>rank(x)-rank(q)===s && dx(q,x)===1)));
  const diagonal=lines.map((rays,q)=>rays.filter(ray=>dx(q,ray[0])&&rank(q)!==rank(ray[0])));
  const straight=lines.map((rays,q)=>rays.filter(ray=>!dx(q,ray[0])||rank(q)===rank(ray[0])));
  const central=squares.map(centre);
  const worth=[0,1,3.2,3.35,5,9.5,20];
  function attacks(b,q,t,s){
    if(t===1)return pawnRays[+(s===1)][q];
    if(t===2)return jumps[q];
    if(t===6)return rings[q];
    const out=[];
    for(const ray of t===3?diagonal[q]:t===4?straight[q]:lines[q]){
      for(const x of ray){out.push(x);if(b[x])break;}
    }
    return out;
  }
  function army(s,k){
    return {s,k,men:[],p:[],n:[],b:[],r:[],q:[],files:new Uint8Array(8),
      control:new Uint8Array(64),pawn:new Uint8Array(64),sources:new Array(64),
      mat:0,home:0,locked:0,weak:[],passed:[],breaks:[],stakes:[],danger:0,
      f:new Float64Array(151),dynamic:0,mob:0,pressure:0};
  }
  function position(g){
    const b=g.boardState, white=army(1,g.kingSq[1]), black=army(-1,g.kingSq[-1]);
    const at=[], side=s=>s===1?white:black;
    for(let q=0;q<64;q++)if(b[q]){
      const s=Math.sign(b[q]), a=side(s), t=Math.abs(b[q]);
      a.men.push(q);
      if(t!==6){a[' pnbrq'[t]].push(q); a.mat+=worth[t];}
      if(t===1){a.files[file(q)]++;a.locked+=+(b[q+s*8]===-s);}
      if((t===2||t===3)&&!rel(q,s))a.home++;
      at[q]=attacks(b,q,t,s);
      for(const x of at[q]){
        a.control[x]++;(a.sources[x]??=[]).push(q);
        if(t===1)a.pawn[x]++;
      }
    }
    const opening=white.mat+black.mat>55 && white.home+black.home>1;
    const ending=white.mat+black.mat<26;
    for(const a of [white,black]){
      const s=a.s,e=side(-s);
      for(const q of a.p){
        const ahead=x=>rel(x,s)>rel(q,s);
        const isolated=!a.files[file(q)-1]&&!a.files[file(q)+1];
        const passed=!e.p.some(x=>ahead(x)&&dx(q,x)<=1)&&!a.p.some(x=>ahead(x)&&!dx(q,x));
        if(passed)a.passed.push(q);
        if(!a.pawn[q] && (isolated || e.pawn[q+s*8] || at[q].some(x=>b[x]===s)))a.weak.push(q);
        if(at[q].some(x=>b[x]===-s))a.breaks.push(q);
        if(!b[q+s*8] && rings[q+s*8].some(x=>b[x]===-s && rel(x,s)===rel(q,s)+2 && dx(q,x)===1))a.stakes.push(q+s*8);
      }
    }
    return {b,at,side,opening,ending,turn:g.side};
  }
  // Search safe routes on the current occupancy. Future pawn moves can invalidate
  // a route, so recompute after each ply. Only the next step gets priority.
  // Scratch is private to this synchronous, non-recursive route search.
  const queue=new Uint8Array(64),seen=new Uint8Array(64);
  function route(b,a,e,start){
    seen.fill(0);seen[start]=1;queue[0]=start;
    let head=0,tail=1;
    for(let d=1;d<=3 && head<tail;d++){
      const end=tail;
      while(head<end)for(const y of jumps[queue[head++]]){
        if(seen[y]||b[y]||e.pawn[y]||e.control[y]>a.control[y]+1)continue;
        // Breadth first, so the first outpost has the maximum score.
        if(rel(y,a.s)>=3&&a.pawn[y]&&!challenge(e,y))return 4-d;
        seen[y]=1;queue[tail++]=y;
      }
    }
    return 0;
  }
  function challenge(e,x){
    for(const p of e.p)if(dx(p,x)===1 && rel(p,e.s)<rel(x,e.s))return true;
    return false;
  }
  function assess(P,s,phase){
    const {b,at,opening,ending}=P,a=P.side(s),e=P.side(-s),f=a.f;
    const zone=rings[e.k], home=rings[a.k], closed=a.locked>=3;
    const attack=new Set(), guards=new Set(), weakWings=new Set();
    const mobility=[],power=[],targets=new Set(), pins=new Set();
    const safe=x=>b[x]*s<=0&&!e.pawn[x]&&a.control[x]>=e.control[x];
    const outpost=x=>rel(x,s)>=3&&a.pawn[x]&&!challenge(e,x);
    let shield=0,holes=0,exits=0,invasion=0;
    for(const x of home){
      if(b[x]===s)shield++;
      if(e.control[x]&&!a.pawn[x])holes++;
    }
    const centreLead=e.home-a.home;
    const castled=rel(a.k,s)===0&&Math.abs(file(a.k)-3.5)>1.5;
    const opposite=dx(a.k,e.k)>=4;
    for(const x of zone){
      if(b[x]*s>=0&&!a.control[x])exits++;
      if(a.control[x]>e.control[x])invasion++;
      for(const q of a.sources[x]||[])if(q!==a.k)attack.add(q);
      for(const q of e.sources[x]||[])if(q!==e.k)guards.add(q);
    }
    const force=attack.size-guards.size;
    a.pressure=attack.size+invasion+Math.max(0,force);
    a.danger=holes+e.control[a.k]*2;
    if(opening){
      for(const x of [27,28,35,36])f[1]+=a.control[x]+(b[x]===s?2:0);
      f[4]=-a.q.filter(q=>rel(q,s)>1&&e.control[q]).length*a.home;
      f[7]=castled?shield+1:-(holes+e.control[a.k]);
      f[9]=Math.max(0,centreLead)*(1+a.breaks.length);
      f[10]=a.stakes.filter(centre).length+Number(!a.home);
    }
    for(const q of a.p){
      const r=rel(q,s),x=q+s*8, isolated=!a.files[file(q)-1]&&!a.files[file(q)+1];
      const chain=at[q].filter(y=>b[y]===s).length;
      f[11]+=chain*(1+Number(centre(q)));
      if(a.files[file(q)]>1)f[13]+=a.r.some(y=>dx(y,q)===1&&!a.files[file(y)])?1:-1;
      if(isolated)f[14]+=centre(q)&&!b[x]&&centreLead>=0?1:-1;
      if(!a.pawn[q]&&e.pawn[x]&&!a.p.some(y=>dx(y,q)===1&&rel(y,s)<=r))f[15]--;
      if(b[x]===-s)f[17]+=a.n.length-e.n.length+Math.sign(dx(a.k,e.k)-2);
      f[19]-=rings[q].filter(y=>rank(y)===rank(q)-s&&dx(q,y)===1&&rel(y,s)>=2&&!a.pawn[y]&&!challenge(a,y)&&e.control[y]).length;
      if(!b[x]&&a.pawn[x]&&!e.pawn[x])f[20]+=at[q].some(y=>b[y]===s)?0:1;
      if(phase>=3&&dx(q,e.k)<=1&&r>=3){
        f[72]+=opposite||dx(a.k,q)>2?r-2:0;
        f[73]+=opposite?r-2:0;
        f[74]+=a.breaks.includes(q)&&a.r.some(y=>!dx(q,y))?2:0;
      }
    }
    f[12]=e.weak.reduce((v,q)=>v+a.control[q]*(1+Number(at[q].some(x=>b[x]===-s))),0);
    f[16]=closed?a.n.length:a.b.length;
    for(const q of a.men){
      const t=Math.abs(b[q]),r=rel(q,s),moves=at[q],free=[],hits=[],high=[];
      let support=0,zoneHits=0,centreCount=0;
      for(const x of moves){
        if(safe(x))free.push(x);
        if(b[x]*s<0&&Math.abs(b[x])!==6){
          hits.push(x);
          if(worth[Math.abs(b[x])]>worth[t]||!e.control[x])high.push(x);
        }
        if(b[x]*s>0&&e.control[x])support++;
        if(dist(x,e.k)<=1)zoneHits++;
        if(central[x])centreCount++;
      }
      const value=free.length+2*high.length+support+zoneHits;
      if(t!==6){
        for(const x of high)targets.add(x);
        a.mob+=free.length;
        power[q]=value;
        if(t!==1)mobility.push(value);
      }
      if(opening&&t>1&&t<5){
        if(r)f[2]+=1+Math.min(3,centreCount+high.length+zoneHits);
        if(t===3)f[5]+=centreCount+zoneHits+Number(hits.some(x=>e.control[x]===1&&e.sources[x][0]===e.k));
        if(t===2&&b[q-8*s]===s&&file(q)>=2&&file(q)<=5)f[6]--;
      }
      if(t===3){
        const own=a.p.filter(x=>colour(x)===colour(q));
        const fixed=own.filter(x=>b[x+8*s]===-s).length;
        const diagonal=moves.filter(x=>b[x]===s&&!b[x+8*s]&&!e.pawn[x+8*s]).length;
        f[21]+=free.length-fixed*2;
        f[23]+=high.length+zoneHits+diagonal;
        f[24]+=a.b.length===1?a.p.length-2*own.length:0;
        f[25]+=diagonal;
        if(!e.b.some(x=>colour(x)===colour(q)))f[26]+=zone.filter(x=>colour(x)===colour(q)&&!e.pawn[x]).length;
        f[28]+=dist(q,a.k)===1&&dx(q,a.k)<=1&&rel(q,s)===1?1+holes:0;
        f[30]+=free.length>=6&&high.length+zoneHits>0?2:0;
        if(phase>=4)f[102]+=closed?-fixed:free.length/3;
      }
      if(t===2){
        f[32]+=outpost(q)?2:0;
        f[33]+=route(b,a,e,q);
        f[34]+=closed&&free.length>=3?1:0;
        f[36]+=free.filter(y=>jumps[y].filter(z=>b[z]*s<0&&Math.abs(b[z])>=4).length>=2).length;
        f[37]+=hits.length+Number(high.length>1);
        f[38]+=support+Number(dist(q,a.k)<=2&&holes>0);
        f[39]-=Number(!free.length&&!high.length);
        f[40]+=outpost(q)?Math.max(0,r-3):0;
        if(phase>=4)f[103]+=closed?free.length:0;
      }
      if(phase>=2){
        f[52]+=hits.filter(y=>e.weak.includes(y)).length;
        for(const y of hits)if(e.weak.includes(y)||!e.control[y])weakWings.add(file(y)>>2);
        f[53]+=free.filter(x=>e.weak.some(y=>dist(x,y)===1)).length;
        f[56]+=zoneHits*(1+Number(opposite));
        f[62]+=e.stakes.filter(x=>moves.includes(x)).length;
        f[63]+=moves.filter(x=>rel(x,s)<5&&e.pawn[x]&&!challenge(a,x)).length;
        f[65]+=support;
        if(t===4)f[66]+=e.stakes.filter(x=>dx(q,x)===0).length;
      }
      if(phase>=3){
        f[81]-=Math.max(0,moves.filter(x=>b[x]*s>0&&e.control[x]&&a.control[x]===1).length-1);
        f[86]-=Number(t>1&&t<6&&free.length===0&&e.control[q]>0);
        if(t>=3&&t<=5)for(const ray of lines[q]){
          let x=-1,y=-1;
          for(const square of ray)if(b[square]){
            if(x>=0){y=square;break;}
            x=square;
          }
          if(y<0||!moves.includes(x))continue;
          if(b[y]*s>=0)continue;
          if(b[x]*s<0&&Math.abs(b[y])===6)pins.add(x);
          if(b[x]*s>0&&Math.abs(b[y])>=4)f[87]++;
        }
        if(t===4){
          const open=!a.files[file(q)],full=open&&!e.files[file(q)];
          const entries=free.filter(x=>!dx(q,x)&&rel(x,s)>=5);
          f[91]+=full?entries.length:0;
          f[92]+=a.breaks.some(x=>!dx(x,q))?1:0;
          f[93]+=a.passed.concat(e.passed).filter(x=>!dx(q,x)&&moves.includes(x)&&rel(x,s)>r).length;
          f[94]+=moves.some(x=>b[x]===4*s&&!dx(x,q)&&open)?1:0;
          f[95]+=r===6?1+hits.length+Number(rel(e.k,s)===7):0;
          f[96]+=open&&!full?hits.length:0;
          f[97]+=r>=2&&r<=4&&free.some(x=>dx(x,e.k)<=1)?1:0;
          f[98]-=Number(r>=5&&e.control[q]&&!a.control[q]);
          f[99]+=ending?free.length:0;
          if(phase>=4)f[106]-=Number(!entries.length&&!hits.length);
        }
      }
      if(phase>=4&&t!==6){
        if(t>1)f[105]-=Number(!free.length&&!hits.length);
        if(t===5)f[107]+=targets.size+zoneHits;
        if(t===2||t===3)f[108]+=moves.filter(x=>[2,3].includes(b[x]*s)).length;
        f[109]+=moves.filter(x=>b[x]*s<0&&a.control[x]>=2).length;
        a.dynamic+=worth[t]+(t===1?0:Math.max(-.7,Math.min(.7,(value-4)*.09)));
      }
    }
    f[29]=a.b.some(x=>a.b.some(y=>colour(x)!==colour(y)))?(closed?1:3):0;
    if(a.n.length)for(const x of squares){
      if(b[x]||!outpost(x))continue;
      for(const y of jumps[x])if(b[y]===2*s){f[31]++;break;}
    }
    a.power=power;a.targets=targets;a.exits=exits;a.pins=pins;
    a.worst=mobility.length?Math.min(...mobility):0;
    if(phase>=2){
      f[54]=Number(weakWings.size===2);
      f[64]=-a.danger;
      f[67]=-e.stakes.filter(x=>a.control[x]<=1&&dx(x,a.k)<=1).length;
      f[69]=-e.men.filter(x=>Math.abs(b[x])!==6&&at[x].some(y=>b[y]*s>=0&&!a.pawn[y])).length;
    }
    if(phase>=3){
      f[71]=force;f[77]=attack.size>=2?Math.max(0,4-exits):0;
      f[78]=attack.size;f[79]=Math.abs(file(e.k)-3.5)<1.5?invasion+a.breaks.length:0;
      f[88]=[...pins].reduce((n,x)=>n+a.control[x],0);
      f[89]=Math.max(0,targets.size-1);
    }
    if(phase>=4){
      f[101]=a.dynamic-a.mat;
      for(const q of a.passed){
        const r=rel(q,s),goal=file(q)+(s===1?56:0);
        const path=squares.filter(x=>!dx(q,x)&&rel(x,s)>r);
        const clear=path.every(x=>!b[x]);
        const steps=7-r-Number(r===1&&clear);
        const catches=dist(e.k,goal)<=steps-Number(P.turn===s);
        f[104]+=r>=5?(r-4)*(1+a.pawn[q]+Number(clear&&!catches)):0;
        if(ending){
          f[113]+=clear&&!catches?(8-steps)+Number(!dx(goal,e.k)||rank(goal)===rank(e.k)):0;
          f[114]+=e.p.length&&e.p.every(x=>dx(x,q)>2)?1:0;
          f[115]+=Math.max(0,dist(e.k,q)-dist(a.k,q));
          f[119]-=dist(a.k,q);
        }
      }
      if(ending)endings(P,a,e);
    }
    return a;
  }
  function endings(P,a,e){
    const {b,turn}=P,{s,k,f}=a;
    const gap=dist(k,e.k),aligned=!dx(k,e.k)||rank(k)===rank(e.k);
    const pawnOnly=a.mat===a.p.length&&e.mat===e.p.length;
    if(pawnOnly){
      if(aligned&&gap%2===0)f[111]=(turn===s?-1:1)*(8-gap);
      // Match king access to critical squares in front of blocked pawns.
      for(const p of a.p.concat(e.p)){
        const front=p+8*Math.sign(b[p]);
        for(const x of rings[front])if(!b[x]&&rank(x)===rank(front)){
          const d=dist(e.k,x)-dist(k,x);
          f[112]+=Math.sign(d||turn*s);
        }
      }
      const waiting=rings[k].filter(x=>!b[x]&&!e.control[x]);
      const triangle=waiting.some(x=>waiting.some(y=>dist(x,y)===1&&dist(x,e.k)===dist(y,e.k)));
      f[120]=triangle&&a.locked&&gap<=3?1:0;
    }
    if(a.r.length===1&&e.r.length===1&&a.men.length+e.men.length===5){
      const rook=a.r[0],p=a.p[0],enemy=e.p[0];
      // Bridge, king cut-off and third-rank defence are motifs, not WDL labels.
      if(p!==undefined&&rel(p,s)===6&&k===p+s*8&&file(p)>0&&file(p)<7){
        const cut=(file(e.k)-file(rook))*(file(p)-file(rook))<0;
        f[116]=Number(cut)+Number(rel(rook,s)===3);
      }
      if(enemy!==undefined&&dx(k,enemy)<=1&&rel(k,s)<=1){
        f[116]+=Number(rel(rook,s)===2&&rel(enemy,s)>=3&&rel(e.k,s)>=3);
        f[116]+=Number(rel(enemy,s)<=2&&rel(rook,s)>=5&&a.control[e.k]>0);
      }
    }
    if(a.men.length===1&&e.b.length===1&&e.p.length&&e.men.length===2+e.p.length){
      const corner=file(e.p[0])+(s===1?0:56);
      if((!file(corner)||file(corner)===7)&&e.p.every(q=>!dx(q,corner))&&
          colour(e.b[0])!==colour(corner)&&dist(k,corner)<=1)f[117]=4;
    }
    if(pawnOnly||(!a.q.length&&!e.q.length))f[119]+=4-Math.max(Math.abs(file(k)-3.5),Math.abs(rank(k)-3.5));
  }
  function snapshot(g,phase){
    const P=position(g);
    assess(P,1,phase);assess(P,-1,phase);
    // The rules object mutates in place while exploring hypothetical replies.
    P.b=P.b.slice();
    return P;
  }
  function after(g,m,fn,track=false){
    g._applyRaw(m,track);
    try{return fn();}finally{g._undoRaw();}
  }
  const stop=[0,40,70,100,120,140,150];
  function delta(before,now,s,phase){
    const v=new Float64Array(151);
    const a=now.side(s),e=now.side(-s),u=before.side(s),o=before.side(-s);
    for(let i=1;i<=stop[phase];i++)v[i]=a.f[i]-u.f[i]-e.f[i]+o.f[i];
    return v;
  }
  // Forcing replies are legal moves, including en passant and underpromotions.
  // Give priority to mate threats, checks and likely material refutations.
  function replies(g,P,m){
    const moves=g.fastMoves(),s=g.side,a=P.side(s),e=P.side(-s);
    let best,top=-Infinity,checks=0,refund,threats=0,mate=false;
      const choices=[],alternatives=[null,null];
    for(const r of moves){
      const check=g.fastGivesCheck(r),mating=check&&!mate&&after(g,r,()=>g.fastMoves().length===0); if(mating)mate=true;
      // Estimate legal exchange loss on the reply square, including en passant.
      const cap=worth[r.captured]||0,risk=(r.promotion||r.piece)!==6?after(g,r,()=>exchange(g,r.to)):0;
      const recapture=(r.flags&2?r.to-8*s:r.to)===m.to&&r.captured;
      const tactical=cap+(r.promotion?worth[r.promotion]-worth[r.piece]:0)-risk;
      if(recapture&&(!refund||r.piece<refund.piece))refund=r;
      if(check)checks++;
      if(tactical>0||check)threats++;
      const score=tactical*2+Number(check)*3+Number(!!recapture)+
        Number(a.stakes.includes(r.to))+Number(centre(r.to))*.5+Number(r.piece===2&&rel(r.to,s)>=4);
      if(mating||(!mate&&score>top)){top=score;best=r;}
    if(!mate){const forcing=!!(check||r.captured||r.promotion),choice={move:r,score,forcing},k=Number(forcing);if(!alternatives[k]||score>alternatives[k].score)alternatives[k]=choice;choices.push(choice);choices.sort((a,b)=>b.score-a.score);if(choices.length>2)choices.pop();}
      }
      // Preserve a contrasting reply when the top two are alike.
      if(!mate&&choices.length===2&&choices[0].forcing===choices[1].forcing){const alt=alternatives[Number(!choices[0].forcing)];if(alt)choices.push(alt);}
    return {best,top,refund,checks,threats,mate,count:moves.length,choices:choices.map(x=>x.move)};
  }
  function transition(g,m,base,s,phase,score,last){
    const P=snapshot(g,phase),a=P.side(s),e=P.side(-s),u=base.side(s),o=base.side(-s);
    const v=delta(base,P,s,phase),check=g.in_check(),quiet=!check&&!m.captured&&!m.promotion;
    const gain=a.pressure-u.pressure,defence=o.pressure-e.pressure;
    const pawn=m.piece===1, cap=m.captured||0, hanging=e.control[m.to]&&m.piece!==6;
    const reply=replies(g,P,m);
    const sacrifice=!!(hanging&&worth[m.piece]>worth[cap]+.6&&reply.refund);
    const victim=m.flags&2?m.to-8*s:m.to;
    const traded=cap&&reply.refund;
    let end=P;
    if(traded||sacrifice)end=after(g,reply.refund,()=>snapshot(g,phase));
    const us=end.side(s),them=end.side(-s);
    const exchange=us.mat-them.mat-u.mat+o.mat;
    const control=us.mob-u.mob-them.mob+o.mob;
    const conversion=us.passed.length-them.passed.length-u.passed.length+o.passed.length;
    if(base.opening){
      v[3]=-Number(quiet&&g.historyStack.at(-3)?.move.to===m.from&&u.home>0&&m.piece!==1);
      v[7]+=Number(!!(m.flags&12))*(1+Math.max(0,defence));
      v[8]=Number(pawn&&hanging&&!a.control[m.to])*Math.max(0,e.home-a.home+gain);
    }
    if(pawn||cap===1)v[18]=Math.sign(control);
    if(traded&&m.piece===3)v[22]=Math.max(0,4-u.power[m.from])+Math.sign(us.f[21]-u.f[21]);
    if(cap===3){
      v[27]=Number(base.at[m.to].some(x=>dist(x,o.k)<=1))*(1+Math.max(0,gain));
      v[26]+=zoneAccess(end,us,them,colour(m.to));
    }
    if(cap===2)v[35]=Math.max(0,o.power[m.to]-3)+o.f[40]-them.f[40];
    if(phase>=2){
      if(traded){
        v[41]=Math.sign(control)+Math.sign(exchange)+conversion;
        v[43]=-Math.max(0,u.power[m.from]-u.worst-2);
        v[44]=Number(cap===5&&m.piece===5)*Math.max(0,o.pressure-them.pressure);
        v[45]=-Math.max(0,them.mob-o.mob);
        v[46]=u.f[29]&&!us.f[29]?Math.sign(control+exchange)+conversion:0;
        v[49]=Math.sign(u.mat-o.mat)*Number(Math.abs(exchange)<.6);
        v[50]=end.ending?Math.sign(us.mat-them.mat+conversion)+Math.sign(control):0;
      }
      if(cap){
        v[42]=Number(o.power[victim]===Math.max(...o.power.filter(Number.isFinite)));
        v[48]=base.at[victim].filter(x=>base.b[x]*s<0&&u.control[x]&&o.control[x]===1).length;
      }
      if(sacrifice&&m.piece===4&&[2,3].includes(cap))v[47]=conversion+gain+Math.sign(control);
      v[51]=Number(u.power[m.from]===u.worst)*Math.sign(a.power[m.to]-u.worst||0);
      v[55]=Number(quiet&&dx(m.from,m.to)>=4&&a.targets.size>u.targets.size);
      v[57]=Number(quiet&&!pawn&&!reply.threats&&a.mob>u.mob);
      v[58]=-Number(quiet&&pawn&&v[11]<=0&&v[18]<=0&&!gain&&!v[1]);
      v[59]=Number(u.stakes.includes(m.to)&&pawn)+Number(v[32]>0&&u.f[31]>0);
      v[60]=Number(!!last&&last.to!==m.from&&o.pressure>=3&&defence>0);
      v[61]=-Math.max(0,reply.top-1);
      v[68]=Number(o.targets.size===1&&e.targets.size===0);
      v[70]=Number(defence>0&&(gain>0||a.mob>u.mob));
    }
    if(phase>=3){
      v[75]=Number(m.piece===3&&cap===1&&check&&dist(m.to,e.k)===1&&
        [0,7].includes(file(m.to))&&rel(m.to,s)===6&&a.q.length>0&&a.n.length>0);
      v[76]=sacrifice?o.exits-e.exits:0;
      v[80]=gain-Math.min(3,reply.checks);
      v[82]=Number(o.control[m.to]&&P.at[m.to].length>0)*
        o.men.filter(x=>base.at[x].includes(m.to)&&base.at[x].some(y=>base.b[y]*s<0&&!P.at[x]?.includes(y)&&u.control[y])).length;
      v[83]=reply.refund?base.at[reply.refund.from].filter(x=>base.b[x]*s<0&&u.control[x]&&!them.control[x]).length:0;
      v[84]=Number(sacrifice&&a.targets.size>u.targets.size&&u.f[87]>a.f[87]);
      v[85]=Number(!!last?.captured&&m.to!==last.to&&(check||cap>last.captured));
      v[89]+=Number(quiet&&a.targets.size>1&&a.targets.size>u.targets.size);
      v[90]=Number(sacrifice&&(check||a.targets.size>1||gain>0));
      v[100]=Number(pawn&&sacrifice&&u.r.length>=2&&u.r.every(q=>(end.at[q]?.length||0)>base.at[q].length));
    }
    if(phase>=4){
      v[110]=pawn||cap===1?(us.dynamic-us.mat)-(u.dynamic-u.mat)-(them.dynamic-them.mat)+(o.dynamic-o.mat):0;
      if(traded&&end.ending)v[118]=Math.sign(us.mat-them.mat+conversion)+us.f[117]-them.f[117];
    }
    const draw=phase>=5&&(g.halfmove>=100||g._insufficientMaterial()||
      (g.positionCounts.get(g.fastPositionKey())||0)>=3||(!reply.count&&!check));
    const mate=check&&reply.count===0;
    if(phase>=5){
      const ahead=score>120,behind=score< -120,net=us.mat-them.mat;
      if(ahead){
        v[121]=-reply.threats;
        v[122]=defence;
        v[123]=Number(sacrifice&&net>1&&end.ending&&!them.q.length&&them.pressure===0);
        v[124]=-Math.max(0,reply.checks-1);
        v[125]=-Number(draw||them.f[117]>0);
        v[126]=Number(!!traded&&exchange>-.5&&control>=0);
        v[127]=conversion;
        v[128]=Number(gain>0&&!reply.checks&&e.exits<2);
        v[129]=-Number(draw||reply.checks>1&&g.halfmove>5);
        v[130]=Number(u.targets.size&&cap&&exchange>=0);
      }
      if(behind){
        v[131]=gain+conversion;
        v[132]=-Number(!!traded&&u.pressure>us.pressure);
        v[133]=Math.max(0,a.targets.size-1);
        v[134]=Number(check&&reply.count<=2)+Number(draw)*3;
        v[135]=a.f[117]+Number(a.locked>=3&&!e.passed.length&&a.k!==m.from);
        v[136]=Number(sacrifice&&(defence>1||draw));
        v[137]=Number(!e.p.length&&e.mat<6&&a.mat>2);
        v[138]=Number((check||a.targets.size>1)&&!reply.checks);
        v[139]=a.f[104]+conversion;
        v[140]=Number(reply.count>0&&reply.count<=2&&gain>=0);
      }
    }
    if(phase>=6){
      v[141]=Number(quiet&&(v[51]>0||v[70]>0||v[33]>0));
      v[142]=Number((pawn||cap===1)&&(v[11]||v[15]||v[31]||conversion||v[110])!==0);
      v[143]=Number(sacrifice);
      v[144]=Number(!!traded&&(end.ending!==base.ending||Math.abs(control)>4||cap>=4));
      v[145]=Number(Math.abs(exchange)>1||Math.abs(defence)>2||reply.checks>=2);
      v[146]=Number(quiet&&(v[25]>0||v[92]>0||v[20]>0));
      v[149]=Number(quiet&&defence>0&&o.pressure>=2);
    }
    return {v,quiet,check,sacrifice,reply,mate,draw,exchange};
  }
  function zoneAccess(P,a,e,c){
    return rings[e.k].filter(x=>colour(x)===c&&a.control[x]&&!e.control[x]).length;
  }
  function merit(v,phase){
    let sum=0;
    for(let i=1;i<=stop[phase];i++){
      if(!Number.isFinite(v[i]))throw Error('Non-finite chess signal '+i);
      sum+=Math.max(-2,Math.min(2,v[i]));
    }
    return Math.tanh(sum/12);
  }
  // Bounded legal exchanges on a single square; either side may decline a capture.
  function exchange(g,target,depth=4){
    if(!depth)return 0;
    const s=g.side,captures=g._pseudoMoves().filter(m=>m.captured&&(m.flags&2?m.to-8*s:m.to)===target&&g._testLegalRaw(m))
    .sort((a,b)=>(worth[a.piece]-(a.promotion?worth[a.promotion]-worth[a.piece]:0))-(worth[b.piece]-(b.promotion?worth[b.promotion]-worth[b.piece]:0))).slice(0,2);
    let best=0;
    for(const m of captures){
      const gain=worth[m.captured]+(m.promotion?worth[m.promotion]-worth[m.piece]:0);
      best=Math.max(best,after(g,m,()=>gain-exchange(g,m.to,depth-1)));
    }
    return best;
  }

  function followMaterial(g,m){return worth[m.captured]+(m.promotion?worth[m.promotion]-worth[m.piece]:0)-((m.captured||m.promotion)?after(g,m,()=>exchange(g,m.to)):0);}
  function evaluate(g,phase,score=0){
    if(!Number.isInteger(phase)||phase<1||phase>6)throw RangeError('phase');
    const base=snapshot(g,phase),s=g.side,last=g.historyStack.at(-1)?.move;
    const rows=g.fastMoves().map(m=>{
      const d=after(g,m,()=>transition(g,m,base,s,phase,score,last),true);
      const priority=d.mate?4:d.reply.mate&&!d.draw?-4:d.draw? -Math.sign(score):merit(d.v,phase);
      return {...d,m,priority};
    });
    if(phase===6){
      // Bounded plan beam; the alpha-beta search still verifies candidates.
      const beam=[];
      for(const quiet of [true,false]){
        beam.push(...rows.filter(x=>x.quiet===quiet&&x.reply.best&&!x.draw&&!x.reply.mate).sort((x,y)=>y.priority-x.priority).slice(0,2));
      }
      for(const r of beam){
        let worst=Infinity;
        after(g,r.m,()=>{
          for(const reply of r.reply.choices){
            // Check all legal checks for mate before truncating the continuation beam.
            after(g,reply,()=>{
              const response=snapshot(g,phase),v=delta(base,response,s,phase);
              const options=g.fastMoves(),a=response.side(s),e=response.side(-s);
              const rankMove=m=>followMaterial(g,m)+Number(a.power[m.from]===a.worst)+Number(a.stakes.includes(m.to))+Number(g.fastGivesCheck(m))+Number(centre(m.to))-Number(e.pawn[m.to])*worth[m.piece];
              const ranked=options.map(m=>[m,rankMove(m)]).sort((x,y)=>y[1]-x[1]);
              const mate=options.some(m=>g.fastGivesCheck(m)&&after(g,m,()=>!g.fastMoves().length));
              let follow=mate?1:-1;
              if(!mate)for(const [m] of ranked.slice(0,3)){
                follow=Math.max(follow,after(g,m,()=>Math.max(-1,merit(delta(base,snapshot(g,phase),s,phase),phase)-.35*Math.tanh(exchange(g,m.to)/5))));
              }
              const immediate=merit(v,phase),value=follow+immediate;
              if(value<worst){worst=value;r.v[147]=follow;r.v[148]=immediate;r.v[150]=Number(Math.abs(follow-immediate)>.6);}
            });
          }
        });
        r.priority=.6*r.priority+.2*worst;
      }
    }
    return rows;
  }
  function protect(rows,phase){
    if(phase!==6)return;
    let extended=0;
    for(const r of rows){
      const v=r.plan.v;
      r.guard=!!(v[141]||v[146]||v[149]);
      if(extended<3&&(v[143]&&(v[90]||v[47]>0)||v[144]||v[142]&&v[145]||v[150])){
        r.extend=true;extended++;
      }
    }
  }
  return {evaluate,snapshot,protect,exchange,followMaterial};
})(Math,Number,Array,Set,Uint8Array,Float64Array);
if(typeof module!=='undefined')module.exports=Planner;
