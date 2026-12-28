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
    int score=0;
    for(int j=0;j<N;j+=32){
        for(int x=0;x<s;x++)
            for(int i=j;i<j+32;i++)v.sum[i]-=sub[x][i];
        for(int x=0;x<a;x++)
            for(int i=j;i<j+32;i++)v.sum[i]+=add[x][i];
        for(int i=j;i<j+32;i++)score+=(v.sum[i]>0?v.sum[i]:0)*weights[i];
    }
    return score;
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
    if(g18){
        memcpy(mem+ptr,&g37,8);
        memcpy(mem+ptr+8,&score,4);
        memcpy(mem+ptr+12,&g19,4);
    }
    return U(score);
}
}
