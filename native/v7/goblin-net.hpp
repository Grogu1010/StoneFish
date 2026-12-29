#pragma once
// StoneFish inference for CC0 parameters nn-1c0000000000. No external
// search, position tables from games, or opening book are linked here.
namespace goblin {
struct alignas(32) Feature { short v[3072]; int table[8]; };
struct alignas(32) Head {
    int b1[16]; signed char w1[3072*16];
    int b2[32]; signed char w2[32*32];
    int b3; signed char w3[32];
};
struct alignas(64) Weights {
    short bias[3072];
    Feature pieces[32][11][64];
    Head heads[8];
};
static_assert(sizeof(Head)==50432 && sizeof(Feature)==6176);
asm(".pushsection .rodata\n.balign 64\n.hidden goblinData\ngoblinData:\n.incbin \"goblin.bin\"\n.popsection");
extern "C" const Weights goblinData;

// Reuse the last position for this exact perspective and king square.
// Updates are based on board differences, including nulls, promotions,
// castling and undo. Each search thread owns its own accumulator set.
struct alignas(64) View {
    signed char board[64]{};
    Feature sum{};
    bool ready=false;
};
static thread_local View views[2][64];
static inline const Feature& update(int black){
    int king=black?int(g5)^56:int(g4);
    auto& view=views[black][king];
    auto& acc=view.sum;
    if(!view.ready){
        std::memcpy(acc.v,goblinData.bias,sizeof(acc.v));
        view.ready=true;
    }
    const int mirror=(king&4)?0:7;
    const int flip=(black*56)^mirror;
    const int bucket=31-4*(king>>3)-((king^mirror)&3);
    const auto& bank=goblinData.pieces[bucket];
    auto row=[&](int pc,int sq)->const Feature&{
        const int type=std::abs(pc)-1;
        return bank[type==5?10:2*type+((pc<0)^black)][sq^flip];
    };
    const Feature* add[32]; const Feature* sub[32];
    int ac=0,sc=0;
    for(int offset=0;offset<64;offset+=16){
        const auto now=_mm_loadu_si128((const __m128i*)(mem+offset));
        const auto prev=_mm_load_si128((const __m128i*)(view.board+offset));
        U diff=65535^_mm_movemask_epi8(_mm_cmpeq_epi8(prev,now));
        while(diff){
            const int sq=offset+__builtin_ctz(diff);
            diff&=diff-1;
            const int old=view.board[sq],next=(signed char)mem[sq];
            if(old)sub[sc++]=&row(old,sq);
            if(next)add[ac++]=&row(next,sq);
        }
        _mm_store_si128((__m128i*)(view.board+offset),now);
    }
    // Fold every changed piece into the same tile before writing it out.
    for(int block=0;block<3072;block+=64){
        alignas(64) short temp[64];
        std::memcpy(temp,acc.v+block,sizeof(temp));
        for(int i=0;i<sc;i++)for(int j=0;j<64;j++)temp[j]-=sub[i]->v[block+j];
        for(int i=0;i<ac;i++)for(int j=0;j<64;j++)temp[j]+=add[i]->v[block+j];
        std::memcpy(acc.v+block,temp,sizeof(temp));
    }
    for(int i=0;i<sc;i++)for(int j=0;j<8;j++)acc.table[j]-=sub[i]->table[j];
    for(int i=0;i<ac;i++)for(int j=0;j<8;j++)acc.table[j]+=add[i]->table[j];
    return acc;
}
template<int N,int M> static inline void dense(const unsigned char* in,const signed char* w,
                                              const int* bias,int* out){
#ifdef __AVX2__
    __m256i sums[M/8];
    for(int j=0;j<M/8;j++)sums[j]=_mm256_load_si256((const __m256i*)(bias+8*j));
    for(int block=0;block<N;block+=32){
        const auto vec=_mm256_load_si256((const __m256i*)(in+block));
        unsigned active=255^_mm256_movemask_ps(_mm256_castsi256_ps(
            _mm256_cmpeq_epi32(vec,_mm256_setzero_si256())));
        while(active){
        const int i=block+4*__builtin_ctz(active);
        active&=active-1;
        const U group=readAt<U>(in+i);
        const auto x=_mm256_set1_epi32(group);
        for(int j=0;j<M/8;j++){
            const auto coeff=_mm256_load_si256((const __m256i*)(w+i*M+32*j));
#if defined(__AVX512VNNI__) && defined(__AVX512VL__)
            sums[j]=_mm256_dpbusd_epi32(sums[j],x,coeff);
#elif defined(__AVXVNNI__)
            sums[j]=_mm256_dpbusd_avx_epi32(sums[j],x,coeff);
#else
            const auto pairs=_mm256_maddubs_epi16(x,coeff);
            sums[j]=_mm256_add_epi32(sums[j],_mm256_madd_epi16(pairs,_mm256_set1_epi16(1)));
#endif
        }
        }
    }
    for(int j=0;j<M/8;j++)_mm256_store_si256((__m256i*)(out+8*j),sums[j]);
#else
    for(int j=0;j<M;j++){
        int v=bias[j];
        for(int i=0;i<N;i++)v+=in[i]*w[(i/4)*M*4+j*4+i%4];
        out[j]=v;
    }
#endif
}
static inline int inference(){
    const auto& a=update(g0!=1);
    const auto& b=update(g0==1);
    const int bucket=(std::popcount(g31|g32)-1)/4;
    const auto& head=goblinData.heads[bucket];
    alignas(32) unsigned char x[3072],z[32]{};
    alignas(32) int h[16],y[32];
    for(int side=0;side<2;side++){
        const short* f=side?b.v:a.v;
#ifdef __AVX2__
        const auto clamp=[](const short* src){
            return _mm256_min_epi16(_mm256_set1_epi16(127),
                _mm256_max_epi16(_mm256_setzero_si256(),_mm256_load_si256((const __m256i*)src)));
        };
        for(int j=0;j<1536;j+=32){
            const auto lo=_mm256_mullo_epi16(clamp(f+j),clamp(f+1536+j));
            const auto hi=_mm256_mullo_epi16(clamp(f+j+16),clamp(f+1552+j));
            const auto bytes=_mm256_packus_epi16(_mm256_srli_epi16(lo,7),_mm256_srli_epi16(hi,7));
            _mm256_store_si256((__m256i*)(x+1536*side+j),_mm256_permute4x64_epi64(bytes,0xd8));
        }
#else
        for(int j=0;j<1536;j++)
            x[1536*side+j]=(std::clamp<int>(f[j],0,127)*std::clamp<int>(f[1536+j],0,127))>>7;
#endif
    }
    dense<3072,16>(x,head.w1,head.b1,h);
    for(int j=0;j<15;j++){
        const int t=std::clamp(h[j],-8192,8192);
        z[j]=std::min(127,(t*t)>>19);
        z[15+j]=std::clamp(h[j]>>6,0,127);
    }
    dense<32,32>(z,head.w2,head.b2,y);
    int v=head.b3+h[15]*9600/8128;
    for(int j=0;j<32;j++)v+=head.w3[j]*std::clamp(y[j]>>6,0,127);
    return (a.table[bucket]-b.table[bucket])/32+v/16;
}
}
