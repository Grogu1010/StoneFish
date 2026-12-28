// Included in the native translation only. Keep the portable kernel as
// an independent oracle. Every push overwrites the descriptor at its ply.
// Unmake already restores g51, so discarded children need no vector work.
constexpr U rootFrame=0xfa0000, featuresBase=0xed0000;
struct Change { U src,dst,victim,rookFrom,rookTo; bool ready; };
static thread_local Change pendingFrame[128];
static inline U feature(U piece,U sq){
    const U plane=int32_t(piece)>0?piece-1:5-piece;
    return featuresBase+((plane*64+sq)<<10);
}
static void f1(U from,U to,U piece,U promo,U flags,U cap){
    g51+=1024;
    auto &c=pendingFrame[(g51-rootFrame)>>10];
    c={feature(piece,from),feature(promo?g0*promo:piece,to),
       flags&2?feature(-g0,to-g0*8):cap?feature(cap,to):0,0,0,false};
    if(flags&12){
        c.rookFrom=feature(g0*4,to>from?from+3:from-4);
        c.rookTo=feature(g0*4,(from+to)/2);
    }
}
template<bool capture> static inline void applyFrame(U p,const Change &c){
    for(U k=0;k<1024;k+=32){
        auto x=_mm256_sub_epi16(readAt<__m256i>(mem+p-1024+k),readAt<__m256i>(mem+c.src+k));
        x=_mm256_add_epi16(x,readAt<__m256i>(mem+c.dst+k));
        if constexpr(capture)x=_mm256_sub_epi16(x,readAt<__m256i>(mem+c.victim+k));
        put(mem+p+k,x);
    }
}
static void materialize(){
    U n=(g51-rootFrame)>>10, first=n;
    while(first && !pendingFrame[first].ready)--first;
    while(first<n){
        auto &c=pendingFrame[++first];
        const U p=rootFrame+(first<<10);
        if(c.victim)applyFrame<true>(p,c);else applyFrame<false>(p,c);
        if(c.rookFrom)for(U k=0;k<1024;k+=32)
            put(mem+p+k,_mm256_add_epi16(_mm256_sub_epi16(readAt<__m256i>(mem+p+k),
                readAt<__m256i>(mem+c.rookFrom+k)),readAt<__m256i>(mem+c.rookTo+k)));
        c.ready=true;
    }
}
static U f2(){
    materialize();
    const auto wing=[](U sq){return (sq&7)<3?0:(sq&7)<5?1:2;};
    const auto a=wing(g4),b=wing(g5);
    const U head=featuresBase+769*1024+2048*(a==1||b==1?0:a==b?1:2);
    auto mg=_mm256_setzero_si256(),eg=mg;
    for(U k=0;k<1024;k+=32){
        auto x=readAt<__m256i>(mem+g51+(k^(g0==1?0:512)));
        x=_mm256_min_epi16(_mm256_max_epi16(x,_mm256_setzero_si256()),_mm256_set1_epi16(128));
        x=_mm256_mullo_epi16(x,x);
        mg=_mm256_add_epi32(mg,_mm256_madd_epi16(x,readAt<__m256i>(mem+head+k)));
        eg=_mm256_add_epi32(eg,_mm256_madd_epi16(x,readAt<__m256i>(mem+head+1024+k)));
    }
    const auto sum=[](__m256i v)->U{
        auto s=_mm_add_epi32(_mm256_castsi256_si128(v),_mm256_extracti128_si256(v,1));
        s=_mm_hadd_epi32(s,s);s=_mm_hadd_epi32(s,s);
        return int32_t(_mm_cvtsi128_si32(s))>>8;
    };
    const U phase=int32_t(g8)<24?g8:24;
    return int32_t(sum(mg)*phase+sum(eg)*(24-phase))/6144;
}
