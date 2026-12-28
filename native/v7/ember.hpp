#pragma once
// Standalone StoneFish inference for jw1912/akimbo's published
// resources/net.bin. No external search or book.
asm(".pushsection .rodata\n.balign 64\n.hidden emberData\nemberData:\n.incbin \"ak.bin\"\n.popsection");
extern "C" const short emberData[];
namespace ember {
constexpr int N=1024, bias=4*768*N;
struct alignas(64) View {
    signed char board[64]{};
    short sum[N];
    View(){memcpy(sum,emberData+bias,sizeof(sum));}
};
// Keep separate snapshots per oriented king region. Arbitrary transpositions,
// null moves, promotions and undo all go through the same difference path.
static thread_local View views[2][8];
static inline int dot(int black, int output) {
    int king=(black?g5^56:g4);
    int mirror=(king&4)?7:0;
    int bucket=king>=16?3:king>=8?2:((king^mirror)>>1);
    auto &v=views[black][bucket+(mirror?4:0)];
    const short* add[64]; const short* sub[64];
    int a=0,s=0;
    auto feature=[&](int sq,int pc){
        int id=(pc<0?-pc:pc)-1+6*((pc<0)^black);
        return emberData+(bucket*768+64*id+(sq^(black*56)^mirror))*N;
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
    // Fuse feature updates and squared clipped activation in register tiles.
    __m256i total=_mm256_setzero_si256();
    for(int j=0;j<N;j+=128){
        __m256i vals[8];
        for(int t=0;t<8;t++)vals[t]=_mm256_load_si256((const __m256i*)(v.sum+j+t*16));
        for(int x=0;x<s;x++)for(int t=0;t<8;t++)
            vals[t]=_mm256_sub_epi16(vals[t],_mm256_load_si256((const __m256i*)(sub[x]+j+t*16)));
        for(int x=0;x<a;x++)for(int t=0;t<8;t++)
            vals[t]=_mm256_add_epi16(vals[t],_mm256_load_si256((const __m256i*)(add[x]+j+t*16)));
        for(int t=0;t<8;t++){
            _mm256_store_si256((__m256i*)(v.sum+j+t*16),vals[t]);
            auto u=_mm256_min_epi16(_mm256_set1_epi16(255),_mm256_max_epi16(_mm256_setzero_si256(),vals[t]));
            auto w=_mm256_load_si256((const __m256i*)(weights+j+t*16));
            total=_mm256_add_epi32(total,_mm256_madd_epi16(u,_mm256_mullo_epi16(u,w)));
        }
    }
    alignas(32) int lanes[8];
    _mm256_store_si256((__m256i*)lanes,total);
    int sum=0;for(auto part:lanes)sum+=part;
    return sum;
}
static U evaluate(U ptr){
    int stm=g0!=1;
    int raw=dot(stm,0);
    raw+=dot(!stm,1);
    int score=(raw/255+emberData[bias+3*N])*400/(255*64);
    if(g18){
        memcpy(mem+ptr,&g37,8);
        memcpy(mem+ptr+8,&score,4);
        memcpy(mem+ptr+12,&g19,4);
    }
    return U(score);
}
}
