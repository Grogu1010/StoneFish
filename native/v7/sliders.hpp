// Reindex the original magic tables once for direct occupancy lookups.
#if defined(__BMI2__) && !defined(__znver1__) && !defined(__znver2__)
struct Rays { Q blockers; const Q* table; };
struct SliderTables {
    Rays rays[128];
    Q data[5248+102400];
    SliderTables(){
        U next=0;
        for(U i=0;i<128;i++){
            const Q mask=readAt<Q>(mem+0x520400+i*32);
            auto magic=i<64?magicB:magicR;
            const U size=1u<<std::popcount(mask);
            if(size>std::size(data)-next)abort();
            rays[i]={mask,data+next};
            for(U j=0;j<size;j++)
                data[next++]=magic(i%64,_pdep_u64(j,mask));
        }
    }
};
static thread_local const SliderTables* sliders;
static inline void initSliders(){
    static const SliderTables tables;
    sliders=&tables;
}
static inline Q attacks(U i,Q occ){
    const auto &r=sliders->rays[i];
    return r.table[_pext_u64(occ,r.blockers)];
}
static Q f4(U sq,Q occ){ return attacks(sq,occ); }
static Q f5(U sq,Q occ){ return attacks(sq+64,occ); }
#else
static void initSliders(){}
static Q f4(U sq,Q occ){ return magicB(sq,occ); }
static Q f5(U sq,Q occ){ return magicR(sq,occ); }
#endif
