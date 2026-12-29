#pragma once
// Standalone StoneFish inference for Disservin/Smallbrain's published
// nn-7e82d78ef76a870-450.nnue. No external search or book.
asm(".pushsection .rodata\n.balign 64\n.hidden emberData\nemberData:\n.incbin \"ember.bin\"\n.popsection");
extern "C" const short emberData[];
namespace ember {
constexpr int N=512, bias=4*768*N;
struct alignas(64) View {
    signed char board[64]{};
    short sum[N];
    View(){memcpy(sum,emberData+bias,sizeof(sum));}
};
// Keep separate snapshots per oriented king region. Arbitrary transpositions,
// null moves, promotions and undo all go through the same difference path.
static thread_local View views[2][4];
static inline int dot(int black, int output) {
    int king=(black?g5^56:g4);
    int bucket=(king>>5)*2+((king>>2)&1);
    auto &v=views[black][bucket];
    const short* add[64]; const short* sub[64];
    int a=0,s=0;
    auto feature=[&](int sq,int pc){
        int id=(pc<0?-pc:pc)-1+6*((pc<0)^black);
        return emberData+(bucket*768+64*id+(sq^(black*56)))*N;
    };
    for(int k=0;k<64;k+=16){
        auto old=_mm_load_si128((__m128i*)(v.board+k));
        auto now=_mm_loadu_si128((__m128i*)(mem+k));
        unsigned diff=65535^_mm_movemask_epi8(_mm_cmpeq_epi8(old,now));
        while(diff){
            int sq=k+__builtin_ctz(diff);diff&=diff-1;
            int before=v.board[sq],after=(signed char)mem[sq];
            if(before)sub[s++]=feature(sq,before);
            if(after)add[a++]=feature(sq,after);
        }
        _mm_store_si128((__m128i*)(v.board+k),now);
    }
    const short* weights=emberData+bias+N*(output+1);
#ifdef __AVX2__
    // Fuse accumulation, ReLU and the output layer. Process four vectors
    // together so each feature address is read once per 128-byte tile.
    __m256i total=_mm256_setzero_si256();
    for(int j=0;j<N;j+=64){
        __m256i x[4];
        auto load=[](const short* p){return _mm256_load_si256((const __m256i*)p);};
        for(int k=0;k<4;k++)x[k]=load(v.sum+j+k*16);
        for(int t=0;t<s;t++)
            for(int k=0;k<4;k++)x[k]=_mm256_sub_epi16(x[k],load(sub[t]+j+k*16));
        for(int t=0;t<a;t++)
            for(int k=0;k<4;k++)x[k]=_mm256_add_epi16(x[k],load(add[t]+j+k*16));
        for(int k=0;k<4;k++){
            _mm256_store_si256((__m256i*)(v.sum+j+k*16),x[k]);
            auto y=_mm256_max_epi16(x[k],_mm256_setzero_si256());
            total=_mm256_add_epi32(total,_mm256_madd_epi16(y,load(weights+j+k*16)));
        }
    }
    auto pair=_mm_add_epi32(_mm256_castsi256_si128(total),_mm256_extracti128_si256(total,1));
    pair=_mm_hadd_epi32(pair,pair);
    return _mm_cvtsi128_si32(_mm_hadd_epi32(pair,pair));
#else
    int score=0;
    for(int j=0;j<N;j+=32){
        for(int x=0;x<s;x++)
            for(int i=j;i<j+32;i++)v.sum[i]-=sub[x][i];
        for(int x=0;x<a;x++)
            for(int i=j;i<j+32;i++)v.sum[i]+=add[x][i];
        for(int i=j;i<j+32;i++)score+=(v.sum[i]>0?v.sum[i]:0)*weights[i];
    }
    return score;
#endif
}
// Reward practical chances throughout a variation, from the engine's
// perspective. prepareSearch sets g23 before visiting any child. Raw
// evaluation at the root can precede prepareSearch, including after reset.
static inline int runners(Q own,Q enemy,Q occupied,int king,int other){
    // All bitboards oriented so friendly pawns advance toward rank eight.
    Q block=enemy|((enemy&0xfefefefefefefefeULL)>>1)|((enemy&0x7f7f7f7f7f7f7f7fULL)<<1)|own;
    block>>=8;block|=block>>8;block|=block>>16;block|=block>>32;
    Q free=own & ~block & 0x00ffffff00000000ULL;
    int value=0;
    while(free){
        int sq=__builtin_ctzll(free);free&=free-1;
        int steps=7-(sq>>3), goal=56+(sq&7);
        auto dist=[&](int k){return std::max(std::abs((k&7)-(goal&7)),7-(k>>3));};
        int escort=std::max(-3,std::min(3,dist(other)-dist(king)));
        int open=(occupied&(1ULL<<(sq+8)))?0:4;
        value+=(4-steps)*(5+escort+open);
    }
    return value;
}
// Goblin measures actual routes to the king and threats on the other
// flank. Proximity alone counts blocked attackers and misses long rays.
// Only use this incentive when behind. It is bounded and independent of
// the current search depth, so the raw evaluation cache remains valid.
static inline int resources(bool white,int king,Q enemyPawns){
    const Q knight=white?g41:g45, bishop=white?g42:g46;
    const Q rook=white?g43:g47, queen=white?g44:g48;
    const Q majors=white?(g47|g48):(g43|g44);
    const Q occ=g31|g32;
    const Q shield=white ? enemyPawns>>8 : enemyPawns<<8;
    const Q pawnCover=((shield&0xfefefefefefefefeULL)>>1)|
                      ((shield&0x7f7f7f7f7f7f7f7fULL)<<1);
    const Q ring=readAt<Q>(mem+0x5b80+king*8)&~pawnCover;
    Q targets=0, reach=0, attackers=knight|bishop|rook|queen;
    int count=0;
    while(attackers){
        const int sq=__builtin_ctzll(attackers);
        attackers&=attackers-1;
        const Q bit=Q(1)<<sq;
        Q mask=0;
        if(knight&bit)mask=readAt<Q>(mem+0x5980+sq*8);
        if((bishop|queen)&bit)mask|=f4(sq,occ);
        if((rook|queen)&bit)mask|=f5(sq,occ);
        if(mask&ring){count++;reach|=mask&ring;}
        if(!(queen&bit))targets|=mask&majors;
        targets|=mask&enemyPawns&~pawnCover;
    }
    return std::min(44,3*std::popcount(reach)+7*std::max(0,count-1)+
                       5*std::min(3,std::popcount(targets)));
}
static inline int initiative(int score, int phase, int pawns){
    const U us=g51==0xfa0000 ? g0 : g23;
    const int sign=g0==us ? 1 : -1;
    const int ours=sign*score;
    if(phase<=10 && pawns){
        const Q occ=g31|g32;
        int whiteRun=runners(g33,g34,occ,g4,g5);
        int blackRun=runners(__builtin_bswap64(g34),__builtin_bswap64(g33),
                             __builtin_bswap64(occ),g5^56,g4^56);
        score+=(g0==1?1:-1)*(whiteRun-blackRun)*(11-phase)/9;
    }
    // Gravity keeps winning resources alive before the position goes flat.
    // A pawn on either wing gives a second front for the king to defend.
    const Q oursPawns=us==1?g33:g34;
    const Q left=0x0f0f0f0f0f0f0f0fULL;
    if(phase<=10 && ours<320){
        const int wings=int(bool(oursPawns&left))+int(bool(oursPawns&~left));
        const int reserve=6*std::min(5,__builtin_popcountll(oursPawns))+10*wings;
        // Avoid liquidating into a pawnless minor or rook ending.
        const int dry=!oursPawns && phase<=4 ? 64 : 0;
        score+=sign*(reserve-dry)*std::min(200,320-ours)/200;
    }
    if(ours>=220 || phase<3)return score;
    const bool white=us==1;
    const Q queen=white?g44:g48;
    const Q forces=white?g31:g32;
    const Q defenders=white?g34:g33;
    const int king=white?g5:g4;
    if(ours < -40)
        score+=sign*resources(white,king,defenders)*std::min(280,-40-ours)/280;
    // A clipped five-file by five-rank zone around the opposing king.
    const Q files=(0x0101010101010101ULL*((31u<< (king&7))>>2 & 255u));
    const int rank=king>>3;
    const Q ranks=(~Q(0)<<std::max(0,rank-2)*8) &
        (~Q(0)>>std::max(0,5-rank)*8);
    const Q zone=files&ranks;
    const int attack=__builtin_popcountll(zone&forces&~(g33|g34));
    const int cover=__builtin_popcountll(zone&defenders);
    // Pawn levers where our pawns can take an enemy shelter pawn.
    const Q advance=white?oursPawns<<8:oursPawns>>8;
    const Q hits=((advance&0xfefefefefefefefeULL)>>1) |
                 ((advance&0x7f7f7f7f7f7f7f7fULL)<<1);
    const int levers=__builtin_popcountll(hits&zone&defenders);
    const int pressure=queen ? 42+14*std::min(3,attack)+8*std::max(0,4-cover)+12*levers : 0;
    const int complexity=phase*2+pawns+pressure;
    // Fade smoothly as the lead becomes convertible. Never let a
    // positional bonus reverse the ordering of otherwise equal evaluations.
    const int weight=std::min(512,220-ours);
    return score+sign*(weight*complexity/512);
}
static U evaluate(U ptr){
    int stm=g0!=1;
    int raw=readAt<int>((const unsigned char*)(emberData+bias+3*N));
    raw+=dot(stm,0);
    raw+=dot(!stm,1);
    int score=raw/8192;
    // Value an advantage more as material comes off. The penalty for
    // simplifying while behind is symmetric, so cached scores stay valid.
    int edge=std::min(350,std::max(-350,score));
    int phase=std::min(24,int(g8));
    int pawns=__builtin_popcountll(g33|g34);
    score+=edge*(32-phase-pawns/2)/92;
    score=initiative(score,phase,pawns);
    if(g18){
        memcpy(mem+ptr,&g37,8);
        memcpy(mem+ptr+8,&score,4);
        memcpy(mem+ptr+12,&g19,4);
    }
    return U(score);
}
}
