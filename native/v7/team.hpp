// All indices refer to the same immutable root order until finishTeam.
struct Result {
    U word=0,depth=0;
    int score=0;
    Q nodes=0;
};
struct Lane {
    std::unique_ptr<unsigned char[]> board;
    std::thread task;
    U prefix=0;
    std::unordered_set<Q> positions;
};
struct Team {
    Result results[256];
    Lane lanes[3];
    std::atomic<U> next{0};
    U count=0,workers=0;
    void finish(){
        for(U i=0;i<workers;i++){
            auto& l=lanes[i];
            if(l.task.joinable())l.task.join();
            if(audit){sample.merge(l.positions);prefixNodes+=l.prefix;}
        }
        workers=0;
    }
    ~Team(){finish();}
};
static thread_local Team pool;
static void finishTeam(){pool.finish();}
static U laneValue(U i,U field){
    if(i>=pool.count || pool.workers)return 0;
    auto& l=pool.results[i];
    switch(field){
        case 0:return l.word;
        case 1:return l.depth;
        case 2:return U(l.score);
        case 3:return U(l.nodes);
        default:return U(l.nodes>>32);
    }
}
static U launchTeam(U helpers,U depth,U rootCount,U leader,U threshold){
    pool.finish();
    pool.count=0;
    if(!helpers || rootCount<2 || rootCount>256 || leader>=rootCount || g51!=0xfa0000)return 0;
    auto state=snapshot();
    Team* team=&pool;
    team->next.store(0);
    team->count=rootCount-1;
    for(U j=0;j<team->count;j++)team->results[j]={};
    for(U i=0;i<std::min({helpers,team->count,3u});i++){
        auto* lane=&team->lanes[i];
        try{
            if(!lane->board)lane->board.reset(new unsigned char[boardBytes]);
            std::memcpy(lane->board.get(),mem,boardBytes);
            lane->positions.clear();
            lane->task=std::thread([team,lane,state,leader,threshold,depth,measure=audit,deadline=until]{
                mem=lane->board.get();
                restore(state);
                initSliders();
                g13=g14=0;
                audit=recording=measure;
                until=deadline;
                // A shared work queue, private search state, one writer per result.
                for(;;){
                    const U j=team->next.fetch_add(1,std::memory_order_relaxed);
                    if(j>=team->count)break;
                    const U index=j+(j>=leader);
                    auto& r=team->results[j];
                    r.word=readAt<U>(mem+256+index*4);
                    const U extension=(readAt<U>(mem+0xfc0000+4*(r.word&4095))&2)>>1;
                    const Q before=(Q(g14)<<32)|g13;
                    r.score=int32_t(f62(index,depth+extension,-threshold-1,-threshold,0x7fffffff));
                    r.nodes=((Q(g14)<<32)|g13)-before;
                    if(!g16)r.depth=depth+1+extension;
                }
                if(measure){lane->positions.swap(sample);lane->prefix=prefixNodes;}
            });
            ++team->workers;
        }catch(const std::exception&){break;}
    }
    if(!team->workers)team->count=0;
    return team->count;
}
